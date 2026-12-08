package lar.app.files

import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import lar.app.network.HouseException
import lar.app.sync.ATTACHMENT
import lar.app.sync.DELETE
import lar.app.sync.LocalRow
import lar.app.sync.PendingMutation
import lar.app.sync.SendFiles
import lar.app.sync.SyncStore
import lar.app.sync.UPSERT
import java.time.Instant

// Os arquivos dos documentos no celular (docs/05-sync.md). Sem nada de Android, para testar na JVM.

private const val OPENINGS_BATCH = 200
private const val BLOB = "blob_id"
private const val PREVIOUS = "previous_blob_id"

/** O que se pede à casa sobre os arquivos dos documentos. Lança `HouseException`. */
interface AttachmentTransport : BlobTransport {
    /** Nulo se a casa não tem. Com `keepOffline`, o histórico diz que foi baixado, não aberto. */
    suspend fun file(
        attachmentId: String,
        previous: Boolean,
        keepOffline: Boolean,
    ): ByteArray?

    suspend fun thumb(
        attachmentId: String,
        previous: Boolean,
    ): ByteArray?

    /** Devolve as que a casa respondeu, aceitas ou não: não adianta mandar de novo. */
    suspend fun send(openings: List<Opening>): List<String>

    suspend fun accessLog(documentId: String): List<AccessEntry>
}

/** Uma abertura feita no celular. */
data class Opening(
    val id: String,
    val attachmentId: String,
    val version: String,
    val at: String,
)

/** Uma linha de "Quem abriu". Sem `deviceName`, foi pela web. */
data class AccessEntry(
    val userId: String,
    val deviceName: String?,
    val attachmentName: String?,
    val downloaded: Boolean,
    val previous: Boolean,
    val at: Instant,
)

data class LocalCopy(
    val sha256: String,
    val size: Long,
    val savedAt: Long,
    val openedAt: Long?,
)

private fun PendingMutation.blob(): String? =
    if (entity == ATTACHMENT && op == UPSERT) (fields[BLOB] as? JsonPrimitive)?.contentOrNull else null

/** Os arquivos que algum anexo usa, usava antes de uma mudança pendente, ou vai usar. */
fun referencedFiles(
    attachments: List<LocalRow>,
    pending: List<PendingMutation>,
): Set<String> =
    buildSet {
        attachments.forEach { row ->
            row.text(BLOB)?.let(::add)
            row.text(PREVIOUS)?.let(::add)
            (row.confirmed[BLOB] as? JsonPrimitive)?.contentOrNull?.let(::add)
        }
        pending.mapNotNull { it.blob() }.forEach(::add)
    }

/** Os anexos que este usuário marcou para manter offline. `deleting` tem o que está para ser apagado. */
private fun kept(
    attachments: List<LocalRow>,
    marks: List<LocalRow>,
    deleting: Set<String>,
): List<LocalRow> {
    val marked = marks.filterNot { it.id in deleting }.mapNotNull { it.text("attachment_id") }.toSet()
    return attachments.filter { it.id in marked && it.id !in deleting }
}

/** O que nunca sai do celular: o que a casa ainda não aceitou e o que é para manter offline. */
fun pinnedFiles(
    attachments: List<LocalRow>,
    marks: List<LocalRow>,
    pending: List<PendingMutation>,
): Set<String> {
    val deleting = pending.filter { it.op == DELETE }.map { it.entityId }.toSet()
    val offline = kept(attachments, marks, deleting).mapNotNull { it.text(BLOB) }
    return (pending.mapNotNull { it.blob() } + offline).toSet()
}

/** Os anexos marcados cujo arquivo ainda não está aqui. Um por arquivo. */
fun wantedOffline(
    attachments: List<LocalRow>,
    marks: List<LocalRow>,
    pending: List<PendingMutation>,
    here: Set<String>,
): List<LocalRow> {
    val deleting = pending.filter { it.op == DELETE }.map { it.entityId }.toSet()
    return kept(attachments, marks, deleting)
        .filter { !it.isNew && it.text(BLOB) != null && it.text(BLOB) !in here }
        .distinctBy { it.text(BLOB) }
}

/** Passou do limite: saem os abertos há mais tempo. O que está preso fica, mesmo acima do limite. */
fun eviction(
    copies: List<LocalCopy>,
    pinned: Set<String>,
    limit: Long,
): List<String> {
    var total = copies.sumOf { it.size }
    return copies
        .filterNot { it.sha256 in pinned }
        .sortedBy { it.openedAt ?: it.savedAt }
        .takeWhile { copy -> (total > limit).also { if (it) total -= copy.size } }
        .map { it.sha256 }
}

/** Só o que é para manter já passa do limite: Ajustes avisa. */
fun keptOverLimit(
    copies: List<LocalCopy>,
    pinned: Set<String>,
    limit: Long,
): Boolean = copies.filter { it.sha256 in pinned }.sumOf { it.size } > limit

/** A casa só aceita o anexo de um arquivo que já tem. */
class AttachmentSync(
    private val local: SyncStore,
    private val blobs: BlobStore,
    private val house: BlobTransport,
) : SendFiles {
    override suspend fun prepare(batch: List<PendingMutation>): Set<String> {
        val inHouse = mutableMapOf<String, Boolean>()
        val waiting = mutableSetOf<String>()
        batch.forEach { change ->
            val sha = change.blob() ?: return@forEach
            // Quem já mandou apagar não espera o arquivo: a casa recusa e o anexo some daqui.
            if (unwanted(change.entityId)) return@forEach
            // Sem o arquivo aqui, esperar não adianta: a casa responde.
            if (!blobs.has(sha)) return@forEach
            if (!inHouse.getOrPut(sha) { house.exists(sha) }) waiting.add(change.entityId)
        }
        return waiting
    }

    override suspend fun resend(change: PendingMutation): Boolean {
        val sha = change.blob() ?: return false
        if (unwanted(change.entityId)) return false
        // A casa tem o arquivo: a recusa foi por outro motivo.
        if (house.exists(sha)) return false
        return send(sha)
    }

    // O arquivo que a pessoa já tirou não vai para a casa.
    private fun unwanted(entityId: String) = local.pendingFor(entityId).any { it.op == DELETE }

    /**
     * Envia o que falta das mudanças pendentes. True se foi algum: vale sincronizar de novo.
     * Um que falha não segura os outros; `failed` diz que ficou algum para depois.
     */
    suspend fun upload(
        pending: List<PendingMutation>,
        failed: () -> Unit = {},
    ): Boolean {
        var sent = false
        pending
            .filterNot { unwanted(it.entityId) }
            .mapNotNull { it.blob() }
            .distinct()
            .forEach { sha ->
                try {
                    if (!house.exists(sha) && send(sha)) sent = true
                } catch (error: HouseException) {
                    if (error is HouseException.Refused && error.code == "device_revoked") throw error
                    failed()
                }
            }
        return sent
    }

    private suspend fun send(sha: String): Boolean {
        val content = blobs.read(sha) ?: return false
        return try {
            house.upload(sha, content)
            true
        } catch (error: HouseException.Refused) {
            // A casa não quer este arquivo: ele continua aqui, na linha "Não subiu ainda".
            if (error.code !in FINAL) throw error
            false
        }
    }
}

/** Baixa o que é para manter offline. False se algum ficou para depois. */
suspend fun downloadKept(
    wanted: List<LocalRow>,
    house: AttachmentTransport,
    save: (LocalRow, ByteArray) -> Unit,
): Boolean {
    var all = true
    wanted.forEach { row ->
        try {
            val content = house.file(row.id, previous = false, keepOffline = true)
            // Trocado nesse meio tempo: o próximo sync traz o hash novo.
            if (content != null && sha256(content) == row.text(BLOB)) save(row, content) else all = false
        } catch (error: HouseException) {
            if (error is HouseException.Refused && error.code == "device_revoked") throw error
            all = false
        }
    }
    return all
}

/** Manda o histórico anotado no celular. A anotação de um anexo ainda não aceito espera. */
suspend fun sendOpenings(
    openings: List<Opening>,
    notAccepted: Set<String>,
    house: AttachmentTransport,
    done: (String) -> Unit,
) {
    openings
        .filterNot { it.attachmentId in notAccepted }
        .chunked(OPENINGS_BATCH)
        .forEach { batch -> house.send(batch).forEach(done) }
}
