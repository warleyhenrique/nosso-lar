package lar.app.documents

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.intOrNull
import lar.app.lists.textKey
import lar.app.people.idList
import lar.app.people.ids
import lar.app.people.shownName
import lar.app.sync.LocalRow
import java.time.LocalDate
import java.time.temporal.ChronoUnit

// Documentos (docs/modulos/documentos.md). Sem nada de Android, para testar na JVM.

const val DEFAULT_NOTICE_DAYS = 30
private const val MAX_NOTICE_DAYS = 365

private fun LocalRow.date(field: String): LocalDate? =
    text(field)?.let { runCatching { LocalDate.parse(it) }.getOrNull() }

fun LocalRow.expiresOn(): LocalDate? = date("expires_on")

fun LocalRow.noticeDays(): Int? = (values["notice_days"] as? JsonPrimitive)?.intOrNull

fun LocalRow.builtinType(): Boolean = (values["builtin"] as? JsonPrimitive)?.booleanOrNull == true

private fun typeOf(
    document: LocalRow,
    types: List<LocalRow>,
): LocalRow? = types.find { it.id == document.text("type_id") }

/** Com quantos dias de antecedência avisar: o do documento ou, se vazio, o do tipo. */
fun noticeOf(
    document: LocalRow,
    types: List<LocalRow>,
): Int = document.noticeDays() ?: typeOf(document, types)?.noticeDays() ?: DEFAULT_NOTICE_DAYS

fun typeName(
    document: LocalRow,
    types: List<LocalRow>,
): String = typeOf(document, types)?.text("name") ?: "Documento"

/** O título; sem ele, o tipo. */
fun documentName(
    document: LocalRow,
    types: List<LocalRow>,
): String = document.text("title") ?: typeName(document, types)

fun expiringText(days: Long): String =
    when (days) {
        0L -> "vence hoje"
        1L -> "vence amanhã"
        else -> "vence em $days dias"
    }

enum class ExpiryTone { Valid, Soon, Expired }

data class Expiry(
    val tone: ExpiryTone,
    val text: String,
)

/** A situação do chip. Sem validade, nulo. */
fun expiryOf(
    document: LocalRow,
    types: List<LocalRow>,
    today: LocalDate,
): Expiry? {
    val expires = document.expiresOn() ?: return null
    val days = ChronoUnit.DAYS.between(today, expires)
    return when {
        days < 0 -> Expiry(ExpiryTone.Expired, "vencido")
        days <= noticeOf(document, types) -> Expiry(ExpiryTone.Soon, expiringText(days))
        else -> Expiry(ExpiryTone.Valid, "válido")
    }
}

/** O cartão "Vencendo": os vencidos e os que estão dentro do aviso, o mais urgente primeiro. */
fun expiring(
    documents: List<LocalRow>,
    types: List<LocalRow>,
    today: LocalDate,
): List<LocalRow> =
    documents
        .filter { document ->
            val tone = expiryOf(document, types, today)?.tone
            tone == ExpiryTone.Soon || tone == ExpiryTone.Expired
        }.sortedBy { it.expiresOn() }

private fun bare(text: String): String = textKey(text).filter(Char::isLetterOrDigit)

/** Busca por tipo, título ou número; o número casa com ou sem pontos e traços. */
fun matches(
    document: LocalRow,
    types: List<LocalRow>,
    query: String,
): Boolean {
    val wanted = textKey(query)
    if (wanted.isEmpty()) return true
    val fields = listOfNotNull(typeName(document, types), document.text("title"), document.text("number"))
    if (fields.any { wanted in textKey(it) }) return true
    val digits = bare(query)
    val number = document.text("number")
    return digits.isNotEmpty() && number != null && digits in bare(number)
}

/** Na lista só o fim do número aparece: o número inteiro fica no documento. */
fun shortNumber(number: String): String = if (number.length <= 4) number else "final ${number.takeLast(4)}"

/** "Ana", "Ana e Bruno", "Ana, Bruno e Clara". */
fun peopleText(names: List<String>): String =
    if (names.size < 2) names.firstOrNull().orEmpty() else "${names.dropLast(1).joinToString(", ")} e ${names.last()}"

/** As pessoas do documento, na ordem dele. */
fun documentPeople(
    document: LocalRow,
    people: List<LocalRow>,
): List<LocalRow> = document.ids("person_ids").mapNotNull { id -> people.find { it.id == id } }

/** Cada pessoa com os documentos dela, por nome. O dividido aparece no grupo de cada uma. */
fun byPerson(
    documents: List<LocalRow>,
    people: List<LocalRow>,
    types: List<LocalRow>,
): List<Pair<LocalRow, List<LocalRow>>> {
    val theirs =
        documents
            .flatMap { document -> document.ids("person_ids").map { it to document } }
            .groupBy({ it.first }, { it.second })
    return people
        .filter { it.id in theirs }
        .sortedBy { textKey(shownName(it)) }
        .map { person -> person to theirs.getValue(person.id).sortedBy { textKey(documentName(it, types)) } }
}

data class DocumentDraft(
    /** Na ordem da escolha: a primeira é a do aviso de validade. */
    val personIds: List<String> = emptyList(),
    val typeId: String? = null,
    val title: String = "",
    val number: String = "",
    val issuedOn: LocalDate? = null,
    val expiresOn: LocalDate? = null,
    /** Como foi digitado; vazio vale o do tipo. */
    val notice: String = "",
    val notes: String = "",
)

fun documentDraftOf(document: LocalRow): DocumentDraft =
    DocumentDraft(
        personIds = document.ids("person_ids"),
        typeId = document.text("type_id"),
        title = document.text("title").orEmpty(),
        number = document.text("number").orEmpty(),
        issuedOn = document.date("issued_on"),
        expiresOn = document.expiresOn(),
        notice = document.noticeDays()?.toString().orEmpty(),
        notes = document.text("notes").orEmpty(),
    )

private fun days(typed: String): Int? = typed.trim().toIntOrNull()?.takeIf { it in 1..MAX_NOTICE_DAYS }

private const val BAD_NOTICE = "A antecedência vai de 1 a 365 dias."

fun documentProblem(draft: DocumentDraft): String? =
    when {
        draft.personIds.isEmpty() -> "Escolha de quem é."
        draft.typeId == null -> "Escolha o tipo."
        draft.notice.isNotBlank() && days(draft.notice) == null -> BAD_NOTICE
        else -> null
    }

private fun fieldsOf(draft: DocumentDraft): Map<String, JsonElement> {
    fun text(value: String?): JsonElement = value?.trim()?.takeIf { it.isNotEmpty() }?.let(::JsonPrimitive) ?: JsonNull
    return mapOf(
        "person_ids" to idList(draft.personIds),
        "type_id" to text(draft.typeId),
        "title" to text(draft.title),
        "number" to text(draft.number),
        "issued_on" to text(draft.issuedOn?.toString()),
        "expires_on" to text(draft.expiresOn?.toString()),
        "notice_days" to (days(draft.notice)?.let(::JsonPrimitive) ?: JsonNull),
        "notes" to text(draft.notes),
    )
}

/**
 * O que gravar. `before` é como o formulário abriu: só vai o que a pessoa mudou, para não desfazer o
 * que outro mudou enquanto isso. No novo, só o que tem valor.
 */
fun documentFields(
    before: DocumentDraft?,
    draft: DocumentDraft,
): Map<String, JsonElement> {
    val after = fieldsOf(draft)
    if (before == null) return after.filterValues { it != JsonNull }
    val was = fieldsOf(before)
    return after.filter { (field, value) -> was[field] != value }
}

fun typeProblem(
    types: List<LocalRow>,
    id: String?,
    name: String,
    notice: String,
): String? =
    when {
        name.isBlank() -> "Dê um nome ao tipo."
        types.any { it.id != id && textKey(it.text("name").orEmpty()) == textKey(name) } ->
            "Já existe um tipo com esse nome."
        days(notice) == null -> BAD_NOTICE
        else -> null
    }

/** O tipo de fábrica muda a antecedência, não o nome. */
fun typeFields(
    type: LocalRow?,
    name: String,
    notice: String,
): Map<String, JsonElement> {
    val fields = mutableMapOf<String, JsonElement>()
    if (type?.builtinType() != true) fields["name"] = JsonPrimitive(name.trim())
    days(notice)?.let { fields["notice_days"] = JsonPrimitive(it) }
    return fields
}
