package lar.app.reminders

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import lar.app.agenda.HOME_ZONE
import lar.app.agenda.NEW_EVENT
import lar.app.agenda.Operation
import lar.app.agenda.instantOf
import lar.app.agenda.wire
import lar.app.people.shownName
import lar.app.sync.LocalRow
import lar.app.sync.REMINDER
import lar.app.tasks.Recurrence
import lar.app.tasks.occurrences
import lar.app.tasks.parseRecurrence
import lar.app.tasks.toJson
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime

// O que as telas de lembrete mostram e gravam (docs/modulos/lembretes.md). Sem nada de Android.

const val PAST_TIME = "Esse horário já passou. Escolha outro."

/** As antecedências de um item, com o texto de cada uma. */
fun eventLeadOptions(allDay: Boolean): List<Pair<Int, String>> =
    if (allDay) {
        listOf(ALL_DAY_MORNING to "No dia às 08:00", ALL_DAY_EVE to "1 dia antes às 18:00")
    } else {
        TIMED_LEADS.zip(listOf("Na hora", "10 min antes", "30 min antes", "1 h antes", "1 dia antes", "2 dias antes"))
    }

val TASK_LEAD_OPTIONS: List<Pair<Int, String>> = TASK_LEADS.zip(listOf("No prazo", "1 dia antes"))

/** O lembrete que este usuário criou para o item. O criado aqui e ainda não aceito não traz quem. */
fun ownReminder(
    reminders: List<LocalRow>,
    itemId: String?,
    userId: String?,
): LocalRow? =
    reminders.find {
        itemId != null &&
            it.text("linked_id") == itemId &&
            (it.text("created_by") == userId || (it.text("created_by") == null && it.isNew))
    }

private fun ids(values: List<String>) = JsonArray(values.map(::JsonPrimitive))

/**
 * O que gravar no aviso de um item. `lead` nulo é "Não avisar". `itemId` pode ser `NEW_EVENT`: o
 * item que a operação anterior cria.
 */
fun warnOperation(
    existing: LocalRow?,
    kind: String,
    itemId: String,
    lead: Int?,
    recipients: List<String>,
): Operation? {
    if (lead == null || recipients.isEmpty()) {
        return existing?.let { Operation(REMINDER, it.id, null) }
    }
    if (existing == null || itemId == NEW_EVENT) {
        val fields =
            mapOf(
                "origin" to JsonPrimitive(kind),
                "linked_kind" to JsonPrimitive(kind),
                "linked_id" to JsonPrimitive(itemId),
                "lead_minutes" to JsonPrimitive(lead),
                "recipient_user_ids" to ids(recipients),
            )
        return Operation(REMINDER, null, fields)
    }
    val changes = mutableMapOf<String, JsonElement>()
    if (existing.leadMinutes() != lead) changes["lead_minutes"] = JsonPrimitive(lead)
    if (existing.recipients().sorted() != recipients.sorted()) changes["recipient_user_ids"] = ids(recipients)
    return if (changes.isEmpty()) null else Operation(REMINDER, existing.id, changes)
}

/**
 * "Este e os próximos" cria outro evento, e o aviso criado por outra pessoa fica no antigo. O que
 * dizer a quem dividiu a série; nulo quando não há o que dizer.
 */
fun leftBehind(
    reminders: List<LocalRow>,
    eventId: String,
    me: String?,
    users: List<LocalRow>,
    people: List<LocalRow>,
): String? {
    val names =
        reminders
            .filter { it.text("linked_id") == eventId && it.active() }
            .mapNotNull { it.text("created_by") }
            .filter { it != me }
            .distinct()
            .map { nameOf(it, me, users, people) }
    if (names.isEmpty()) return null
    val subject = if (names.size == 1) "O aviso criado por" else "Os avisos criados por"
    val verb = if (names.size == 1) "não passou" else "não passaram"
    return "$subject ${joined(names)} $verb para a série nova. Se precisar, crie o aviso de novo."
}

/** "você", ou o nome da pessoa daquele usuário. */
private fun nameOf(
    userId: String,
    me: String?,
    users: List<LocalRow>,
    people: List<LocalRow>,
): String {
    if (userId == me) return "você"
    val personId = users.find { it.id == userId }?.text("person_id")
    return people.find { it.id == personId }?.let(::shownName) ?: "outra pessoa"
}

private fun joined(names: List<String>): String =
    if (names.size < 2) names.joinToString() else "${names.dropLast(1).joinToString()} e ${names.last()}"

/** "avisa você e Bruno". */
fun warnsText(
    recipients: List<String>,
    me: String?,
    users: List<LocalRow>,
    people: List<LocalRow>,
): String = "avisa " + joined(recipients.sortedBy { it != me }.map { nameOf(it, me, users, people) })

/** "Toca no seu celular e no de Bruno". */
fun ringsText(
    recipients: List<String>,
    me: String?,
    users: List<LocalRow>,
    people: List<LocalRow>,
): String {
    val others = recipients.filter { it != me }.map { nameOf(it, me, users, people) }
    return when {
        recipients.isEmpty() -> "Escolha quem avisar."
        others.isEmpty() -> "Toca no seu celular"
        me in recipients -> "Toca no seu celular e no de ${joined(others)}"
        else -> "Toca no celular de ${joined(others)}"
    }
}

/** O formulário do lembrete manual. Horários de São Paulo. */
data class ManualDraft(
    val title: String = "",
    val subjectId: String? = null,
    val date: LocalDate,
    val time: LocalTime,
    val repeat: Recurrence? = null,
    val recipients: List<String> = emptyList(),
)

fun manualDraftOf(row: LocalRow): ManualDraft? {
    val once = row.text("fires_at")?.let { runCatching { Instant.parse(it).atZone(HOME_ZONE) }.getOrNull() }
    val date = once?.toLocalDate() ?: row.text("start_date")?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
    val time =
        once?.toLocalTime() ?: row.text("time_of_day")?.let { runCatching { LocalTime.parse(it) }.getOrNull() }
    if (date == null || time == null) return null
    return ManualDraft(
        title = row.text("title").orEmpty(),
        subjectId = row.text("subject_person_id"),
        date = date,
        time = time,
        repeat = if (once == null) parseRecurrence(row.values["recurrence"]) else null,
        recipients = row.recipients(),
    )
}

private fun whenChanged(
    before: ManualDraft?,
    after: ManualDraft,
) = before == null || before.date != after.date || before.time != after.time || before.repeat != after.repeat

fun manualProblem(
    before: ManualDraft?,
    after: ManualDraft,
    now: Instant,
): String? {
    val rule = after.repeat
    return when {
        after.title.isBlank() -> "Dê um título."
        after.recipients.isEmpty() -> "Escolha quem avisar."
        rule != null && occurrences(rule, after.date).firstOrNull() == null -> "Essa repetição não tem nenhuma data."
        rule == null && whenChanged(before, after) && instantOf(after.date, after.time, HOME_ZONE) <= now -> PAST_TIME
        else -> null
    }
}

/** Só o que mudou; sem `before`, tudo. */
fun manualFields(
    before: ManualDraft?,
    after: ManualDraft,
): Map<String, JsonElement> {
    val fields = mutableMapOf<String, JsonElement>()
    if (before == null) fields["origin"] = JsonPrimitive(MANUAL)
    if (before?.title != after.title.trim()) fields["title"] = JsonPrimitive(after.title.trim())
    if (before?.subjectId != after.subjectId) {
        fields["subject_person_id"] = after.subjectId?.let(::JsonPrimitive) ?: JsonNull
    }
    if (before?.recipients?.sorted() != after.recipients.sorted()) {
        fields["recipient_user_ids"] = ids(after.recipients)
    }
    if (whenChanged(before, after)) {
        val rule = after.repeat
        if (rule == null) {
            fields["fires_at"] = JsonPrimitive(wire(instantOf(after.date, after.time, HOME_ZONE)))
            fields["time_of_day"] = JsonNull
            fields["start_date"] = JsonNull
            fields["recurrence"] = JsonNull
        } else {
            fields["fires_at"] = JsonNull
            fields["time_of_day"] = JsonPrimitive(after.time.toString().take(5))
            fields["start_date"] = JsonPrimitive(after.date.toString())
            fields["recurrence"] = rule.toJson()
        }
    }
    return fields
}
