package lar.app.agenda

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import lar.app.people.shownName
import lar.app.sync.EVENT
import lar.app.sync.EVENT_EXCEPTION
import lar.app.sync.LocalRow
import lar.app.sync.SyncEngine
import lar.app.sync.SyncStore
import lar.app.sync.TASK
import lar.app.tasks.Freq
import lar.app.tasks.Recurrence
import lar.app.tasks.Split
import lar.app.tasks.birthdaysBetween
import lar.app.tasks.homeNow
import lar.app.tasks.occurrences
import lar.app.tasks.parseRecurrence
import lar.app.tasks.splitRule
import lar.app.tasks.toJson
import java.text.Normalizer
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.time.temporal.TemporalAdjusters
import java.util.Locale

// As regras de docs/modulos/agenda.md, as mesmas da web (agenda-rules.ts). A tela só desenha o que
// sai daqui.

/** Uma ocorrência num dia da tela, com o evento de onde veio. */
data class AgendaItem(
    val event: Event,
    val instance: Instance,
    /** A hora de quem olha; nula no dia todo e nos dias seguintes de um evento longo. */
    val time: LocalTime?,
) {
    val key: String get() = "${event.id}:${instance.date}"
}

/** O aniversário de uma pessoa num dia. Calculado do nascimento: não é um evento gravado. */
data class Birthday(
    val person: LocalRow,
    val date: LocalDate,
    /** A idade que a pessoa faz nele. */
    val age: Int,
) {
    val title: String
        get() = "Aniversário de ${shownName(person)} · ${if (age == 1) "1 ano" else "$age anos"}"
}

data class AgendaDay(
    val date: LocalDate,
    val items: List<AgendaItem>,
    /** Aparecem antes dos eventos. */
    val birthdays: List<Birthday> = emptyList(),
) {
    val empty: Boolean get() = items.isEmpty() && birthdays.isEmpty()
}

fun birthDate(person: LocalRow): LocalDate? =
    person.text("birth_date")?.let { runCatching { LocalDate.parse(it) }.getOrNull() }

/** Os aniversários do intervalo. Com filtro de etiqueta não há; com filtro de pessoa, só o dela. */
fun birthdays(
    people: List<LocalRow>,
    from: LocalDate,
    to: LocalDate,
    filter: AgendaFilter = AgendaFilter(),
): List<Birthday> {
    if (filter.tagId != null) return emptyList()
    return people
        .filter { filter.personId == null || it.id == filter.personId }
        .flatMap { person ->
            val born = birthDate(person) ?: return@flatMap emptyList()
            birthdaysBetween(born, from, to).map { (date, age) -> Birthday(person, date, age) }
        }.sortedWith(compareBy<Birthday> { it.date }.thenBy { it.title.lowercase() })
}

data class AgendaFilter(
    val personId: String? = null,
    val tagId: String? = null,
) {
    val active: Boolean get() = personId != null || tagId != null
}

/** Sem participantes é da família toda, e aparece no filtro de qualquer pessoa. */
fun matches(
    event: Event,
    filter: AgendaFilter,
): Boolean {
    val person = filter.personId
    if (person != null && event.participantIds.isNotEmpty() && person !in event.participantIds) return false
    return filter.tagId == null || filter.tagId in event.tagIds
}

/** Os dias do intervalo, cada um com o que acontece nele: primeiro o dia todo, depois pela hora. */
fun agendaDays(
    events: List<Event>,
    exceptions: List<EventException>,
    from: LocalDate,
    to: LocalDate,
    zone: ZoneId,
    filter: AgendaFilter = AgendaFilter(),
    people: List<LocalRow> = emptyList(),
): List<AgendaDay> {
    val born = birthdays(people, from, to, filter)
    // Um dia de folga de cada lado: o fuso de quem olha pode empurrar a hora para outro dia.
    val found =
        events.filter { matches(it, filter) }.flatMap { event ->
            expand(event, exceptions, from.minusDays(1), to.plusDays(1)).map { event to it }
        }
    return generateSequence(from) { it.plusDays(1) }
        .takeWhile { it <= to }
        .map { date ->
            val items =
                found.mapNotNull { (event, instance) ->
                    val (first, last) = instance.span.days(zone)
                    if (date < first || date > last) return@mapNotNull null
                    val span = instance.span
                    val time =
                        if (span is Span.Hours && date == first) span.start.atZone(zone).toLocalTime() else null
                    AgendaItem(event, instance, time)
                }
            val order = compareBy<AgendaItem> { it.time ?: LocalTime.MIN }.thenBy { it.instance.title.lowercase() }
            AgendaDay(date, items.sortedWith(order), born.filter { it.date == date })
        }.toList()
}

/** Uma linha de "Próximos eventos" na tela de uma pessoa. */
data class Upcoming(
    val title: String,
    val date: LocalDate,
    /** Nula no dia todo e no aniversário. */
    val time: LocalTime?,
    val birthday: Boolean = false,
) {
    /** "qua, 16/06 · 17:00". */
    val support: String
        get() = "${weekdayName(date).take(3)}, ${SHORT.format(date)} · ${time?.let(::clock) ?: "Dia todo"}"
}

/**
 * Os próximos da pessoa: os eventos em que ela é participante (os da família toda, não) e o
 * aniversário dela, de agora até um ano à frente.
 */
fun upcoming(
    events: List<Event>,
    exceptions: List<EventException>,
    person: LocalRow,
    now: Instant,
    zone: ZoneId,
    limit: Int = 3,
): List<Upcoming> {
    val today = homeNow(now).toLocalDate()
    val last = today.plusYears(1).minusDays(1)
    val found =
        events
            .filter { person.id in it.participantIds }
            .flatMap { event ->
                // Um dia de folga: o que começou ontem em outro fuso pode não ter terminado.
                expand(event, exceptions, today.minusDays(1), last).mapNotNull { instance ->
                    when (val span = instance.span) {
                        is Span.Days -> Upcoming(instance.title, span.first, null).takeIf { span.last >= today }
                        is Span.Hours -> {
                            val start = span.start.atZone(zone)
                            Upcoming(instance.title, start.toLocalDate(), start.toLocalTime())
                                .takeIf { span.end > now }
                        }
                    }
                }
            }
    val born = birthdays(listOf(person), today, last).map { Upcoming(it.title, it.date, null, birthday = true) }
    return (born + found)
        .sortedWith(
            compareBy<Upcoming> { it.date }
                .thenBy { !it.birthday }
                .thenBy { it.time ?: LocalTime.MIN }
                .thenBy { it.title.lowercase() },
        ).take(limit)
}

fun mondayOf(date: LocalDate): LocalDate = date.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))

/** As semanas inteiras, de segunda a domingo, que cobrem o mês de `date`. */
fun monthRange(date: LocalDate): Pair<LocalDate, LocalDate> {
    val last = date.with(TemporalAdjusters.lastDayOfMonth())
    return mondayOf(date.withDayOfMonth(1)) to mondayOf(last).plusDays(6)
}

private val WEEKDAYS = listOf("segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo")
private val BR = Locale.forLanguageTag("pt-BR")
private val SHORT = DateTimeFormatter.ofPattern("dd/MM", BR)
private val FULL = DateTimeFormatter.ofPattern("dd/MM/yyyy", BR)
private val CLOCK = DateTimeFormatter.ofPattern("HH:mm", BR)
private val MONTH = DateTimeFormatter.ofPattern("MMMM 'de' yyyy", BR)

fun weekdayName(date: LocalDate): String = WEEKDAYS[date.dayOfWeek.ordinal]

/** "quarta, 09/06". */
fun dayTitle(date: LocalDate): String = "${weekdayName(date)}, ${SHORT.format(date)}"

fun monthTitle(date: LocalDate): String = MONTH.format(date).replaceFirstChar { it.uppercase() }

fun clock(time: LocalTime): String = CLOCK.format(time)

fun fullDate(date: LocalDate): String = FULL.format(date)

/** "quarta, 09/06/2027, 17:00 às 18:00". Em outro fuso, também o horário da casa. */
fun whenText(
    instance: Instance,
    event: Event,
    zone: ZoneId,
): String {
    fun day(date: LocalDate) = "${weekdayName(date)}, ${fullDate(date)}"
    return when (val span = instance.span) {
        is Span.Days -> {
            val days = if (span.first == span.last) day(span.first) else "${day(span.first)} a ${day(span.last)}"
            "$days, dia todo"
        }
        is Span.Hours -> {
            fun hours(where: ZoneId): String {
                val from = span.start.atZone(where)
                val to = span.end.atZone(where)
                // Terminar à meia-noite ainda é o mesmo dia.
                val lastDay =
                    span.end
                        .minusMillis(1)
                        .atZone(where)
                        .toLocalDate()
                return if (from.toLocalDate() == lastDay) {
                    "${day(from.toLocalDate())}, ${clock(from.toLocalTime())} às ${clock(to.toLocalTime())}"
                } else {
                    "${day(from.toLocalDate())}, ${clock(from.toLocalTime())} até " +
                        "${day(to.toLocalDate())}, ${clock(to.toLocalTime())}"
                }
            }
            val here = hours(zone)
            if (here == hours(event.zone)) return here
            val city =
                event.zone.id
                    .substringAfterLast('/')
                    .replace('_', ' ')
                    .replace("Sao Paulo", "São Paulo")
            "$here (${clock(span.start.atZone(event.zone).toLocalTime())} em $city)"
        }
    }
}

/** O que a pessoa preencheu em "Novo evento" ou ao editar. Horas no fuso do evento. */
data class EventDraft(
    val title: String = "",
    val allDay: Boolean = false,
    val startDate: LocalDate,
    val startTime: LocalTime = LocalTime.of(9, 0),
    val endDate: LocalDate = startDate,
    val endTime: LocalTime = LocalTime.of(10, 0),
    val location: String = "",
    val notes: String = "",
    val participantIds: List<String> = emptyList(),
    val groupIds: List<String> = emptyList(),
    val tagIds: List<String> = emptyList(),
    val repeat: Recurrence? = null,
) {
    /** Mudar o início leva o fim junto, mantendo a duração. */
    fun moveStart(
        date: LocalDate = startDate,
        time: LocalTime = startTime,
    ): EventDraft {
        val length = ChronoUnit.MINUTES.between(startDate.atTime(startTime), endDate.atTime(endTime))
        val end = date.atTime(time).plusMinutes(length)
        return copy(startDate = date, startTime = time, endDate = end.toLocalDate(), endTime = end.toLocalTime())
    }
}

/** O formulário aberto numa ocorrência. */
fun draftOf(
    event: Event,
    instance: Instance,
): EventDraft {
    val base =
        when (val span = instance.span) {
            is Span.Days -> EventDraft(allDay = true, startDate = span.first, endDate = span.last)
            is Span.Hours -> {
                val start = span.start.atZone(event.zone)
                val end = span.end.atZone(event.zone)
                EventDraft(
                    startDate = start.toLocalDate(),
                    startTime = start.toLocalTime(),
                    endDate = end.toLocalDate(),
                    endTime = end.toLocalTime(),
                )
            }
        }
    return base.copy(
        title = instance.title,
        location = instance.location.orEmpty(),
        notes = instance.notes.orEmpty(),
        participantIds = event.participantIds,
        groupIds = event.groupIds,
        tagIds = event.tagIds,
        repeat = event.recurrence,
    )
}

/** Nulo quando pode salvar. */
fun draftProblem(draft: EventDraft): String? {
    if (draft.title.isBlank()) return "Dê um título ao evento."
    val wrong =
        if (draft.allDay) {
            draft.endDate < draft.startDate
        } else {
            draft.endDate.atTime(draft.endTime) <= draft.startDate.atTime(draft.startTime)
        }
    if (wrong) return "O fim precisa ser depois do início."
    val rule = draft.repeat
    if (rule != null && occurrences(rule, draft.startDate).none()) return "Essa repetição não tem nenhuma data."
    return null
}

/** O rascunho como texto, para a tela não o perder ao ser recriada. */
fun EventDraft.pack(): ArrayList<String> =
    arrayListOf(
        title,
        allDay.toString(),
        startDate.toString(),
        startTime.toString(),
        endDate.toString(),
        endTime.toString(),
        location,
        notes,
        participantIds.joinToString(","),
        groupIds.joinToString(","),
        tagIds.joinToString(","),
        repeat?.toJson()?.toString().orEmpty(),
    )

fun unpackEventDraft(packed: List<String>): EventDraft {
    fun ids(at: Int) = packed[at].split(",").filter { it.isNotEmpty() }
    return EventDraft(
        title = packed[0],
        allDay = packed[1].toBoolean(),
        startDate = LocalDate.parse(packed[2]),
        startTime = LocalTime.parse(packed[3]),
        endDate = LocalDate.parse(packed[4]),
        endTime = LocalTime.parse(packed[5]),
        location = packed[6],
        notes = packed[7],
        participantIds = ids(8),
        groupIds = ids(9),
        tagIds = ids(10),
        repeat = packed[11].takeIf { it.isNotEmpty() }?.let { parseRecurrence(Json.parseToJsonElement(it)) },
    )
}

/** A ocorrência de uma data da série, onde quer que uma exceção a tenha posto. */
fun instanceOf(
    event: Event,
    exceptions: List<EventException>,
    date: LocalDate,
): Instance {
    val moved = exceptions.filter { it.eventId == event.id && it.date == date && !it.cancelled }
    val far = moved.flatMap { listOfNotNull(it.startDate, it.startsAt?.atZone(event.zone)?.toLocalDate()) }
    val around = far + date
    val first = around.minBy { it.toEpochDay() }
    val last = around.maxBy { it.toEpochDay() }
    return expand(event, exceptions, first.minusDays(1), last.plusDays(1)).find { it.date == date }
        ?: seriesInstance(event, if (event.recurrence != null) date else event.baseDate)
}

/** As de fábrica que a casa não deixa renomear nem apagar: "escola" e "saúde". */
val FIXED_TAGS =
    setOf("019c0000-0000-7000-8000-00000000e001", "019c0000-0000-7000-8000-00000000e002")

/** Os cinco tons de docs/design/tokens.md, com o nome que a tela diz. */
val TAG_COLORS =
    listOf(
        "pastel-butter" to "Âmbar",
        "pastel-sky" to "Azul",
        "pastel-sage" to "Verde",
        "pastel-lavender" to "Rosa",
        "pastel-peach" to "Pêssego",
    )

private fun tagKey(name: String): String =
    Normalizer
        .normalize(name.trim(), Normalizer.Form.NFD)
        .replace(Regex("\\p{M}+"), "")
        .lowercase()

/** Nulo quando o nome serve. `id` é a etiqueta que está sendo renomeada. */
fun tagProblem(
    tags: List<LocalRow>,
    id: String?,
    name: String,
): String? {
    if (name.isBlank()) return "Dê um nome à etiqueta."
    val key = tagKey(name)
    val taken = tags.any { it.id != id && tagKey(it.text("name").orEmpty()) == key }
    return if (taken) "Já existe uma etiqueta com esse nome." else null
}

/** O nome vai em minúsculas, como a casa guarda. */
fun tagFields(
    name: String,
    color: String,
): Map<String, JsonElement> = mapOf("name" to JsonPrimitive(name.trim().lowercase()), "color" to JsonPrimitive(color))

private fun text(value: String?): JsonElement = value?.let(::JsonPrimitive) ?: JsonNull

private fun list(ids: List<String>): JsonElement = JsonArray(ids.map(::JsonPrimitive))

/** O par de início e fim do tipo do rascunho, com `all_day`. */
private fun times(
    draft: EventDraft,
    zone: ZoneId,
): Map<String, JsonElement> =
    if (draft.allDay) {
        mapOf(
            "all_day" to JsonPrimitive(true),
            "start_date" to JsonPrimitive(draft.startDate.toString()),
            "end_date" to JsonPrimitive(draft.endDate.toString()),
        )
    } else {
        mapOf(
            "all_day" to JsonPrimitive(false),
            "starts_at" to JsonPrimitive(wire(instantOf(draft.startDate, draft.startTime, zone))),
            "ends_at" to JsonPrimitive(wire(instantOf(draft.endDate, draft.endTime, zone))),
        )
    }

fun createFields(draft: EventDraft): Map<String, JsonElement> {
    val fields = mutableMapOf<String, JsonElement>("title" to JsonPrimitive(draft.title.trim()))
    fields += times(draft, HOME_ZONE)
    draft.location
        .trim()
        .takeIf { it.isNotEmpty() }
        ?.let { fields["location"] = JsonPrimitive(it) }
    draft.notes
        .trim()
        .takeIf { it.isNotEmpty() }
        ?.let { fields["notes"] = JsonPrimitive(it) }
    if (draft.participantIds.isNotEmpty()) fields["participant_ids"] = list(draft.participantIds)
    if (draft.groupIds.isNotEmpty()) fields["group_ids"] = list(draft.groupIds)
    if (draft.tagIds.isNotEmpty()) fields["tag_ids"] = list(draft.tagIds)
    draft.repeat?.let { fields["recurrence"] = it.toJson() }
    return fields
}

private fun sameIds(
    a: List<String>,
    b: List<String>,
) = a.sorted() == b.sorted()

private fun timeChanged(
    a: EventDraft,
    b: EventDraft,
): Boolean =
    a.allDay != b.allDay ||
        a.startDate != b.startDate ||
        a.endDate != b.endDate ||
        (!b.allDay && (a.startTime != b.startTime || a.endTime != b.endTime))

/** Só o que a pessoa mudou, para não passar por cima do que outro mudou em outro campo. */
fun changedFields(
    before: EventDraft,
    after: EventDraft,
    zone: ZoneId,
): Map<String, JsonElement> {
    val fields = mutableMapOf<String, JsonElement>()
    if (after.title.trim() != before.title) fields["title"] = JsonPrimitive(after.title.trim())
    if (after.location.trim() != before.location) fields["location"] = text(after.location.trim().ifEmpty { null })
    if (after.notes.trim() != before.notes) fields["notes"] = text(after.notes.trim().ifEmpty { null })
    if (!sameIds(after.participantIds, before.participantIds)) fields["participant_ids"] = list(after.participantIds)
    if (!sameIds(after.groupIds, before.groupIds)) fields["group_ids"] = list(after.groupIds)
    if (!sameIds(after.tagIds, before.tagIds)) fields["tag_ids"] = list(after.tagIds)
    if (after.repeat != before.repeat) fields["recurrence"] = after.repeat?.toJson() ?: JsonNull
    if (timeChanged(before, after)) {
        fields += times(after, zone)
        // Trocando o tipo, o outro par sai já daqui.
        if (before.allDay != after.allDay) {
            val gone = if (after.allDay) listOf("starts_at", "ends_at") else listOf("start_date", "end_date")
            gone.forEach { fields[it] = JsonNull }
        }
    }
    return fields
}

enum class Scope(
    val label: String,
) {
    This("Só este"),
    Following("Este e os próximos"),
    All("Todos"),
}

const val SHORT_MONTH = "No fim de um mês curto não dá para escolher “Este e os próximos”."

/** A série não se divide nesta data (a nova perderia o dia 31 ou o 29/02). */
fun splitBlocked(
    event: Event,
    date: LocalDate,
): Boolean = event.recurrence?.let { splitRule(it, event.baseDate, date) } == Split.Blocked

/** As opções que servem para a mudança. Sem `after`, é apagar. */
fun scopes(
    event: Event,
    date: LocalDate,
    before: EventDraft? = null,
    after: EventDraft? = null,
): List<Scope> {
    val wholeSeries =
        before != null &&
            after != null &&
            (
                before.allDay != after.allDay ||
                    before.repeat != after.repeat ||
                    !sameIds(before.participantIds, after.participantIds) ||
                    !sameIds(before.groupIds, after.groupIds) ||
                    !sameIds(before.tagIds, after.tagIds)
            )
    // Na primeira ocorrência, "este e os próximos" é o mesmo que "todos".
    val divides = event.recurrence?.let { splitRule(it, event.baseDate, date) } is Split.Two
    return listOfNotNull(
        Scope.This.takeUnless { wholeSeries },
        Scope.Following.takeIf { divides },
        Scope.All,
    )
}

/** "Nada de escola nesta semana." Sem artigo, que dependeria do nome. */
fun filterEmptyText(
    names: List<String>,
    period: String,
): String = "Nada de ${names.joinToString(" e ")} $period."

/** Grava tudo de uma vez: "Este e os próximos" não pode ficar pela metade. */
fun perform(
    store: SyncStore,
    engine: SyncEngine,
    operations: List<Operation>,
) = store.transaction {
    var created = NEW_EVENT
    operations.forEach { operation ->
        val given = operation.fields
        if (given == null) {
            engine.delete(operation.entity, requireNotNull(operation.id))
            return@forEach
        }
        val fields =
            given.mapValues { (field, value) ->
                val linked = field == "event_id" || field == "linked_id"
                if (linked && value == JsonPrimitive(NEW_EVENT)) JsonPrimitive(created) else value
            }
        val id = engine.write(operation.id, fields, operation.entity)
        if ((operation.entity == EVENT || operation.entity == TASK) && operation.id == null) created = id
    }
}

/** O id do evento (ou da tarefa) que uma operação anterior criou. */
const val NEW_EVENT = "new"

/** Uma gravação. `id` nulo cria; `fields` nulo apaga. */
data class Operation(
    val entity: String,
    val id: String?,
    val fields: Map<String, JsonElement>?,
)

private fun createException(fields: Map<String, JsonElement>) = Operation(EVENT_EXCEPTION, null, fields)

/** Mudando o dia de uma ocorrência, o dia da semana marcado para ela muda junto. */
private fun movedDays(
    rule: Recurrence,
    from: LocalDate,
    to: LocalDate,
): Recurrence =
    if (rule.freq == Freq.Weekly && from.dayOfWeek in rule.byweekday) {
        rule.copy(byweekday = rule.byweekday - from.dayOfWeek + to.dayOfWeek)
    } else {
        rule
    }

/**
 * A série, com a base mudada o tanto que a pessoa mudou a ocorrência `date`. `base` é onde a série
 * começa: o início dela em "Todos", a própria ocorrência em "Este e os próximos".
 */
private fun seriesFields(
    event: Event,
    before: EventDraft,
    after: EventDraft,
    base: LocalDate,
    date: LocalDate,
): Map<String, JsonElement> {
    val fields = changedFields(before, after, event.zone).toMutableMap()
    if (!timeChanged(before, after)) return fields
    val delta = ChronoUnit.DAYS.between(before.startDate, after.startDate)
    var start = base.plusDays(delta)
    val rule = event.recurrence
    val marked = rule != null && rule.freq == Freq.Weekly && rule.byweekday.isNotEmpty()
    if (rule != null && marked && delta != 0L && before.repeat == after.repeat) {
        val moved = movedDays(rule, date, date.plusDays(delta))
        fields["recurrence"] = moved.toJson()
        val from = if (start < base) start else base
        start = occurrences(moved, from).firstOrNull() ?: start
    }
    val end = start.plusDays(ChronoUnit.DAYS.between(after.startDate, after.endDate))
    return fields + times(after.copy(startDate = start, endDate = end), event.zone)
}

/** A regra da série nova em "Este e os próximos", ou nulo se ela deixou de repetir. */
private fun nextRule(
    split: Split.Two,
    before: EventDraft,
    after: EventDraft,
    date: LocalDate,
): Recurrence? {
    val chosen = after.repeat ?: return null
    if (chosen == before.repeat) {
        val delta = ChronoUnit.DAYS.between(before.startDate, after.startDate)
        return movedDays(split.after, date, date.plusDays(delta))
    }
    // Quem não mexeu no número de vezes fica só com as que faltam.
    val untouched = chosen.count != null && chosen.count == before.repeat?.count
    return if (untouched) chosen.copy(count = split.after.count) else chosen
}

private fun EventException.fields(): Map<String, JsonElement> {
    val fields = mutableMapOf<String, JsonElement>("occurrence_date" to JsonPrimitive(date.toString()))
    fields["cancelled"] = JsonPrimitive(cancelled)
    title?.let { fields["title"] = JsonPrimitive(it) }
    startsAt?.let { fields["starts_at"] = JsonPrimitive(wire(it)) }
    endsAt?.let { fields["ends_at"] = JsonPrimitive(wire(it)) }
    startDate?.let { fields["start_date"] = JsonPrimitive(it.toString()) }
    endDate?.let { fields["end_date"] = JsonPrimitive(it.toString()) }
    location?.let { fields["location"] = JsonPrimitive(it) }
    notes?.let { fields["notes"] = JsonPrimitive(it) }
    return fields
}

/** O que gravar ao salvar uma edição. `date` é a data original da ocorrência aberta. */
fun savePlan(
    event: Event,
    exceptions: List<EventException>,
    date: LocalDate,
    before: EventDraft,
    after: EventDraft,
    scope: Scope,
): List<Operation> {
    val mine = exceptions.filter { it.eventId == event.id }
    val changes = changedFields(before, after, event.zone)
    if (changes.isEmpty()) return emptyList()
    val rule = event.recurrence ?: return listOf(Operation(EVENT, event.id, changes))
    val current = mine.find { it.date == date }

    if (scope == Scope.This) {
        // Entra na exceção só o que a pessoa mudou; o que voltou a ser como na série é limpo.
        val series = draftOf(event, seriesInstance(event, date))
        val fields = mutableMapOf<String, JsonElement>("cancelled" to JsonPrimitive(false))

        fun keep(
            field: String,
            next: String,
            usual: String,
        ) {
            if (field in changes) fields[field] = text(next.trim().takeIf { it != usual }?.ifEmpty { null })
        }
        keep("title", after.title, series.title)
        keep("location", after.location, series.location)
        keep("notes", after.notes, series.notes)
        if (timeChanged(before, after)) {
            val moved = if (timeChanged(series, after)) times(after, event.zone) else emptyMap()
            val pair = if (after.allDay) listOf("start_date", "end_date") else listOf("starts_at", "ends_at")
            pair.forEach { fields[it] = moved[it] ?: JsonNull }
        }
        if (current != null) return listOf(Operation(EVENT_EXCEPTION, current.id, fields))
        val created =
            mapOf(
                "event_id" to JsonPrimitive(event.id),
                "occurrence_date" to JsonPrimitive(date.toString()),
            ) + fields.filterValues { it != JsonNull }
        return listOf(createException(created))
    }

    val split = splitRule(rule, event.baseDate, date)
    if (scope == Scope.All || split !is Split.Two) {
        return listOf(Operation(EVENT, event.id, seriesFields(event, before, after, event.baseDate, date)))
    }

    val shifted = seriesFields(event, before, after, date, date)
    val next = nextRule(split, before, after, date)
    val created =
        if (next == null) {
            // Deixou de repetir: vira um evento só, como está na tela.
            createFields(after)
        } else {
            val here = draftOf(event, seriesInstance(event, date))
            val series =
                createFields(
                    here.copy(
                        title = event.title,
                        location = event.location.orEmpty(),
                        notes = event.notes.orEmpty(),
                        repeat = next,
                    ),
                ) + times(here, event.zone) + mapOf("timezone" to JsonPrimitive(event.zone.id))
            // Os pares de início e fim do outro tipo não vão, e o que ficou vazio também não.
            val allDay = (shifted["all_day"] ?: series["all_day"]) == JsonPrimitive(true)
            val gone = if (allDay) listOf("starts_at", "ends_at") else listOf("start_date", "end_date")
            (series + shifted + ("recurrence" to next.toJson()))
                .filter { (field, value) -> value != JsonNull && field !in gone }
        }

    val later = mine.filter { it.date >= date }
    // Mudando a data, as datas das exceções deixam de bater; sem repetir, não há exceção.
    val kept = if (next != null && before.startDate == after.startDate) later else emptyList()
    val moved =
        kept.mapNotNull { exception ->
            var fields = exception.fields()
            // Na própria data, o que a pessoa acabou de mudar vale mais que a exceção antiga.
            if (exception.date == date) fields = fields - shifted.keys
            val empty = fields.all { (field, value) -> field == "occurrence_date" || value == JsonPrimitive(false) }
            if (empty) null else createException(fields + ("event_id" to JsonPrimitive(NEW_EVENT)))
        }
    return listOf(Operation(EVENT, null, created)) +
        moved +
        later.map { Operation(EVENT_EXCEPTION, it.id, null) } +
        Operation(EVENT, event.id, mapOf("recurrence" to split.before.toJson()))
}

fun deletePlan(
    event: Event,
    exceptions: List<EventException>,
    date: LocalDate,
    scope: Scope,
): List<Operation> {
    val all = listOf(Operation(EVENT, event.id, null))
    val rule = event.recurrence
    if (rule == null || scope == Scope.All) return all
    val mine = exceptions.filter { it.eventId == event.id }
    if (scope == Scope.This) {
        val cancelled = "cancelled" to JsonPrimitive(true)
        val current = mine.find { it.date == date }
        return listOf(
            if (current != null) {
                Operation(EVENT_EXCEPTION, current.id, mapOf(cancelled))
            } else {
                createException(
                    mapOf(
                        "event_id" to JsonPrimitive(event.id),
                        "occurrence_date" to JsonPrimitive(date.toString()),
                        cancelled,
                    ),
                )
            },
        )
    }
    val split = splitRule(rule, event.baseDate, date) as? Split.Two ?: return all
    return mine.filter { it.date >= date }.map { Operation(EVENT_EXCEPTION, it.id, null) } +
        Operation(EVENT, event.id, mapOf("recurrence" to split.before.toJson()))
}
