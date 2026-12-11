package lar.app.tasks

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import lar.app.lists.isChild
import lar.app.people.idList
import lar.app.people.ids
import lar.app.people.livesHere
import lar.app.people.shownName
import lar.app.sync.LocalRow
import java.text.Collator
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.temporal.TemporalAdjusters
import java.util.Locale

// Regras de docs/modulos/tarefas.md. A tela só desenha o que sai daqui.

/** "Hoje" é o dia na casa, e não o do fuso do celular. */
val HOME_ZONE: ZoneId = ZoneId.of("America/Sao_Paulo")

private val PORTUGUESE = Locale.forLanguageTag("pt-BR")

/** Por quantos dias a feita fica em "Feitas" antes de só aparecer no filtro. */
private const val DONE_DAYS = 7L

enum class Grouping { Person, Tag, Date }

fun homeNow(now: Instant): LocalDateTime = LocalDateTime.ofInstant(now, HOME_ZONE)

fun LocalRow.done(): Boolean = text("done_at") != null

fun LocalRow.recurrence(): Recurrence? = parseRecurrence(values["recurrence"])

fun LocalRow.occurrenceDate(): LocalDate? =
    text("occurrence_date")?.let { runCatching { LocalDate.parse(it) }.getOrNull() }

fun LocalRow.skipped(): Boolean = text("skipped") == "true"

private val DONE_FIELDS = setOf("done_at", "done_by")

/**
 * As tarefas como a tela as mostra. A que repete vem aberta, com o prazo na ocorrência aberta;
 * sem nenhuma, não vem.
 */
fun currentTasks(
    tasks: List<LocalRow>,
    completions: List<LocalRow>,
): List<LocalRow> {
    val marked = completions.groupBy { it.text("task_id") }
    return tasks.mapNotNull { task ->
        val rule = task.recurrence()
        val base = task.dueDate()
        if (rule == null || base == null) return@mapNotNull task
        val dates = marked[task.id].orEmpty().mapNotNull { it.occurrenceDate() }.toSet()
        val open = openOccurrence(rule, base, dates) ?: return@mapNotNull null
        task.copy(values = task.values - DONE_FIELDS + ("due_date" to JsonPrimitive(open.toString())))
    }
}

/** Uma linha de "Feitas": a tarefa feita, ou uma conclusão da que repete. */
data class DoneEntry(
    val task: LocalRow,
    val completion: LocalRow? = null,
) {
    /** De onde saem quem marcou e quando. */
    val mark: LocalRow get() = completion ?: task
}

fun doneEntries(
    tasks: List<LocalRow>,
    completions: List<LocalRow>,
    now: Instant,
    all: Boolean,
): List<DoneEntry> {
    val byId = tasks.associateBy { it.id }
    val once = doneTasks(tasks.filter { it.recurrence() == null }, now, all).map { DoneEntry(it) }
    val repeated =
        doneTasks(completions, now, all).mapNotNull { mark ->
            byId[mark.text("task_id")]?.let { DoneEntry(it, mark) }
        }
    return (once + repeated).sortedByDescending { it.mark.text("done_at") }
}

fun completionFields(
    taskId: String,
    date: LocalDate,
    skipped: Boolean,
    userId: String?,
    now: Instant,
): Map<String, JsonElement> =
    mapOf(
        "task_id" to JsonPrimitive(taskId),
        "occurrence_date" to JsonPrimitive(date.toString()),
        "skipped" to JsonPrimitive(skipped),
    ) + doneFields(true, userId, now)

fun LocalRow.dueDate(): LocalDate? = text("due_date")?.let { runCatching { LocalDate.parse(it) }.getOrNull() }

fun LocalRow.dueTime(): LocalTime? = text("due_time")?.let { runCatching { LocalTime.parse(it) }.getOrNull() }

/** O dia, na casa, em que foi marcada. */
fun LocalRow.doneDate(): LocalDate? =
    text("done_at")?.let { at -> runCatching { homeNow(Instant.parse(at)).toLocalDate() }.getOrNull() }

/** Não feita, com a data antes de hoje, ou hoje com a hora já passada. */
fun overdue(
    task: LocalRow,
    now: Instant,
): Boolean {
    val date = task.dueDate()
    if (date == null || task.done()) return false
    val here = homeNow(now)
    val today = here.toLocalDate()
    if (date != today) return date < today
    val time = task.dueTime() ?: return false
    return time < here.toLocalTime()
}

/** Pelo prazo (sem data por último), depois pelo título. A mesma ordem do servidor. */
fun orderTasks(tasks: List<LocalRow>): List<LocalRow> =
    tasks.sortedWith(
        compareBy<LocalRow, LocalDate?>(nullsLast()) { it.dueDate() }
            .thenBy(nullsLast()) { it.dueTime() }
            // Com a ordem do português, "Água" não vai para o fim.
            .thenBy(Collator.getInstance(PORTUGUESE)) { it.text("title").orEmpty().lowercase() }
            .thenBy { it.id },
    )

/** As marcadas há pouco primeiro. Sem `all`, só as dos últimos 7 dias. */
fun doneTasks(
    tasks: List<LocalRow>,
    now: Instant,
    all: Boolean,
): List<LocalRow> {
    val first = homeNow(now).toLocalDate().minusDays(DONE_DAYS - 1)
    return tasks
        .filter { task -> task.done() && (all || task.doneDate()?.let { it >= first } != false) }
        .sortedByDescending { it.text("done_at") }
}

/** Nada atrasado nem para hoje, e algo foi feito hoje. `tasks` vem de `currentTasks`. */
fun allDoneToday(
    tasks: List<LocalRow>,
    now: Instant,
    completions: List<LocalRow> = emptyList(),
): Boolean {
    val today = homeNow(now).toLocalDate()
    val waiting = tasks.any { task -> !task.done() && task.dueDate()?.let { it <= today } == true }
    val done = tasks + completions.filterNot { it.skipped() }
    return !waiting && done.any { it.doneDate() == today }
}

fun withTag(
    tasks: List<LocalRow>,
    tagId: String?,
): List<LocalRow> = if (tagId == null) tasks else tasks.filter { tagId in it.ids("tag_ids") }

/** Um bloco da tela. `person` e `group` só no agrupamento por pessoa. */
data class TaskSection(
    val key: String,
    val title: String,
    val tasks: List<LocalRow>,
    val person: LocalRow? = null,
    val group: LocalRow? = null,
)

/**
 * Os blocos das tarefas abertas. Pessoa ou grupo que o celular não tem conta como "Sem dono", e
 * etiqueta desconhecida é ignorada. Com `everyone`, quem mora aqui aparece mesmo sem tarefa.
 */
fun sections(
    grouping: Grouping,
    open: List<LocalRow>,
    people: List<LocalRow>,
    groups: List<LocalRow>,
    tags: List<LocalRow>,
    now: Instant,
    everyone: Boolean,
): List<TaskSection> =
    when (grouping) {
        Grouping.Person -> byPerson(orderTasks(open), people, groups, everyone)
        Grouping.Tag -> byTag(orderTasks(open), tags)
        Grouping.Date -> byDate(orderTasks(open), now)
    }

private fun byPerson(
    open: List<LocalRow>,
    people: List<LocalRow>,
    groups: List<LocalRow>,
    everyone: Boolean,
): List<TaskSection> {
    // Quem mora aqui primeiro, depois quem é de fora.
    val ordered = people.sortedWith(compareBy({ !livesHere(it) }, { shownName(it).lowercase() }, { it.id }))
    val ofPeople =
        ordered.mapNotNull { person ->
            val mine = open.filter { it.text("assignee_person_id") == person.id }
            if (mine.isEmpty() && !(everyone && livesHere(person))) {
                null
            } else {
                TaskSection(person.id, shownName(person), mine, person = person)
            }
        }
    val ofGroups =
        groups.mapNotNull { group ->
            val theirs = open.filter { it.text("assignee_group_id") == group.id }
            if (theirs.isEmpty()) {
                null
            } else {
                TaskSection(group.id, group.text("name").orEmpty(), theirs, group = group)
            }
        }
    val taken = (ofPeople + ofGroups).flatMap { it.tasks }.map { it.id }.toSet()
    val nobody = open.filter { it.id !in taken }
    return ofPeople + ofGroups + listOfNotNull(nobody.section("none", "Sem dono"))
}

private fun byTag(
    open: List<LocalRow>,
    tags: List<LocalRow>,
): List<TaskSection> {
    // Com duas etiquetas, a tarefa aparece nas duas.
    val tagged =
        tags.mapNotNull { tag ->
            open.filter { tag.id in it.ids("tag_ids") }.section(tag.id, tag.text("name").orEmpty())
        }
    val known = tags.map { it.id }.toSet()
    val bare = open.filter { task -> task.ids("tag_ids").none { it in known } }
    return tagged + listOfNotNull(bare.section("none", "Sem etiqueta"))
}

private fun byDate(
    open: List<LocalRow>,
    now: Instant,
): List<TaskSection> {
    val today = homeNow(now).toLocalDate()
    // A semana vai até domingo.
    val sunday = today.with(TemporalAdjusters.nextOrSame(DayOfWeek.SUNDAY))
    val names = listOf("Atrasadas", "Hoje", "Amanhã", "Esta semana", "Depois", "Sem data")
    val buckets =
        open.groupBy { task ->
            val date = task.dueDate()
            when {
                date == null -> 5
                overdue(task, now) -> 0
                date == today -> 1
                date == today.plusDays(1) -> 2
                date <= sunday -> 3
                else -> 4
            }
        }
    return names.indices.mapNotNull { index -> buckets[index]?.section("date-$index", names[index]) }
}

private fun List<LocalRow>.section(
    key: String,
    title: String,
): TaskSection? = if (isEmpty()) null else TaskSection(key, title, this)

/** Desmarcar, só no mesmo dia; a criança, só o que ela mesma marcou. */
fun canUnmark(
    task: LocalRow,
    role: String?,
    userId: String?,
    now: Instant,
): Boolean {
    val today = task.doneDate() == homeNow(now).toLocalDate()
    return today && (!isChild(role) || (userId != null && task.text("done_by") == userId))
}

/** Marcar leva a hora e quem; desmarcar apaga os dois. */
fun doneFields(
    done: Boolean,
    userId: String?,
    now: Instant,
): Map<String, JsonElement> {
    if (!done) return mapOf("done_at" to JsonNull, "done_by" to JsonNull)
    val fields = mutableMapOf<String, JsonElement>("done_at" to JsonPrimitive(now.toString()))
    if (userId != null) fields["done_by"] = JsonPrimitive(userId)
    return fields
}

/** O que a pessoa preencheu em "Nova tarefa" ou ao editar. */
data class TaskDraft(
    val title: String = "",
    val notes: String = "",
    /** Um dos dois, ou nenhum. */
    val personId: String? = null,
    val groupId: String? = null,
    val date: LocalDate? = null,
    val time: LocalTime? = null,
    val tagIds: List<String> = emptyList(),
    /** Só vale com data. */
    val repeat: Recurrence? = null,
    /** O aviso de saúde de onde a tarefa nasce; só vai na criação. */
    val source: TaskSource? = null,
)

data class TaskSource(
    val kind: String,
    val id: String,
)

fun draftOf(task: LocalRow): TaskDraft =
    TaskDraft(
        title = task.text("title").orEmpty(),
        notes = task.text("notes").orEmpty(),
        personId = task.text("assignee_person_id"),
        groupId = task.text("assignee_group_id"),
        date = task.dueDate(),
        time = task.dueTime(),
        tagIds = task.ids("tag_ids"),
        repeat = task.recurrence(),
    )

/** Para guardar o rascunho quando a tela é recriada: tudo em texto, e vazio é sem valor. */
fun TaskDraft.pack(): ArrayList<String> =
    arrayListOf(
        title,
        notes,
        personId.orEmpty(),
        groupId.orEmpty(),
        date?.toString().orEmpty(),
        time?.toString().orEmpty(),
        tagIds.joinToString(","),
        repeat?.toJson()?.toString().orEmpty(),
        source?.kind.orEmpty(),
        source?.id.orEmpty(),
    )

fun unpackDraft(packed: List<String>): TaskDraft {
    val (title, notes, person, group, date) = packed
    return TaskDraft(
        title = title,
        notes = notes,
        personId = person.ifEmpty { null },
        groupId = group.ifEmpty { null },
        date = date.ifEmpty { null }?.let(LocalDate::parse),
        time = packed[5].ifEmpty { null }?.let(LocalTime::parse),
        tagIds = packed[6].split(",").filter { it.isNotEmpty() },
        repeat = packed[7].ifEmpty { null }?.let { parseRecurrence(Json.parseToJsonElement(it)) },
        source = packed[8].ifEmpty { null }?.let { TaskSource(it, packed[9]) },
    )
}

/**
 * Só o que a pessoa mudou em relação a `before`, para não passar por cima do que outro mudou em
 * outro campo. Quem faz vai sempre em par, e a hora só com a data.
 */
fun draftFields(
    before: TaskDraft?,
    after: TaskDraft,
    today: LocalDate = homeNow(Instant.now()).toLocalDate(),
): Map<String, JsonElement> {
    val old = before ?: TaskDraft()
    val fields = mutableMapOf<String, JsonElement>()

    fun text(value: String?): JsonElement = if (value.isNullOrEmpty()) JsonNull else JsonPrimitive(value)

    if (after.title.trim() != old.title) fields["title"] = JsonPrimitive(after.title.trim())
    if (after.notes.trim() != old.notes) fields["notes"] = text(after.notes.trim())
    if (after.personId != old.personId || after.groupId != old.groupId) {
        fields["assignee_person_id"] = text(after.personId)
        fields["assignee_group_id"] = text(after.groupId)
    }
    val time = after.time.takeIf { after.date != null }
    val repeat = after.repeat.takeIf { after.date != null }
    var date = after.date
    var sendDate = date != old.date
    // Mudar, pôr ou tirar a repetição sem mexer no prazo: vai o prazo que a tela mostra, e com
    // repetição ele salta para hoje ou depois. O mostrado pode não ser o guardado.
    if (before != null && repeat != old.repeat && date != null && date == old.date) {
        if (repeat != null) date = jumpDate(repeat, date, today) ?: date
        sendDate = true
    }
    if (sendDate) fields["due_date"] = text(date?.toString())
    if (repeat != old.repeat) fields["recurrence"] = repeat?.toJson() ?: JsonNull
    if (time != old.time) fields["due_time"] = text(time?.toString())
    if (after.tagIds.toSet() != old.tagIds.toSet()) {
        fields["tag_ids"] = idList(after.tagIds)
    }
    if (before == null) {
        after.source?.let {
            fields["source_kind"] = JsonPrimitive(it.kind)
            fields["source_id"] = JsonPrimitive(it.id)
        }
    }
    // Numa tarefa nova, o que está vazio não vai.
    return if (before == null) fields.filterValues { it != JsonNull } else fields
}
