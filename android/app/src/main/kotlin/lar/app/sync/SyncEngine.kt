package lar.app.sync

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import lar.app.files.PHOTO
import lar.app.network.HouseException
import java.security.SecureRandom
import java.util.UUID

const val UPSERT = "upsert"
const val DELETE = "delete"
const val PERSON = "person"
const val GROUP = "group"
const val USER = "user"
const val LIST = "list"
const val LIST_ITEM = "list_item"
const val LIST_FAVORITE = "list_favorite"
const val TAG = "tag"
const val TASK = "task"
const val TASK_COMPLETION = "task_completion"
const val EVENT = "event"
const val EVENT_EXCEPTION = "event_exception"
const val REMINDER = "reminder"
const val REMINDER_ACK = "reminder_ack"
const val DOCUMENT_TYPE = "document_type"
const val DOCUMENT = "document"
const val ATTACHMENT = "attachment"
const val KEEP_OFFLINE = "keep_offline"
const val EMERGENCY_CARD = "emergency_card"
const val HEALTH_PROFILE = "health_profile"
const val HEALTH_PROFESSIONAL = "health_professional"
const val APPOINTMENT = "appointment"
const val EXAM = "exam"
const val VACCINATION = "vaccination"
const val MEDICATION = "medication"
const val DOSE = "dose"

/** Sem este campo ainda não há o que mostrar. */
private fun mainField(entity: String) =
    when (entity) {
        USER -> "person_id"
        LIST_ITEM, LIST_FAVORITE -> "text"
        TASK, EVENT -> "title"
        TASK_COMPLETION, EVENT_EXCEPTION -> "occurrence_date"
        REMINDER -> "origin"
        REMINDER_ACK -> "occurrence_at"
        DOCUMENT -> "person_ids"
        EMERGENCY_CARD, HEALTH_PROFILE, APPOINTMENT -> "person_id"
        ATTACHMENT -> "blob_id"
        KEEP_OFFLINE -> "attachment_id"
        VACCINATION -> "vaccine"
        DOSE -> "status"
        else -> "name"
    }

private fun refusedNew(
    row: LocalRow,
    reason: String?,
): String? {
    val name = row.text(mainField(row.entity)).orEmpty()
    return when (row.entity) {
        GROUP -> "O grupo “$name” não entrou no cadastro da casa."
        LIST -> "A lista “$name” não entrou na casa."
        LIST_ITEM -> "O item “$name” não entrou na lista."
        TASK -> "A tarefa “$name” não entrou na casa."
        TAG -> "A etiqueta “$name” não entrou na casa: confira se já existe uma com esse nome."
        EVENT -> "O evento “$name” não entrou na casa."
        EVENT_EXCEPTION -> "A mudança de um dia do evento não entrou: outra mudança desse dia chegou antes."
        // O de evento ou tarefa não tem título. A casa também recusa quem não pode ser avisado.
        REMINDER ->
            if (row.text("origin") == "manual") {
                "O lembrete “${row.text("title").orEmpty()}” não entrou na casa."
            } else {
                "Um aviso não entrou na casa: confira em Lembretes quem vai ser avisado."
            }
        DOCUMENT_TYPE -> "O tipo “$name” não entrou na casa: confira se já existe um com esse nome."
        // O nome aqui seria o id da pessoa.
        DOCUMENT -> "Um documento não entrou na casa."
        ATTACHMENT -> "Um arquivo não entrou na casa."
        EMERGENCY_CARD -> "A ficha de emergência não entrou na casa."
        HEALTH_PROFILE -> "O perfil de saúde não entrou na casa."
        HEALTH_PROFESSIONAL -> "O profissional “$name” não entrou na casa."
        APPOINTMENT -> "A consulta não entrou na casa."
        EXAM -> "O exame “$name” não entrou na casa."
        VACCINATION -> "A vacina “$name” não entrou na casa."
        MEDICATION -> "O remédio “$name” não entrou na casa."
        // Apagado em outro aparelho: a dose some em silêncio.
        DOSE -> if (reason == "invalid" || reason == "deleted") null else "A dose não entrou na casa."
        // Outro aparelho da mesma pessoa já tinha marcado: a marca dele chega pelo pull.
        KEEP_OFFLINE -> null
        // Quem saiu dos avisados não marca mais: não há o que dizer.
        REMINDER_ACK -> null
        // Outro celular já tinha dado a estrela: o favorito dele chega pelo pull.
        LIST_FAVORITE -> null
        // Outro marcou a mesma ocorrência: a dele chega pelo pull.
        TASK_COMPLETION -> if (reason == "invalid") null else "A marcação da tarefa não entrou na casa."
        else -> "A pessoa “$name” não entrou no cadastro da casa."
    }
}

/** Motivo guardado quando a casa recusa a foto, para a tela dizer o que fazer. */
const val PHOTO_REFUSED = "photo"
private const val BATCH = 200

/** Uma coisa sincronizada no banco do celular. Em `values` só os campos que têm valor. */
data class LocalRow(
    val id: String,
    val values: Map<String, JsonElement> = emptyMap(),
    val versions: Map<String, Long> = emptyMap(),
    /** Para cada campo com mudança pendente, o último valor aceito pela casa. */
    val confirmed: Map<String, JsonElement> = emptyMap(),
    /** Criada aqui e ainda não aceita. */
    val isNew: Boolean = false,
    /** Motivo da última rejeição. */
    val rejection: String? = null,
    val entity: String = PERSON,
) {
    fun text(field: String): String? = (values[field] as? JsonPrimitive)?.contentOrNull
}

data class PendingMutation(
    val changeId: String,
    val entityId: String,
    val op: String,
    val fields: JsonObject,
    val baseVersions: Map<String, Long>,
    val entity: String = PERSON,
)

data class Outcome(
    val changeId: String,
    val accepted: Boolean,
    val versions: Map<String, Long> = emptyMap(),
    val reason: String? = null,
)

data class Incoming(
    val entityId: String,
    val op: String,
    val fields: JsonObject,
    val versions: Map<String, Long>,
    val entity: String = PERSON,
)

data class Page(
    val changes: List<Incoming>,
    val nextCursor: Long,
    val hasMore: Boolean,
)

/** O que o sync pede à casa. Lança `HouseException`. */
interface SyncTransport {
    suspend fun push(changes: List<PendingMutation>): List<Outcome>

    suspend fun pull(after: Long): Page
}

/** O que o envio faz com os arquivos dos anexos, em volta de cada lote (docs/05-sync.md). */
interface SendFiles {
    /**
     * Antes do lote ir: os anexos cujo arquivo ainda não está na casa. As mudanças deles, e as marcas
     * de manter offline deles, esperam; o resto vai.
     */
    suspend fun prepare(batch: List<PendingMutation>): Set<String> = emptySet()

    /** A casa recusou o anexo. True: o arquivo tinha saído de lá, foi de novo e a mudança fica. */
    suspend fun resend(change: PendingMutation): Boolean = false

    object None : SendFiles
}

private fun PendingMutation.attachmentId(): String? = (fields["attachment_id"] as? JsonPrimitive)?.contentOrNull

/** O banco do celular, visto pelo sync. */
interface SyncStore {
    fun <T> transaction(block: () -> T): T

    fun row(
        entity: String,
        id: String,
    ): LocalRow?

    fun save(row: LocalRow)

    /** Apaga o item e as mudanças pendentes dele. */
    fun drop(
        entity: String,
        id: String,
    )

    /** As mais antigas primeiro. A ordem é a de gravação, nunca a do relógio. */
    fun pending(limit: Int): List<PendingMutation>

    fun pendingFor(entityId: String): List<PendingMutation>

    fun add(change: PendingMutation)

    fun remove(changeId: String)

    var cursor: Long

    /** Aviso que não cabe num item, porque o item sumiu. */
    fun notify(message: String)
}

/** As regras de docs/05-sync.md no celular. Sem nada de Android, para testar na JVM. */
class SyncEngine(
    private val store: SyncStore,
    private val newId: () -> String = { uuidV7().toString() },
) {
    /** Grava na hora e deixa a mudança na fila. `JsonNull` apaga o valor. Devolve o id. */
    fun write(
        id: String?,
        fields: Map<String, JsonElement>,
        entity: String = PERSON,
    ): String {
        // A cópia de usuário é só para ler.
        require(entity != USER)
        return store.transaction {
            val existing = id?.let { store.row(entity, it) }
            val row = existing ?: LocalRow(id ?: newId(), isNew = true, entity = entity)
            val different = fields.filter { (field, value) -> differs(row.values[field], value) }
            val changed = together(entity, fields, different)
            if (changed.isEmpty()) return@transaction row.id
            val confirmed = row.confirmed.toMutableMap()
            if (!row.isNew) {
                changed.keys.forEach { confirmed.getOrPut(it) { row.values[it] ?: JsonNull } }
            }
            store.save(row.copy(values = row.values.with(changed), confirmed = confirmed, rejection = null))
            store.add(
                PendingMutation(
                    changeId = newId(),
                    entityId = row.id,
                    op = UPSERT,
                    fields = JsonObject(changed),
                    baseVersions = changed.keys.associateWith { row.versions[it] ?: 0 },
                    entity = entity,
                ),
            )
            row.id
        }
    }

    /**
     * Deixa o apagar na fila. O item continua no banco até a casa aceitar, para voltar se ela
     * recusar; as telas escondem o que está para ser apagado.
     */
    fun delete(
        entity: String,
        id: String,
    ) {
        store.transaction {
            val row = store.row(entity, id)
            if (row != null && store.pendingFor(id).none { it.op == DELETE }) {
                store.add(PendingMutation(newId(), id, DELETE, JsonObject(emptyMap()), emptyMap(), entity))
                if (row.rejection != null) store.save(row.copy(rejection = null))
            }
        }
    }

    /**
     * Push e depois pull, na mesma execução. `beforeSend` roda antes de cada lote ir: se lançar,
     * nada do lote é mandado.
     */
    suspend fun sync(
        transport: SyncTransport,
        files: SendFiles = SendFiles.None,
        beforeSend: suspend (List<PendingMutation>) -> Unit = {},
    ) {
        push(transport, files, beforeSend)
        pull(transport)
    }

    private suspend fun push(
        transport: SyncTransport,
        files: SendFiles,
        beforeSend: suspend (List<PendingMutation>) -> Unit,
    ) {
        var size = BATCH
        // Itens que esperam o arquivo. Só cresce: o laço sempre termina.
        val held = mutableSetOf<String>()
        val resent = mutableSetOf<String>()
        while (true) {
            // O que espera continua na fila: busca além dele.
            val waiting = held.sumOf { store.pendingFor(it).size }
            val batch = store.pending(size + waiting).filter { it.entityId !in held }.take(size)
            if (batch.isEmpty()) return
            beforeSend(batch)
            val blocked = held + files.prepare(batch)
            val marks = batch.filter { it.entity == KEEP_OFFLINE && it.attachmentId() in blocked }
            if (held.addAll(blocked + marks.map { it.entityId })) {
                // Tira do lote o que passou a esperar, antes de mandar.
                if (batch.any { it.entityId in held }) continue
            }
            val outcomes =
                try {
                    transport.push(batch)
                } catch (error: HouseException.Refused) {
                    if (error.code != "too_large") throw error
                    if (batch.size > 1) {
                        size = batch.size / 2
                        continue
                    }
                    listOf(Outcome(batch.single().changeId, accepted = false, reason = "invalid"))
                }
            val byId = batch.associateBy { it.changeId }
            // Sem resposta para nada do lote, repetir não adianta.
            check(outcomes.any { it.changeId in byId }) { "a casa não respondeu às mudanças" }
            val again = resend(files, byId, outcomes, resent)
            store.transaction {
                outcomes.forEach { outcome ->
                    val change = byId[outcome.changeId] ?: return@forEach
                    // Fica na fila, e o que dependia dela também.
                    val waits = change.entityId in again || change.attachmentId() in again
                    if (outcome.accepted || !waits) settle(change, outcome)
                }
            }
        }
    }

    /** Os anexos cujo arquivo saiu da casa entre a pergunta e o envio, e foi de novo. Uma vez cada. */
    private suspend fun resend(
        files: SendFiles,
        sent: Map<String, PendingMutation>,
        outcomes: List<Outcome>,
        resent: MutableSet<String>,
    ): Set<String> {
        val again = mutableSetOf<String>()
        outcomes.filter { !it.accepted && it.reason == "invalid" }.forEach { outcome ->
            val change = sent[outcome.changeId] ?: return@forEach
            if (change.entity != ATTACHMENT || change.op != UPSERT || change.changeId in resent) return@forEach
            if (files.resend(change)) {
                resent.add(change.changeId)
                again.add(change.entityId)
            }
        }
        return again
    }

    private fun settle(
        change: PendingMutation,
        outcome: Outcome,
    ) {
        // Já saiu da fila junto com o item, por uma resposta anterior deste lote.
        if (store.pendingFor(change.entityId).none { it.changeId == change.changeId }) return
        store.remove(change.changeId)
        val row = store.row(change.entity, change.entityId) ?: return
        if (change.op == DELETE) {
            if (outcome.accepted || outcome.reason == "deleted") {
                store.drop(row.entity, row.id)
            } else {
                store.save(row.copy(rejection = outcome.reason))
            }
            return
        }
        val stillPending = store.pendingFor(row.id).flatMap { it.fields.keys }.toSet()
        val values = row.values.toMutableMap()
        val versions = row.versions.toMutableMap()
        val confirmed = row.confirmed.toMutableMap()

        if (outcome.accepted) {
            change.fields.forEach { (field, sent) ->
                val version = outcome.versions[field]
                if (version == null) {
                    // A casa gravou outro valor, que chega pelo pull.
                    if (field !in stillPending) confirmed.remove(field)
                    return@forEach
                }
                val known = versions[field] ?: 0
                // Resposta repetida e velha: a casa já mandou um valor mais novo pelo pull.
                val current = if (version < known) confirmed[field] ?: sent else sent
                versions[field] = maxOf(version, known)
                if (field in stillPending) {
                    confirmed[field] = current
                } else {
                    values.set(field, current)
                    confirmed.remove(field)
                }
            }
            store.save(row.copy(values = values, versions = versions, confirmed = confirmed, isNew = false))
            return
        }

        when {
            outcome.reason == "deleted" -> store.drop(row.entity, row.id)

            row.isNew -> {
                // Quem já tinha mandado apagar não precisa saber que não entrou.
                val unwanted = store.pendingFor(row.id).any { it.op == DELETE }
                if (!unwanted) refusedNew(row, outcome.reason)?.let(store::notify)
                store.drop(row.entity, row.id)
            }

            else -> {
                change.fields.keys.filter { it !in stillPending }.forEach { field ->
                    // Sem valor confirmado, a casa nunca teve esse campo.
                    values.set(field, confirmed.remove(field) ?: JsonNull)
                }
                val photo = outcome.reason == "invalid" && PHOTO in change.fields
                val reason = if (photo) PHOTO_REFUSED else outcome.reason
                store.save(row.copy(values = values, confirmed = confirmed, rejection = reason))
            }
        }
    }

    private suspend fun pull(transport: SyncTransport) {
        do {
            val page = transport.pull(store.cursor)
            // Uma transação por página: interrompido, continua de onde parou.
            store.transaction {
                page.changes.forEach(::apply)
                store.cursor = page.nextCursor
            }
        } while (page.hasMore)
    }

    private fun apply(change: Incoming) {
        if (change.op != UPSERT) {
            store.drop(change.entity, change.entityId)
            return
        }
        val row = store.row(change.entity, change.entityId) ?: LocalRow(change.entityId, entity = change.entity)
        val pending = store.pendingFor(row.id).flatMap { it.fields.keys }.toSet()
        val values = row.values.toMutableMap()
        val versions = row.versions.toMutableMap()
        val confirmed = row.confirmed.toMutableMap()
        change.fields.forEach { (field, value) ->
            // A casa ainda manda `person_id` (a primeira pessoa) para o app 250; aqui vale a lista.
            if (row.entity == DOCUMENT && field == "person_id") return@forEach
            val version = change.versions[field] ?: return@forEach
            if (version <= (versions[field] ?: 0)) return@forEach
            versions[field] = version
            // Com mudança pendente, a tela continua com o que a pessoa digitou.
            if (field in pending) confirmed[field] = value else values.set(field, value)
        }
        // Sem o campo principal ainda não há o que mostrar.
        if (mainField(row.entity) !in values) return
        store.save(row.copy(values = values, versions = versions, confirmed = confirmed, isNew = false))
    }
}

/** Os campos que a casa só aceita juntos. */
private fun together(
    entity: String,
    asked: Map<String, JsonElement>,
    different: Map<String, JsonElement>,
): Map<String, JsonElement> {
    // Quem marcou só vai junto da marca: sozinho a casa recusa.
    var changed = if ("checked" in different) different else different - setOf("checked_by", "checked_at")
    if (entity == TASK) {
        if ("done_at" !in changed) changed = changed - "done_by"
        // Quem faz vai em par: a pessoa ou o grupo, com o outro nulo.
        if (ASSIGNEE.any { it in changed }) changed = changed + asked.filterKeys { it in ASSIGNEE }
    }
    // Início e fim vão em par, e o evento leva junto se é de dia todo.
    val pairs =
        when (entity) {
            EVENT -> listOf(setOf("all_day", "starts_at", "ends_at", "start_date", "end_date"))
            EVENT_EXCEPTION -> listOf(setOf("starts_at", "ends_at"), setOf("start_date", "end_date"))
            // Uma vez ou repetido: os quatro campos vão juntos.
            REMINDER -> listOf(setOf("fires_at", "time_of_day", "start_date", "recurrence"))
            else -> emptyList()
        }
    pairs.forEach { pair ->
        if (pair.any { it in changed }) changed = changed + asked.filterKeys { it in pair }
    }
    return changed
}

private val ASSIGNEE = setOf("assignee_person_id", "assignee_group_id")

/** Lista vazia e campo sem valor são a mesma coisa. */
private fun differs(
    current: JsonElement?,
    next: JsonElement,
): Boolean {
    if (current == null && next is JsonArray && next.isEmpty()) return false
    return (current ?: JsonNull) != next
}

private fun MutableMap<String, JsonElement>.set(
    field: String,
    value: JsonElement,
) {
    if (value == JsonNull) remove(field) else put(field, value)
}

private fun Map<String, JsonElement>.with(changes: Map<String, JsonElement>): Map<String, JsonElement> {
    val next = toMutableMap()
    changes.forEach { (field, value) -> next.set(field, value) }
    return next
}

/** UUID v7 (RFC 9562): 48 bits de tempo em milissegundos e o resto aleatório. */
fun uuidV7(now: Long = System.currentTimeMillis()): UUID {
    val random = SecureRandom()
    val high = (now shl 16) or 0x7000L or random.nextInt(0x1000).toLong()
    val low = (random.nextLong() and 0x3FFFFFFFFFFFFFFFL) or Long.MIN_VALUE
    return UUID(high, low)
}
