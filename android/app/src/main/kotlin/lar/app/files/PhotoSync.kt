package lar.app.files

import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import lar.app.network.HouseException
import lar.app.sync.LocalRow
import lar.app.sync.PendingMutation
import java.security.MessageDigest

/** O campo da pessoa com o hash da foto de perfil (ADR 0037). */
const val PHOTO = "photo_sha256"

/** Recusas do arquivo em si: repetir não adianta, e o envio da mudança avisa a pessoa. */
internal val FINAL = setOf("unsupported_type", "hash_mismatch", "too_large", "invalid_request", "forbidden")

/** O que se pede à casa sobre arquivos. Lança `HouseException`. */
interface BlobTransport {
    suspend fun exists(sha256: String): Boolean

    suspend fun upload(
        sha256: String,
        content: ByteArray,
    )

    /** Nulo se a casa não tem, ou este celular não pode ver. */
    suspend fun download(sha256: String): ByteArray?
}

/** Os arquivos deste celular, pelo hash. */
interface BlobStore {
    fun has(sha256: String): Boolean

    fun read(sha256: String): ByteArray?

    fun write(
        sha256: String,
        content: ByteArray,
    )

    /** Os guardados há tempo bastante para não serem de uma escolha ainda sendo gravada. */
    fun settled(): List<String>

    fun remove(sha256: String)
}

fun sha256(content: ByteArray): String =
    MessageDigest
        .getInstance("SHA-256")
        .digest(content)
        .joinToString("") { "%02x".format(it) }

private fun photoIn(value: Any?): String? = (value as? JsonPrimitive)?.contentOrNull

/** As fotos que alguma pessoa usa, usava antes de uma mudança pendente, ou vai usar. */
fun referencedPhotos(
    people: List<LocalRow>,
    pending: List<PendingMutation>,
): Set<String> =
    buildSet {
        people.forEach {
            photoIn(it.values[PHOTO])?.let(::add)
            photoIn(it.confirmed[PHOTO])?.let(::add)
        }
        pending.forEach { photoIn(it.fields[PHOTO])?.let(::add) }
    }

/** As fotos no sync (docs/05-sync.md). Sem nada de Android, para testar na JVM. */
class PhotoSync(
    private val blobs: BlobStore,
    private val house: BlobTransport,
) {
    /**
     * Antes de cada lote do envio: a casa só aceita a mudança de uma foto que já tem. Uma falha de
     * rede ou da casa para o sync aqui, e a mudança continua esperando.
     */
    suspend fun upload(batch: List<PendingMutation>) {
        batch.mapNotNull { photoIn(it.fields[PHOTO]) }.distinct().forEach { sha ->
            try {
                if (!house.exists(sha)) blobs.read(sha)?.let { house.upload(sha, it) }
            } catch (error: HouseException.Refused) {
                if (error.code !in FINAL) throw error
            }
        }
    }

    /** Baixa o que falta. Uma foto que falhe fica para o próximo sync. */
    suspend fun download(wanted: Set<String>) {
        wanted.filterNot(blobs::has).forEach { sha ->
            try {
                val content = house.download(sha)
                if (content != null && sha256(content) == sha) blobs.write(sha, content)
            } catch (error: HouseException) {
                if (error is HouseException.Refused && error.code == "device_revoked") throw error
            }
        }
    }

    fun clean(wanted: Set<String>) = blobs.settled().filterNot { it in wanted }.forEach(blobs::remove)
}
