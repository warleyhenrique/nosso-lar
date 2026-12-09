package lar.app.agenda

import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import lar.app.people.ids
import lar.app.sync.LocalRow
import lar.app.tasks.Recurrence
import lar.app.tasks.occurrences
import lar.app.tasks.parseRecurrence
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit

// O evento, as exceções e as ocorrências dele (docs/modulos/agenda.md). As datas da repetição vêm
// de tasks/Recurrence.kt; os casos de contract/fixtures/recurrence.json são os mesmos da web.

val HOME_ZONE: ZoneId = ZoneId.of("America/Sao_Paulo")

private val INSTANT = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC)

/** Como a casa escreve um instante, para o mesmo valor não parecer uma mudança. */
fun wire(instant: Instant): String = INSTANT.format(instant)

/** Na hora que não existe, anda para a frente; na que acontece duas vezes, vale a primeira. */
fun instantOf(
    date: LocalDate,
    time: LocalTime,
    zone: ZoneId,
): Instant = LocalDateTime.of(date, time).atZone(zone).toInstant()

data class Event(
    val id: String,
    val title: String,
    val allDay: Boolean = false,
    val startsAt: Instant? = null,
    val endsAt: Instant? = null,
    val startDate: LocalDate? = null,
    val endDate: LocalDate? = null,
    val zone: ZoneId = HOME_ZONE,
    val location: String? = null,
    val notes: String? = null,
    val participantIds: List<String> = emptyList(),
    val groupIds: List<String> = emptyList(),
    val tagIds: List<String> = emptyList(),
    val recurrence: Recurrence? = null,
    /** Evento de consulta ou exame (F2.2): de quem é, e de onde vem. Só a casa grava. */
    val healthPersonId: String? = null,
    val sourceKind: String? = null,
    val sourceId: String? = null,
    /** A casa recusou a última mudança. */
    val rejection: String? = null,
) {
    /** A data, no fuso do evento, em que a série (ou o evento) começa. */
    val baseDate: LocalDate
        get() = if (allDay) startDate!! else startsAt!!.atZone(zone).toLocalDate()
}

/** A mudança de uma data de uma série. Nulo é "como na série". */
data class EventException(
    val id: String,
    val eventId: String,
    val date: LocalDate,
    val cancelled: Boolean = false,
    val title: String? = null,
    val startsAt: Instant? = null,
    val endsAt: Instant? = null,
    val startDate: LocalDate? = null,
    val endDate: LocalDate? = null,
    val location: String? = null,
    val notes: String? = null,
)

private fun LocalRow.instant(field: String): Instant? =
    text(field)?.let { runCatching { Instant.parse(it) }.getOrNull() }

private fun LocalRow.date(field: String): LocalDate? =
    text(field)?.let { runCatching { LocalDate.parse(it) }.getOrNull() }

private fun LocalRow.truth(field: String): Boolean = (values[field] as? JsonPrimitive)?.booleanOrNull == true

/** Nulo se ainda falta o início ou o fim: não há o que mostrar. */
fun LocalRow.agendaEvent(): Event? {
    val event =
        Event(
            id = id,
            title = text("title").orEmpty(),
            allDay = truth("all_day"),
            startsAt = instant("starts_at"),
            endsAt = instant("ends_at"),
            startDate = date("start_date"),
            endDate = date("end_date"),
            zone = text("timezone")?.let { runCatching { ZoneId.of(it) }.getOrNull() } ?: HOME_ZONE,
            location = text("location"),
            notes = text("notes"),
            participantIds = ids("participant_ids"),
            groupIds = ids("group_ids"),
            tagIds = ids("tag_ids"),
            recurrence = parseRecurrence(values["recurrence"]),
            healthPersonId = text("health_person_id"),
            sourceKind = text("source_kind"),
            sourceId = text("source_id"),
            rejection = rejection,
        )
    val complete =
        if (event.allDay) {
            event.startDate != null && event.endDate != null
        } else {
            event.startsAt != null && event.endsAt != null
        }
    return event.takeIf { complete }
}

fun LocalRow.agendaException(): EventException? {
    return EventException(
        id = id,
        eventId = text("event_id") ?: return null,
        date = date("occurrence_date") ?: return null,
        cancelled = truth("cancelled"),
        title = text("title"),
        startsAt = instant("starts_at"),
        endsAt = instant("ends_at"),
        startDate = date("start_date"),
        endDate = date("end_date"),
        location = text("location"),
        notes = text("notes"),
    )
}

/** Quando uma ocorrência acontece: dias inteiros (fim inclusivo) ou dois instantes. */
sealed interface Span {
    data class Days(
        val first: LocalDate,
        val last: LocalDate,
    ) : Span

    data class Hours(
        val start: Instant,
        val end: Instant,
    ) : Span
}

/** Uma ocorrência como ela acontece. */
data class Instance(
    val eventId: String,
    /** A data original na série. */
    val date: LocalDate,
    val span: Span,
    val title: String,
    val location: String? = null,
    val notes: String? = null,
    val exceptionId: String? = null,
)

/** A ocorrência de uma data, como a série a daria, sem exceção. */
fun seriesInstance(
    event: Event,
    date: LocalDate,
): Instance {
    val span =
        if (event.allDay) {
            Span.Days(date, date.plusDays(ChronoUnit.DAYS.between(event.startDate!!, event.endDate!!)))
        } else {
            val time = event.startsAt!!.atZone(event.zone).toLocalTime()
            val start = instantOf(date, time, event.zone)
            Span.Hours(start, start.plusMillis(event.endsAt!!.toEpochMilli() - event.startsAt.toEpochMilli()))
        }
    return Instance(event.id, date, span, event.title, event.location, event.notes)
}

private fun Instance.changedBy(exception: EventException): Instance {
    val moved =
        when (span) {
            is Span.Days -> {
                if (exception.startDate != null && exception.endDate != null) {
                    Span.Days(exception.startDate, exception.endDate)
                } else {
                    span
                }
            }
            is Span.Hours -> {
                if (exception.startsAt != null && exception.endsAt != null) {
                    Span.Hours(exception.startsAt, exception.endsAt)
                } else {
                    span
                }
            }
        }
    return copy(
        span = moved,
        exceptionId = exception.id,
        title = exception.title ?: title,
        location = exception.location ?: location,
        notes = exception.notes ?: notes,
    )
}

/** Os dias, no fuso dado, em que a ocorrência começa e termina. */
fun Span.days(zone: ZoneId): Pair<LocalDate, LocalDate> =
    when (this) {
        is Span.Days -> first to last
        // Terminar à meia-noite não ocupa o dia seguinte.
        is Span.Hours -> {
            val final = maxOf(end.minusMillis(1), start)
            start.atZone(zone).toLocalDate() to final.atZone(zone).toLocalDate()
        }
    }

private fun Span.order(): Instant =
    when (this) {
        is Span.Days -> first.atStartOfDay().toInstant(ZoneOffset.UTC)
        is Span.Hours -> start
    }

/** As ocorrências que tocam o intervalo (datas inclusivas, no fuso do evento), pelo início. */
fun expand(
    event: Event,
    exceptions: List<EventException>,
    from: LocalDate,
    to: LocalDate,
): List<Instance> {
    val rule = event.recurrence
    val mine = exceptions.filter { it.eventId == event.id }.associateBy { it.date }
    val dates =
        if (rule == null) {
            listOf(event.baseDate)
        } else {
            // Uma exceção pode trazer para dentro do intervalo uma data que vem depois dele.
            val last = mine.keys.fold(to) { a, b -> if (b > a) b else a }
            occurrences(rule, event.baseDate).takeWhile { it <= last }.toList()
        }
    return dates
        .mapNotNull { date ->
            val exception = if (rule == null) null else mine[date]
            if (exception?.cancelled == true) return@mapNotNull null
            val instance = seriesInstance(event, date)
            val shown = if (exception == null) instance else instance.changedBy(exception)
            val (first, final) = shown.span.days(event.zone)
            shown.takeIf { first <= to && final >= from }
        }.sortedBy { it.span.order() }
}
