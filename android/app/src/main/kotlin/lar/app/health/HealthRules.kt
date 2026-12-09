package lar.app.health

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import lar.app.people.guardiansOf
import lar.app.people.idList
import lar.app.people.ids
import lar.app.people.userOf
import lar.app.sync.LocalRow
import java.security.MessageDigest
import java.time.LocalDate
import java.time.Period
import java.time.ZoneId
import java.util.UUID

// Saúde, F2.1 (docs/modulos/saude.md). Sem nada de Android, para testar na JVM.

const val MAX_CONTACTS = 5
const val ADULT_AGE = 18
const val CARD_TYPE_NAME = "Carteirinha do plano de saúde"
const val BLOOD_UNKNOWN = "unknown"

/** O fuso da casa: a idade da ficha é a de lá, como no servidor. */
val HOME_ZONE: ZoneId = ZoneId.of("America/Sao_Paulo")

/** Os tipos sanguíneos, como a casa os guarda, e o texto na tela (com o sinal de menos de verdade). */
val BLOOD_TYPES = listOf("A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", BLOOD_UNKNOWN)

fun bloodText(type: String): String = if (type == BLOOD_UNKNOWN) "Não sei" else type.replace('-', '\u2212')

// O mesmo espaço de nomes de `server/src/permissions/health.ts`: o app e a casa chegam ao mesmo id.
private val NAMESPACE = "0e5a2c4e3d7b4f1a9c1d6b2f8a7e5d31".chunked(2).map { it.toInt(16).toByte() }.toByteArray()

/** UUID v5 (SHA-1) da ficha ou do perfil de uma pessoa. */
fun healthId(
    kind: String,
    personId: String,
): String {
    val digest = MessageDigest.getInstance("SHA-1")
    digest.update(NAMESPACE)
    digest.update("$kind:${personId.lowercase()}".toByteArray())
    val hash = digest.digest()
    hash[6] = ((hash[6].toInt() and 0x0f) or 0x50).toByte()
    hash[8] = ((hash[8].toInt() and 0x3f) or 0x80).toByte()
    val hex = hash.take(16).joinToString("") { "%02x".format(it) }
    return UUID
        .fromString(
            "${hex.substring(
                0,
                8,
            )}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20)}",
        ).toString()
}

fun cardId(personId: String) = healthId("emergency_card", personId)

fun profileId(personId: String) = healthId("health_profile", personId)

fun today(): LocalDate = LocalDate.now(HOME_ZONE)

/** Menor de 18 anos hoje. Sem data de nascimento (ou com uma que não lê), não é criança. */
fun isChildAge(
    birthDate: String?,
    today: LocalDate,
): Boolean {
    val born = birthDate?.let { runCatching { LocalDate.parse(it) }.getOrNull() } ?: return false
    return Period.between(born, today).years < ADULT_AGE
}

/**
 * O app já mostra o usuário da pessoa só ao admin (o papel não chega aos outros): onde o papel não
 * aparece, vale o que a casa decidiu, que já recusa e apaga a ficha sem login de quem tem acesso.
 */
private fun hasAdultUser(
    person: LocalRow,
    users: List<LocalRow>,
): Boolean =
    users.any {
        it.text("person_id") == person.id &&
            it.text("role").let { role -> role == "admin" || role == "member" }
    }

/** A ficha sem login só existe para criança, menor de 18 anos e sem usuário adulto. */
fun withoutLoginAllowed(
    person: LocalRow,
    users: List<LocalRow>,
    today: LocalDate,
): Boolean = isChildAge(person.text("birth_date"), today) && !hasAdultUser(person, users)

/** Quem vê a saúde da pessoa: o adulto, a própria; o responsável, a de quem responde. A criança, nenhuma. */
fun seesHealth(
    role: String?,
    userId: String?,
    users: List<LocalRow>,
    person: LocalRow,
): Boolean {
    if (role == null || role == "child") return false
    val mine = users.find { it.id == userId }?.text("person_id")
    return mine == person.id || (userId != null && userId in person.ids("guardian_user_ids"))
}

/** Pessoa sem dono nem responsável: ninguém cuida da saúde dela. */
fun hasNoOneInCharge(
    person: LocalRow,
    people: List<LocalRow>,
    users: List<LocalRow>,
): Boolean = userOf(person, users) == null && guardiansOf(person, people, users).isEmpty()

// --- Contatos de emergência ---------------------------------------------------------------------

/** Um contato: uma pessoa da família (pelo cadastro) ou um nome e um telefone digitados. */
sealed interface Contact {
    data class Member(
        val personId: String,
    ) : Contact

    data class Typed(
        val name: String,
        val phone: String,
    ) : Contact
}

fun contactsOf(card: LocalRow?): List<Contact> =
    (card?.values?.get("emergency_contacts") as? JsonArray)
        .orEmpty()
        .mapNotNull { element ->
            val item = element as? JsonObject ?: return@mapNotNull null
            val personId = (item["person_id"] as? JsonPrimitive)?.contentOrNull
            val name = (item["name"] as? JsonPrimitive)?.contentOrNull
            val phone = (item["phone"] as? JsonPrimitive)?.contentOrNull
            when {
                personId != null -> Contact.Member(personId)
                name != null && phone != null -> Contact.Typed(name, phone)
                else -> null
            }
        }

private fun JsonArray?.orEmpty() = this ?: JsonArray(emptyList())

/** O inverso de `contactsJson`, para o formulário guardar a lista no estado salvo do Android. */
fun contactsFromJson(json: String): List<Contact> =
    contactsOf(LocalRow("", mapOf("emergency_contacts" to Json.parseToJsonElement(json))))

fun contactsJson(contacts: List<Contact>): JsonArray =
    JsonArray(
        contacts.map {
            when (it) {
                is Contact.Member -> JsonObject(mapOf("person_id" to JsonPrimitive(it.personId)))
                is Contact.Typed ->
                    JsonObject(
                        mapOf(
                            "name" to JsonPrimitive(it.name),
                            "phone" to JsonPrimitive(it.phone),
                        ),
                    )
            }
        },
    )

// --- Formulário da ficha -----------------------------------------------------------------------

data class CardDraft(
    val bloodType: String? = null,
    val allergies: String = "",
    val conditions: String = "",
    val insuranceDocumentId: String? = null,
    val contacts: List<Contact> = emptyList(),
    val withoutLogin: Boolean = false,
)

fun cardDraftOf(card: LocalRow?): CardDraft =
    CardDraft(
        bloodType = card?.text("blood_type"),
        allergies = card?.text("allergies").orEmpty(),
        conditions = card?.text("conditions").orEmpty(),
        insuranceDocumentId = card?.text("insurance_document_id"),
        contacts = contactsOf(card),
        withoutLogin = (card?.values?.get("without_login") as? JsonPrimitive)?.booleanOrNull == true,
    )

/** Texto digitado: vazio apaga o valor. */
private fun String.asText(): JsonElement = trim().takeIf { it.isNotEmpty() }?.let(::JsonPrimitive) ?: JsonNull

/**
 * O que gravar: só o que mudou desde `before`. `person_id` só vai se há mais o que mandar. O
 * `without_login` e os contatos nunca vão como nulo (a casa os exige).
 */
fun cardFields(
    personId: String,
    before: CardDraft,
    draft: CardDraft,
): Map<String, JsonElement> {
    val changed = mutableMapOf<String, JsonElement>()
    if (draft.bloodType != before.bloodType) changed["blood_type"] = draft.bloodType?.let(::JsonPrimitive) ?: JsonNull
    if (draft.allergies.trim() != before.allergies.trim()) changed["allergies"] = draft.allergies.asText()
    if (draft.conditions.trim() != before.conditions.trim()) changed["conditions"] = draft.conditions.asText()
    if (draft.insuranceDocumentId != before.insuranceDocumentId) {
        changed["insurance_document_id"] = draft.insuranceDocumentId?.let(::JsonPrimitive) ?: JsonNull
    }
    if (draft.contacts != before.contacts) changed["emergency_contacts"] = contactsJson(draft.contacts)
    if (draft.withoutLogin != before.withoutLogin) changed["without_login"] = JsonPrimitive(draft.withoutLogin)
    if (changed.isEmpty()) return emptyMap()
    return changed + ("person_id" to JsonPrimitive(personId))
}

/** O que está errado no formulário, ou nulo. */
fun cardProblem(draft: CardDraft): String? =
    when {
        draft.allergies.length > 2000 || draft.conditions.length > 2000 ->
            "O texto é grande demais: use até 2000 letras."
        draft.contacts.size > MAX_CONTACTS -> "Até $MAX_CONTACTS contatos de emergência."
        draft.contacts.any { it is Contact.Typed && (it.name.isBlank() || it.phone.isBlank()) } ->
            "Todo contato precisa de nome e telefone."
        else -> null
    }

// --- Perfil de saúde -----------------------------------------------------------------------------

fun profileFields(
    personId: String,
    before: String,
    diet: String,
): Map<String, JsonElement> {
    if (diet.trim() == before.trim()) return emptyMap()
    return mapOf("diet_restrictions" to diet.asText(), "person_id" to JsonPrimitive(personId))
}

// --- Profissionais -----------------------------------------------------------------------------

data class ProfessionalDraft(
    val name: String = "",
    val specialty: String = "",
    val phone: String = "",
    val location: String = "",
    val personIds: List<String> = emptyList(),
)

fun professionalDraftOf(row: LocalRow?): ProfessionalDraft =
    ProfessionalDraft(
        name = row?.text("name").orEmpty(),
        specialty = row?.text("specialty").orEmpty(),
        phone = row?.text("phone").orEmpty(),
        location = row?.text("location").orEmpty(),
        personIds = row?.ids("person_ids").orEmpty(),
    )

fun professionalProblem(draft: ProfessionalDraft): String? =
    when {
        draft.name.isBlank() -> "Escreva o nome do profissional."
        draft.personIds.isEmpty() -> "Escolha ao menos uma pessoa."
        else -> null
    }

/**
 * Só o que mudou. Quem edita liga e desliga só as pessoas que vê: as que o celular não vê ficam como
 * a casa as tem (a casa as devolve à lista).
 */
fun professionalFields(
    before: ProfessionalDraft?,
    draft: ProfessionalDraft,
): Map<String, JsonElement> {
    val start = before ?: ProfessionalDraft()
    val changed = mutableMapOf<String, JsonElement>()
    if (before == null || draft.name.trim() != start.name.trim()) changed["name"] = JsonPrimitive(draft.name.trim())
    if (draft.specialty.trim() != start.specialty.trim()) changed["specialty"] = draft.specialty.asText()
    if (draft.phone.trim() != start.phone.trim()) changed["phone"] = draft.phone.asText()
    if (draft.location.trim() != start.location.trim()) changed["location"] = draft.location.asText()
    if (before == null ||
        draft.personIds.toSet() != start.personIds.toSet()
    ) {
        changed["person_ids"] = idList(draft.personIds)
    }
    return changed
}

/** Os profissionais ligados à pessoa, por nome. */
fun professionalsOf(
    personId: String,
    professionals: List<LocalRow>,
): List<LocalRow> =
    professionals
        .filter { personId in it.ids("person_ids") }
        .sortedBy { it.text("name").orEmpty().lowercase() }

/** "Procurar quem já está cadastrado": os que o celular tem e ainda não estão ligados à pessoa. */
fun professionalsToLink(
    personId: String,
    professionals: List<LocalRow>,
    query: String,
): List<LocalRow> {
    val wanted = query.trim().lowercase()
    return professionals
        .filter { personId !in it.ids("person_ids") }
        .filter {
            wanted.isEmpty() ||
                listOf("name", "specialty").any { field ->
                    it
                        .text(field)
                        .orEmpty()
                        .lowercase()
                        .contains(wanted)
                }
        }.sortedBy { it.text("name").orEmpty().lowercase() }
}

fun professionalLine(row: LocalRow): String =
    listOfNotNull(row.text("specialty"), row.text("phone"), row.text("location")).joinToString(" · ")
