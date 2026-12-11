package lar.app.reminders

import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.intOrNull
import lar.app.agenda.Event
import lar.app.agenda.EventException
import lar.app.agenda.Span
import lar.app.agenda.agendaEvent
import lar.app.agenda.agendaException
import lar.app.agenda.expand
import lar.app.agenda.instantOf
import lar.app.agenda.wire
import lar.app.documents.documentName
import lar.app.documents.documentPeople
import lar.app.documents.expiresOn
import lar.app.documents.expiringText
import lar.app.documents.noticeOf
import lar.app.documents.peopleText
import lar.app.health.FOLLOWUP
import lar.app.health.SKIPPED
import lar.app.health.TAKEN
import lar.app.health.dosesAt
import lar.app.health.medicationMoments
import lar.app.health.medicationTitle
import lar.app.health.pendingDate
import lar.app.health.vaccineNotice
import lar.app.people.ids
import lar.app.people.shownName
import lar.app.sync.LocalRow
import lar.app.tasks.HOME_ZONE
import lar.app.tasks.birthdaysBetween
import lar.app.tasks.done
import lar.app.tasks.dueDate
import lar.app.tasks.dueTime
import lar.app.tasks.occurrenceDate
import lar.app.tasks.occurrences
import lar.app.tasks.parseRecurrence
import lar.app.tasks.recurrence
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.temporal.ChronoUnit

// Quando cada lembrete toca (docs/07-lembretes.md). Sem nada de Android, para testar na JVM.
// Os casos de contract/fixtures/reminders.json são os mesmos da web.

const val MANUAL = "manual"
const val FROM_EVENT = "event"
const val FROM_TASK = "task"
const val BIRTHDAY = "birthday"
const val FROM_DOCUMENT = "expiry"
const val FROM_MEDICATION = "medication"
const val DONE = "done"
const val DISMISSED = "dismissed"

/** A hora do aviso de uma tarefa sem hora. */
private val TASK_TIME: LocalTime = LocalTime.of(9, 0)

/** O aniversário avisa 1 dia antes, a esta hora. */
private val BIRTHDAY_TIME: LocalTime = LocalTime.of(9, 0)

/** A validade avisa N dias antes e no dia, a esta hora. */
private val EXPIRY_TIME: LocalTime = LocalTime.of(9, 0)

const val DAY_MINUTES = 1440
val TIMED_LEADS = listOf(0, 10, 30, 60, DAY_MINUTES, 2 * DAY_MINUTES)

/** No dia às 08:00 e 1 dia antes às 18:00, contados da meia-noite do dia. */
const val ALL_DAY_MORNING = -480
const val ALL_DAY_EVE = 360
val TASK_LEADS = listOf(0, DAY_MINUTES)

/** O aviso feito para um tipo de item, quando o item mudou de tipo. */
fun eventLead(
    lead: Int,
    allDay: Boolean,
): Int =
    when {
        allDay && lead != ALL_DAY_MORNING && lead != ALL_DAY_EVE ->
            if (lead < DAY_MINUTES) ALL_DAY_MORNING else ALL_DAY_EVE
        !allDay && lead == ALL_DAY_MORNING -> 0
        !allDay && lead == ALL_DAY_EVE -> DAY_MINUTES
        else -> lead
    }

fun taskLead(lead: Int): Int = if (lead < DAY_MINUTES) 0 else DAY_MINUTES

fun LocalRow.leadMinutes(): Int = (values["lead_minutes"] as? JsonPrimitive)?.intOrNull ?: 0

fun LocalRow.active(): Boolean = (values["active"] as? JsonPrimitive)?.booleanOrNull != false

fun LocalRow.origin(): String = text("origin") ?: MANUAL

fun LocalRow.recipients(): List<String> = ids("recipient_user_ids")

private fun LocalRow.zone(): ZoneId = text("timezone")?.let { runCatching { ZoneId.of(it) }.getOrNull() } ?: HOME_ZONE

/** Em milissegundos, como a casa escreve: o `occurrence_at` de uma marca tem de bater. */
private fun instant(text: String?): Instant? =
    text?.let { runCatching { Instant.parse(it).truncatedTo(ChronoUnit.MILLIS) }.getOrNull() }

/** O que o celular tem para calcular os toques. */
data class ReminderData(
    val reminders: List<LocalRow> = emptyList(),
    val acks: List<LocalRow> = emptyList(),
    val events: List<LocalRow> = emptyList(),
    val exceptions: List<LocalRow> = emptyList(),
    val tasks: List<LocalRow> = emptyList(),
    val completions: List<LocalRow> = emptyList(),
    val people: List<LocalRow> = emptyList(),
    val documents: List<LocalRow> = emptyList(),
    val documentTypes: List<LocalRow> = emptyList(),
    val vaccinations: List<LocalRow> = emptyList(),
    val medications: List<LocalRow> = emptyList(),
    val doses: List<LocalRow> = emptyList(),
    /** Para o "Tomado às · [nome]". */
    val users: List<LocalRow> = emptyList(),
)

/** Uma ocorrência de um lembrete. */
data class Firing(
    /** O id do lembrete, ou o da pessoa no aniversário. */
    val reminderId: String,
    val origin: String,
    /** O `occurrence_at`, calculado no fuso do lembrete: é o que o "Feito" grava. */
    val key: Instant,
    /** Quando este celular toca. */
    val at: Instant,
    val title: String,
    /** O evento, a tarefa ou o documento. */
    val itemId: String? = null,
    /** A data da ocorrência no item. */
    val itemDate: LocalDate? = null,
    val subjectId: String? = null,
    /** O reforço da dose: o segundo toque da mesma ocorrência. */
    val followup: Boolean = false,
    /** Dose já registrada: não toca, mas a linha do alarme fica. */
    val closed: Boolean = false,
) {
    /** Identifica o toque no banco local e na notificação. */
    val tag: String get() = "$reminderId|${wire(key)}" + if (followup) "|followup" else ""
}

private data class Moment(
    val key: Instant,
    val at: Instant,
    val title: String,
    val date: LocalDate? = null,
)

/** As ocorrências de um lembrete que tocam entre `from` e `to`, pausado ou não. */
fun firingsOf(
    reminder: LocalRow,
    data: ReminderData,
    from: Instant,
    to: Instant,
    phoneZone: ZoneId,
): List<Firing> {
    val origin = reminder.origin()
    val itemId = reminder.text("linked_id")
    val moments =
        when (origin) {
            FROM_EVENT -> eventMoments(reminder, data, from, to)
            FROM_TASK -> taskMoments(reminder, data, to)
            FROM_DOCUMENT -> expiryMoments(reminder, data)
            FROM_MEDICATION -> remedyMoments(reminder, data, from, to, phoneZone)
            else -> manualMoments(reminder, from, to, phoneZone)
        }
    return moments
        .filter { it.at >= from && it.at <= to }
        .sortedBy { it.at }
        .map {
            Firing(
                reminderId = reminder.id,
                origin = origin,
                key = it.key,
                at = it.at,
                title = it.title,
                itemId = itemId,
                itemDate = it.date,
                subjectId = reminder.text("subject_person_id"),
            )
        }
}

/** Os horários saem do remédio; sem ele (não se vê, ou foi apagado), nada toca. */
private fun remedyMoments(
    reminder: LocalRow,
    data: ReminderData,
    from: Instant,
    to: Instant,
    phoneZone: ZoneId,
): List<Moment> {
    val medication = data.medications.find { it.id == reminder.text("linked_id") } ?: return emptyList()
    return medicationMoments(medication, from, to, phoneZone)
        .map { Moment(it.key, it.at, medicationTitle(medication), it.date) }
}

private fun manualMoments(
    reminder: LocalRow,
    from: Instant,
    to: Instant,
    phoneZone: ZoneId,
): List<Moment> {
    val title = reminder.text("title").orEmpty()
    instant(reminder.text("fires_at"))?.let { return listOf(Moment(it, it, title)) }
    val rule = parseRecurrence(reminder.values["recurrence"]) ?: return emptyList()
    val start = reminder.text("start_date")?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
    val time = reminder.text("time_of_day")?.let { runCatching { LocalTime.parse(it) }.getOrNull() }
    if (start == null || time == null) return emptyList()
    val first = from.atZone(phoneZone).toLocalDate().minusDays(1)
    val last = to.atZone(phoneZone).toLocalDate().plusDays(1)
    return occurrences(rule, start)
        .dropWhile { it < first }
        .takeWhile { it <= last }
        // A chave é a hora da casa; o toque, a hora do lugar onde o celular está.
        .map { Moment(instantOf(it, time, reminder.zone()), instantOf(it, time, phoneZone), title, it) }
        .toList()
}

private fun eventMoments(
    reminder: LocalRow,
    data: ReminderData,
    from: Instant,
    to: Instant,
): List<Moment> {
    val event: Event = data.events.find { it.id == reminder.text("linked_id") }?.agendaEvent() ?: return emptyList()
    val exceptions: List<EventException> = data.exceptions.mapNotNull { it.agendaException() }
    val lead = Duration.ofMinutes(eventLead(reminder.leadMinutes(), event.allDay).toLong())
    // Folga dos dois lados: o aviso sai até 2 dias antes do evento.
    val first = from.atZone(event.zone).toLocalDate().minusDays(3)
    val last = to.atZone(event.zone).toLocalDate().plusDays(3)
    return expand(event, exceptions, first, last).map { instance ->
        val anchor =
            when (val span = instance.span) {
                is Span.Hours -> span.start
                is Span.Days -> instantOf(span.first, LocalTime.MIDNIGHT, event.zone)
            }
        val at = anchor.minus(lead)
        Moment(at, at, instance.title, instance.date)
    }
}

private fun taskMoments(
    reminder: LocalRow,
    data: ReminderData,
    to: Instant,
): List<Moment> {
    val task = data.tasks.find { it.id == reminder.text("linked_id") } ?: return emptyList()
    val due = task.dueDate() ?: return emptyList()
    val rule = task.recurrence()
    if (rule == null && task.done()) return emptyList()
    val zone = reminder.zone()
    val dates =
        if (rule == null) {
            listOf(due)
        } else {
            val marked =
                data.completions
                    .filter { it.text("task_id") == task.id }
                    .mapNotNull { it.occurrenceDate() }
                    .toSet()
            val last = to.atZone(zone).toLocalDate().plusDays(2)
            occurrences(rule, due).takeWhile { it <= last }.filter { it !in marked }.toList()
        }
    val lead = Duration.ofMinutes(taskLead(reminder.leadMinutes()).toLong())
    return dates.map { date ->
        val at = instantOf(date, task.dueTime() ?: TASK_TIME, zone).minus(lead)
        Moment(at, at, task.text("title").orEmpty(), date)
    }
}

/** O aviso de vacina toca uma vez, às 09:00 do dia previsto (ADR 0042). */
private fun vaccineMoments(
    reminder: LocalRow,
    data: ReminderData,
): List<Moment> {
    val dose = data.vaccinations.find { it.id == reminder.text("linked_id") } ?: return emptyList()
    val date = pendingDate(dose, data.vaccinations) ?: return emptyList()
    val at = instantOf(date, EXPIRY_TIME, reminder.zone())
    val person = data.people.find { it.id == dose.text("person_id") }
    return listOf(Moment(at, at, "${vaccineNotice(dose, person)} hoje", date))
}

private fun expiryMoments(
    reminder: LocalRow,
    data: ReminderData,
): List<Moment> {
    if (reminder.text("linked_kind") == "vaccination") return vaccineMoments(reminder, data)
    val document = data.documents.find { it.id == reminder.text("linked_id") } ?: return emptyList()
    val expires = document.expiresOn() ?: return emptyList()
    val owners = documentPeople(document, data.people)
    val whose = owners.takeIf { it.isNotEmpty() }?.let { " de ${peopleText(it.map(::shownName))}" }.orEmpty()
    val name = documentName(document, data.documentTypes) + whose
    return listOf(noticeOf(document, data.documentTypes), 0).map { before ->
        val at = instantOf(expires.minusDays(before.toLong()), EXPIRY_TIME, reminder.zone())
        Moment(at, at, "$name ${expiringText(before.toLong())}", expires)
    }
}

/**
 * A ocorrência já foi encerrada para este usuário: "Feito" de qualquer um, "Dispensar" dele ou, na
 * dose, o registro de "Tomei" ou "Não tomou".
 */
fun closed(
    firing: Firing,
    acks: List<LocalRow>,
    userId: String?,
    doses: List<LocalRow> = emptyList(),
): Boolean =
    (
        firing.origin == FROM_MEDICATION &&
            dosesAt(doses, firing.itemId.orEmpty(), firing.key).any { it.text("status") in setOf(TAKEN, SKIPPED) }
    ) ||
        acks.any { ack ->
            ack.text("reminder_id") == firing.reminderId &&
                instant(ack.text("occurrence_at")) == firing.key &&
                (ack.text("action") == DONE || ack.text("user_id") == userId)
        }

/** O que toca neste celular entre `from` e `to`. */
fun plan(
    data: ReminderData,
    userId: String,
    from: Instant,
    to: Instant,
    phoneZone: ZoneId,
    birthdays: Boolean,
): List<Firing> {
    val mine =
        data.reminders
            .filter { it.active() && userId in it.recipients() }
            .flatMap { firingsOf(it, data, from, to, phoneZone) }
            // A dose fechada segue no plano, marcada: apagar o registro não faz o alarme voltar.
            .mapNotNull {
                when {
                    !closed(it, data.acks, userId, data.doses) -> it
                    it.origin == FROM_MEDICATION -> it.copy(closed = true)
                    else -> null
                }
            }
            // A dose toca de novo aos 30 minutos, se ninguém marcar.
            .flatMap {
                if (it.origin == FROM_MEDICATION) {
                    listOf(it, it.copy(at = it.at.plus(FOLLOWUP), followup = true))
                } else {
                    listOf(it)
                }
            }
    val parties = if (birthdays) birthdayFirings(data.people, from, to, phoneZone) else emptyList()
    return (mine + parties).sortedBy { it.at }
}

private fun birthdayFirings(
    people: List<LocalRow>,
    from: Instant,
    to: Instant,
    phoneZone: ZoneId,
): List<Firing> {
    val first = from.atZone(phoneZone).toLocalDate()
    val last = to.atZone(phoneZone).toLocalDate().plusDays(1)
    return people.flatMap { person ->
        val born = person.text("birth_date")?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
        if (born == null) return@flatMap emptyList<Firing>()
        birthdaysBetween(born, first, last).mapNotNull { (date, years) ->
            val at = instantOf(date.minusDays(1), BIRTHDAY_TIME, phoneZone)
            val title = "Amanhã é aniversário de ${shownName(person)} · $years ${if (years == 1) "ano" else "anos"}"
            if (at < from || at > to) null else Firing(person.id, BIRTHDAY, at, at, title, itemDate = date)
        }
    }
}

private fun isActiveUser(user: LocalRow): Boolean = (user.values["active"] as? JsonPrimitive)?.booleanOrNull == true

/** Os usuários de uma pessoa; sem acesso, os dos responsáveis por ela. */
private fun usersFor(
    personId: String,
    people: List<LocalRow>,
    users: List<LocalRow>,
): List<String> {
    val own = users.filter { it.text("person_id") == personId && isActiveUser(it) }.map { it.id }
    if (own.isNotEmpty()) return own
    val guardians = people.find { it.id == personId }?.ids("guardian_user_ids").orEmpty()
    return guardians.filter { id -> users.any { it.id == id && isActiveUser(it) } }
}

/** Avisados de partida do evento: quem criou e os participantes com acesso. */
fun eventRecipients(
    creator: String,
    participantIds: List<String>,
    users: List<LocalRow>,
): List<String> {
    val theirs =
        users.filter { it.text("person_id") in participantIds && isActiveUser(it) }.map { it.id }
    return (listOf(creator) + theirs).distinct()
}

/** Avisados de partida da tarefa: quem criou e quem faz (sem acesso, os responsáveis). */
fun taskRecipients(
    creator: String,
    personId: String?,
    groupId: String?,
    people: List<LocalRow>,
    groups: List<LocalRow>,
    users: List<LocalRow>,
): List<String> {
    val doers = personId?.let(::listOf) ?: groups.find { it.id == groupId }?.ids("member_person_ids").orEmpty()
    return (listOf(creator) + doers.flatMap { usersFor(it, people, users) }).distinct()
}
