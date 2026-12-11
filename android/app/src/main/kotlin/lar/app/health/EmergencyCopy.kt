package lar.app.health

import android.content.Context
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import lar.app.security.EMERGENCY_ALIAS
import lar.app.security.KeystoreCipher
import lar.app.security.SecretCipher
import lar.app.sync.LocalRow
import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.time.LocalDate
import java.util.Base64

// A ficha de emergência sem login (ADR 0044): uma cópia só dos campos da ficha, num arquivo à
// parte, que a tela de PIN lê sem tocar no banco da saúde.

@Serializable
data class EmergencyContactLine(
    val name: String,
    val phone: String? = null,
)

@Serializable
data class EmergencyMedicationLine(
    val name: String,
    val dose: String? = null,
)

/** Os remédios em uso como a casa os mandou na ficha. */
private fun medicationsOf(card: LocalRow?): List<EmergencyMedicationLine> =
    (card?.values?.get("medications") as? JsonArray)
        ?.mapNotNull { entry ->
            val line = entry as? JsonObject ?: return@mapNotNull null
            val name = (line["name"] as? JsonPrimitive)?.contentOrNull ?: return@mapNotNull null
            EmergencyMedicationLine(name, (line["dose"] as? JsonPrimitive)?.contentOrNull)
        }.orEmpty()

/** Só os campos da ficha. Nunca restrições alimentares, exames, consultas, documentos nem anotações. */
@Serializable
data class EmergencyEntry(
    val personId: String,
    val name: String,
    val birthDate: String? = null,
    /** O JPEG da foto, em Base64: a tela de PIN não abre o armazém de fotos. */
    val photo: String? = null,
    val bloodType: String? = null,
    val allergies: String? = null,
    val conditions: String? = null,
    val insuranceName: String? = null,
    val insuranceNumber: String? = null,
    val contacts: List<EmergencyContactLine> = emptyList(),
    /** Os remédios em uso, só nome e dose. A cópia de antes da F2.4 abre sem eles. */
    val medications: List<EmergencyMedicationLine> = emptyList(),
) {
    fun photoBytes(): ByteArray? = photo?.let { runCatching { Base64.getDecoder().decode(it) }.getOrNull() }
}

/** Uma abertura sem login, esperando subir. */
@Serializable
data class EmergencyOpening(
    val id: String,
    val personId: String,
    val at: String,
)

/** A ficha de uma pessoa, como a tela mostra: a de dentro do app e a cópia usam a mesma. */
fun emergencyEntryOf(
    person: LocalRow,
    card: LocalRow?,
    people: List<LocalRow>,
    documents: List<LocalRow>,
    photo: ByteArray?,
): EmergencyEntry {
    val plan = card?.text("insurance_document_id")?.let { id -> documents.find { it.id == id } }
    val contacts =
        contactsOf(card).mapNotNull { contact ->
            when (contact) {
                is Contact.Typed -> EmergencyContactLine(contact.name, contact.phone)
                is Contact.Member ->
                    people.find { it.id == contact.personId }?.let {
                        EmergencyContactLine(it.text("name").orEmpty(), it.text("phone"))
                    }
            }
        }
    return EmergencyEntry(
        personId = person.id,
        name = person.text("name").orEmpty(),
        birthDate = person.text("birth_date"),
        photo = photo?.let { Base64.getEncoder().encodeToString(it) },
        bloodType = card?.text("blood_type"),
        allergies = card?.text("allergies"),
        conditions = card?.text("conditions"),
        insuranceName = plan?.let { it.text("title") ?: "Plano de saúde" },
        insuranceNumber = plan?.text("number"),
        contacts = contacts,
        medications = medicationsOf(card),
    )
}

/**
 * Quem entra na cópia: a criança com "Ficha sem login" ligada, menor de 18 anos hoje e sem usuário
 * adulto. O app aplica a regra de novo, em vez de confiar só na casa.
 */
fun emergencyCopyEntries(
    people: List<LocalRow>,
    users: List<LocalRow>,
    cards: List<LocalRow>,
    documents: List<LocalRow>,
    today: LocalDate,
    photo: (String) -> ByteArray?,
): List<EmergencyEntry> =
    cards
        .filter { (it.values["without_login"] as? JsonPrimitive)?.content == "true" }
        .mapNotNull { card ->
            val person = people.find { it.id == card.text("person_id") } ?: return@mapNotNull null
            if (!withoutLoginAllowed(person, users, today)) return@mapNotNull null
            emergencyEntryOf(person, card, people, documents, person.text("photo_sha256")?.let(photo))
        }.sortedBy { it.name.lowercase() }

private val LIST = ListSerializer(EmergencyEntry.serializer())
private val OUTBOX = ListSerializer(EmergencyOpening.serializer())

/**
 * Dois arquivos cifrados (AES-GCM, chave própria do Keystore, sem PIN): a cópia da ficha e a caixa de
 * saída das aberturas. Nenhum dos dois depende do banco.
 */
class EmergencyCopy(
    private val file: File,
    private val outbox: File,
    private val cipher: SecretCipher,
) {
    private fun save(
        target: File,
        content: String,
    ) {
        target.parentFile?.mkdirs()
        val next = File(target.path + ".new")
        next.outputStream().use { out ->
            out.write(cipher.encrypt(content.encodeToByteArray()))
            out.fd.sync()
        }
        Files.move(next.toPath(), target.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
    }

    private fun load(target: File): String? =
        if (target.exists()) runCatching { cipher.decrypt(target.readBytes()).decodeToString() }.getOrNull() else null

    /** Refaz a cópia inteira. Sem ninguém, o arquivo some. */
    fun write(entries: List<EmergencyEntry>) =
        synchronized(LOCK) {
            if (entries.isEmpty()) {
                file.delete()
            } else {
                save(file, Json.encodeToString(LIST, entries))
            }
        }

    fun read(): List<EmergencyEntry> =
        synchronized(LOCK) {
            load(file)?.let { runCatching { Json.decodeFromString(LIST, it) }.getOrNull() }.orEmpty()
        }

    /** Há alguém na cópia: o atalho da tela de PIN só aparece então. */
    fun hasAny(): Boolean = synchronized(LOCK) { file.exists() && read().isNotEmpty() }

    fun addOpening(opening: EmergencyOpening) =
        synchronized(LOCK) { save(outbox, Json.encodeToString(OUTBOX, openings() + opening)) }

    fun openings(): List<EmergencyOpening> =
        synchronized(LOCK) {
            load(outbox)?.let { runCatching { Json.decodeFromString(OUTBOX, it) }.getOrNull() }.orEmpty()
        }

    /** Tira só o que foi respondido: uma abertura nova, anotada durante o envio, fica. */
    fun removeOpenings(ids: Set<String>) =
        synchronized(LOCK) {
            val rest = openings().filterNot { it.id in ids }
            if (rest.isEmpty()) outbox.delete() else save(outbox, Json.encodeToString(OUTBOX, rest))
        }

    /** Ao sair da conta e ao ser desconectado: a cópia e as aberturas que ainda não subiram. */
    fun deleteAll() =
        synchronized(LOCK) {
            file.delete()
            outbox.delete()
            File(file.path + ".new").delete()
            File(outbox.path + ".new").delete()
        }

    companion object {
        /** Uma só trava para a cópia e a fila: refazer a cópia também a toma (leitura do banco inclusa). */
        val LOCK = Any()
    }
}

object EmergencyFiles {
    fun of(context: Context) =
        EmergencyCopy(
            File(context.noBackupFilesDir, "lar.emergency"),
            File(context.noBackupFilesDir, "lar.emergency.outbox"),
            KeystoreCipher(EMERGENCY_ALIAS),
        )
}
