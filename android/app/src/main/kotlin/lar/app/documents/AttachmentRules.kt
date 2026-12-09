package lar.app.documents

import lar.app.agenda.fullDate
import lar.app.files.AccessEntry
import lar.app.people.ids
import lar.app.sync.LocalRow
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

// Os arquivos de um documento, na tela. Sem nada de Android.

private val CLOCK = DateTimeFormatter.ofPattern("HH:mm")

/** Um arquivo escolhido, já guardado cifrado, esperando o "Salvar". */
data class PickedFile(
    val sha256: String,
    val mime: String,
    val size: Long,
    val name: String,
) {
    /** Para sobreviver à tela ser refeita (girar o celular, abrir a câmera). */
    fun encode(): String = listOf(sha256, mime, size.toString(), name.replace('\n', ' ')).joinToString("\n")

    companion object {
        fun decode(text: String): PickedFile {
            val parts = text.split("\n", limit = 4)
            return PickedFile(parts[0], parts[1], parts[2].toLong(), parts[3])
        }
    }
}

fun filesOf(
    attachments: List<LocalRow>,
    documentId: String,
): List<LocalRow> =
    attachments
        .filter { it.text("owner_id") == documentId }
        .sortedWith(compareBy({ it.text("position")?.toLongOrNull() ?: 0 }, { it.id }))

fun nextPosition(
    attachments: List<LocalRow>,
    documentId: String,
): Long = filesOf(attachments, documentId).maxOfOrNull { (it.text("position")?.toLongOrNull() ?: 0) + 1 } ?: 0

/** "Quem abriu" (docs/02-permissoes.md): o admin, uma das pessoas do documento e quem responde por alguma. */
fun seesAccessLog(
    role: String?,
    userId: String?,
    users: List<LocalRow>,
    people: List<LocalRow>,
): Boolean {
    if (role == "admin") return true
    if (role != "member" || userId == null) return false
    val mine = users.find { it.id == userId }?.text("person_id")
    return people.any { it.id == mine || userId in it.ids("guardian_user_ids") }
}

/** O arquivo ainda não está na casa: é novo ou foi trocado aqui. */
fun notUploaded(attachment: LocalRow): Boolean = attachment.isNew || "blob_id" in attachment.confirmed

fun replacedOn(
    attachment: LocalRow,
    zone: ZoneId = ZoneId.systemDefault(),
): String? =
    attachment.text("replaced_at")?.let { at ->
        runCatching { fullDate(Instant.parse(at).atZone(zone).toLocalDate()) }.getOrNull()
    }

/** "Celular de Bruno · 10/06/2027 14:03" e, embaixo, qual arquivo. */
fun accessDetail(
    entry: AccessEntry,
    zone: ZoneId = ZoneId.systemDefault(),
): String {
    val at = entry.at.atZone(zone)
    val place = entry.deviceName ?: "Pela web"
    val file = entry.attachmentName ?: "arquivo já tirado"
    val version = if (entry.previous) " (versão anterior)" else ""
    return "$place · ${fullDate(at.toLocalDate())} ${CLOCK.format(at)}\n$file$version"
}
