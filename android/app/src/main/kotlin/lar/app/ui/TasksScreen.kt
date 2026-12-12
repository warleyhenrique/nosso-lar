package lar.app.ui

import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TimeInput
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonElement
import lar.app.HomeState
import lar.app.LarViewModel
import lar.app.R
import lar.app.agenda.NEW_EVENT
import lar.app.agenda.Operation
import lar.app.files.PHOTO
import lar.app.lists.isChild
import lar.app.people.ids
import lar.app.people.livesHere
import lar.app.people.shownName
import lar.app.reminders.FROM_TASK
import lar.app.reminders.TASK_LEAD_OPTIONS
import lar.app.reminders.ownReminder
import lar.app.reminders.taskLead
import lar.app.reminders.taskRecipients
import lar.app.reminders.warnOperation
import lar.app.sync.LocalRow
import lar.app.sync.TASK
import lar.app.tasks.DoneEntry
import lar.app.tasks.Grouping
import lar.app.tasks.TaskDraft
import lar.app.tasks.TaskSection
import lar.app.tasks.allDoneToday
import lar.app.tasks.canUnmark
import lar.app.tasks.currentTasks
import lar.app.tasks.done
import lar.app.tasks.doneDate
import lar.app.tasks.doneEntries
import lar.app.tasks.draftFields
import lar.app.tasks.draftOf
import lar.app.tasks.dueDate
import lar.app.tasks.dueTime
import lar.app.tasks.homeNow
import lar.app.tasks.occurrenceDate
import lar.app.tasks.overdue
import lar.app.tasks.pack
import lar.app.tasks.recurrence
import lar.app.tasks.sections
import lar.app.tasks.skipped
import lar.app.tasks.unpackDraft
import lar.app.tasks.withTag
import lar.app.ui.kit.Badge
import lar.app.ui.kit.ConfirmDialog
import lar.app.ui.kit.EmptyState
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonSize
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.kit.LarCard
import lar.app.ui.kit.LarCheckbox
import lar.app.ui.kit.LarDialog
import lar.app.ui.kit.LarFilterChip
import lar.app.ui.kit.LarIconButton
import lar.app.ui.kit.LarIconTone
import lar.app.ui.kit.LarTextField
import lar.app.ui.kit.ListRow
import lar.app.ui.kit.Notice
import lar.app.ui.kit.NoticeTone
import lar.app.ui.kit.heading
import lar.app.ui.kit.rememberDiscard
import lar.app.ui.theme.LarIcon
import lar.app.ui.theme.LarTheme
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneOffset

private const val MINUTE = 60_000L
private val GROUPINGS =
    listOf(Grouping.Person to "Por pessoa", Grouping.Tag to "Por etiqueta", Grouping.Date to "Por data")

/** O que a tela de Tarefas pede a quem a usa. Assim ela se desenha num teste, sem o `LarViewModel`. */
internal class TaskActions(
    val refresh: () -> Unit,
    val dismissNotice: () -> Unit,
    val save: (String?, Map<String, JsonElement>, String) -> Unit,
    val delete: (String, String) -> Unit,
    val mark: (LocalRow, Boolean) -> Unit,
    val skip: (LocalRow) -> Unit,
    /** Desfaz uma conclusão, feita ou pulada. */
    val unmark: (LocalRow) -> Unit,
    /** Grava a tarefa e o aviso dela de uma vez. */
    val saveAll: (List<Operation>) -> Unit = {},
)

@Composable
internal fun TasksScreen(
    state: HomeState,
    refreshing: Boolean,
    model: LarViewModel,
    /** A tarefa pedida de outra tela; `jumped` avisa que já abriu. */
    jumpTo: String? = null,
    jumped: () -> Unit = {},
    /** O Hoje pediu um formulário novo; `started` avisa que já abriu. */
    startNew: Boolean = false,
    started: () -> Unit = {},
    /** A tarefa nova já preenchida por um aviso de saúde do Hoje. */
    seed: TaskDraft? = null,
) {
    val actions =
        remember(model) {
            TaskActions(
                refresh = model::refresh,
                dismissNotice = model::dismissNotice,
                save = model::save,
                delete = model::delete,
                mark = model::markTask,
                skip = model::skipTask,
                unmark = model::unmark,
                saveAll = model::saveEvents,
            )
        }
    // O "hoje" e o "atrasada" andam sozinhos com a tela aberta.
    val now by produceState(Instant.now()) {
        while (true) {
            value = Instant.now()
            delay(MINUTE)
        }
    }
    TasksContent(state, refreshing, now, actions, jumpTo, jumped, startNew, started, seed)
}

@Composable
internal fun TasksContent(
    state: HomeState,
    refreshing: Boolean,
    now: Instant,
    actions: TaskActions,
    jumpTo: String? = null,
    jumped: () -> Unit = {},
    startNew: Boolean = false,
    started: () -> Unit = {},
    seed: TaskDraft? = null,
) {
    // O preenchimento do aviso, guardado enquanto o formulário novo estiver aberto.
    var filled by rememberSaveable { mutableStateOf<ArrayList<String>?>(null) }
    // Nulo: a lista. Vazio: tarefa nova.
    var editing by rememberSaveable { mutableStateOf<String?>(null) }
    var opened by rememberSaveable { mutableStateOf<String?>(null) }
    val child = isChild(state.role)
    // Fica aqui para não se perder quando o formulário toma o lugar da lista.
    val view =
        TaskView(
            grouping = rememberSaveable { mutableStateOf(Grouping.Person) },
            tag = rememberSaveable { mutableStateOf<String?>(null) },
            onlyDone = rememberSaveable { mutableStateOf(false) },
            showDone = rememberSaveable { mutableStateOf(false) },
            scroll = rememberScrollState(),
        )

    LaunchedEffect(jumpTo) {
        // Um formulário aberto continua como estava: a tarefa aparece quando ele fechar.
        if (jumpTo != null) {
            opened = jumpTo
            jumped()
        }
    }
    // Um formulário novo já aberto não pode ficar com o texto antigo e o aviso novo.
    var round by rememberSaveable { mutableIntStateOf(0) }
    LaunchedEffect(startNew) {
        if (startNew) {
            if (seed != null) round++
            opened = null
            filled = seed?.pack()
            editing = ""
            started()
        }
    }

    val id = editing
    if (id != null) {
        val stored = state.tasks.find { it.id == id }
        val task = currentTasks(listOfNotNull(stored), state.completions).firstOrNull() ?: stored
        // Apagada por outro enquanto era editada: volta à lista, em vez de virar "Nova tarefa".
        if (id.isNotEmpty() && task == null) {
            LaunchedEffect(id) { editing = null }
        } else {
            // Trocar de item com o formulário aberto começa outro, sem herdar os campos.
            key(id, round) {
                TaskForm(state, task, now, actions, filled?.takeIf { task == null }?.let(::unpackDraft)) {
                    editing = null
                    filled = null
                }
            }
        }
        return
    }

    // A que repete aparece com o prazo na ocorrência aberta.
    val current = currentTasks(state.tasks, state.completions)
    TaskList(state, current, view, refreshing, now, actions, open = { opened = it }) {
        filled = null
        editing = ""
    }

    // Sem ocorrência aberta ela sai da lista, mas ainda abre por "Feitas".
    val shown = current.find { it.id == opened } ?: state.tasks.find { it.id == opened }
    if (shown != null) {
        TaskDetail(
            state = state,
            task = shown,
            over = current.none { it.id == shown.id },
            now = now,
            actions = actions,
            edit =
                if (child) {
                    null
                } else {
                    {
                        opened = null
                        editing = shown.id
                    }
                },
            close = { opened = null },
        )
    }
}

/** Como a lista está sendo vista. */
private class TaskView(
    val grouping: MutableState<Grouping>,
    val tag: MutableState<String?>,
    val onlyDone: MutableState<Boolean>,
    val showDone: MutableState<Boolean>,
    val scroll: ScrollState,
)

@Composable
private fun TaskList(
    state: HomeState,
    current: List<LocalRow>,
    view: TaskView,
    refreshing: Boolean,
    now: Instant,
    actions: TaskActions,
    open: (String) -> Unit,
    create: () -> Unit,
) {
    var grouping by view.grouping
    var tag by view.tag
    var onlyDone by view.onlyDone
    var showDone by view.showDone
    var editingTags by rememberSaveable { mutableStateOf(false) }
    val child = isChild(state.role)
    val filtered = withTag(current, tag)
    val waiting = filtered.filterNot { it.done() }
    // As feitas saem das tarefas guardadas: a que repete aparece pelas conclusões.
    val stored = withTag(state.tasks, tag)

    Refreshable(refreshing, actions.refresh) {
        Column(
            Modifier.fillMaxSize().verticalScroll(view.scroll).padding(LarTheme.spacing.md),
            verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.md),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Tarefas", Modifier.heading(), style = MaterialTheme.typography.headlineLarge)
                    if (state.tasks.isNotEmpty()) {
                        Text(
                            openSummary(current.count { !it.done() }),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                if (!child) {
                    LarIconButton(R.drawable.ms_add, "Nova tarefa", create, tone = LarIconTone.Primary)
                }
            }
            Banners(state, actions.dismissNotice)
            if (state.tasks.isEmpty()) {
                if (!state.firstSync) Empty(child, create)
                return@Column
            }
            ChipRow {
                GROUPINGS.forEach { (value, label) ->
                    LarFilterChip(label, grouping == value && !onlyDone, {
                        grouping = value
                        onlyDone = false
                    })
                }
            }
            ChipRow {
                state.tags.forEach { row ->
                    LarFilterChip(
                        row.text("name").orEmpty(),
                        tag == row.id,
                        { tag = if (tag == row.id) null else row.id },
                        role = Role.Checkbox,
                    )
                }
                LarFilterChip("Feitas", onlyDone, { onlyDone = !onlyDone }, role = Role.Checkbox)
                if (!child) {
                    LarButton("Etiquetas", { editingTags = true }, variant = LarButtonVariant.Ghost)
                }
            }
            if (editingTags) {
                TagsDialog(state.tags, actions.save, actions.delete) { editingTags = false }
            }
            if (onlyDone) {
                val all = doneEntries(stored, state.completions, now, all = true)
                if (all.isEmpty()) Muted("Nenhuma tarefa feita.") else DoneRows(state, all, now, actions, open)
                return@Column
            }
            val marks = state.completions.filter { mark -> stored.any { it.id == mark.text("task_id") } }
            if (allDoneToday(filtered, now, marks)) {
                Text("Tudo feito por hoje.", style = MaterialTheme.typography.titleMedium)
            }
            val blocks =
                sections(
                    grouping,
                    waiting,
                    state.people,
                    state.groups,
                    state.tags,
                    now,
                    // A criança só tem as dela: os outros pareceriam sem nada.
                    everyone = !child && tag == null,
                )
            if (blocks.isEmpty()) {
                Muted(if (tag != null) "Nenhuma tarefa aberta com essa etiqueta." else "Nenhuma tarefa aberta.")
            }
            blocks.forEach { block ->
                key(block.key) { Block(state, block, now, actions, open) }
            }
            val recent = doneEntries(stored, state.completions, now, all = false)
            if (recent.isNotEmpty()) {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = 48.dp)
                        .clickable(role = Role.Button) { showDone = !showDone }
                        .semantics { stateDescription = if (showDone) "Aberto" else "Fechado" },
                    horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.xs),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(doneTitle(recent.size), style = MaterialTheme.typography.labelLarge)
                    LarIcon(R.drawable.ms_chevron_right, null, Modifier.rotate(if (showDone) 90f else 0f))
                }
                if (showDone) DoneRows(state, recent, now, actions, open)
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun Refreshable(
    refreshing: Boolean,
    refresh: () -> Unit,
    content: @Composable () -> Unit,
) {
    PullToRefreshBox(
        isRefreshing = refreshing,
        onRefresh = refresh,
        modifier = Modifier.safeDrawingPadding().fillMaxSize(),
    ) { content() }
}

@Composable
internal fun Banners(
    state: HomeState,
    dismiss: () -> Unit,
) {
    if (state.failed && state.pending > 0) Notice(waiting(state.pending), tone = NoticeTone.Offline)
    if (state.firstSync) {
        Text("Trazendo os dados da casa")
        LinearProgressIndicator(Modifier.fillMaxWidth())
    }
    state.notice?.let { notice ->
        Notice(notice) {
            LarButton("Entendi", dismiss, variant = LarButtonVariant.Ghost, size = LarButtonSize.Sm)
        }
    }
}

@Composable
private fun Empty(
    child: Boolean,
    create: () -> Unit,
) {
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
        EmptyState(
            R.drawable.ms_task_alt,
            "Nenhuma tarefa",
            if (child) "Nada para você por enquanto." else "Comece pelo que se repete: lixo, contas, mochila.",
        )
        if (!child) LarButton("Nova tarefa", create, icon = R.drawable.ms_add)
    }
}

@Composable
internal fun ChipRow(content: @Composable () -> Unit) {
    Row(
        Modifier.horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
        verticalAlignment = Alignment.CenterVertically,
    ) { content() }
}

@Composable
internal fun Muted(text: String) {
    Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
private fun Block(
    state: HomeState,
    block: TaskSection,
    now: Instant,
    actions: TaskActions,
    open: (String) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
        Text(block.title, style = MaterialTheme.typography.titleMedium)
        if (block.tasks.isEmpty()) {
            Muted(nothingWith(block.title))
        } else {
            Rows(state, block.tasks, now, actions, open)
        }
    }
}

@Composable
private fun Rows(
    state: HomeState,
    tasks: List<LocalRow>,
    now: Instant,
    actions: TaskActions,
    open: (String) -> Unit,
) {
    LarCard {
        tasks.forEachIndexed { index, task ->
            if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f))
            key(task.id) { TaskRow(state, task, now, actions, open) }
        }
    }
}

@Composable
private fun DoneRows(
    state: HomeState,
    entries: List<DoneEntry>,
    now: Instant,
    actions: TaskActions,
    open: (String) -> Unit,
) {
    LarCard {
        entries.forEachIndexed { index, entry ->
            if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f))
            key(entry.mark.id) {
                if (entry.completion == null) {
                    TaskRow(state, entry.task, now, actions, open)
                } else {
                    CompletionRow(state, entry.task, entry.completion, now, actions, open)
                }
            }
        }
    }
}

/** Uma ocorrência feita ou pulada. A caixa a desfaz, no mesmo dia. */
@Composable
private fun CompletionRow(
    state: HomeState,
    task: LocalRow,
    completion: LocalRow,
    now: Instant,
    actions: TaskActions,
    open: (String) -> Unit,
) {
    val title = task.text("title").orEmpty()
    val skipped = completion.skipped()
    val date = completion.occurrenceDate()?.let { dueText(it, null, homeNow(now).toLocalDate()) }
    val by = markedText(userName(state, completion.text("done_by")), skipped)
    ListRow(
        title = title,
        modifier = Modifier.clickable(role = Role.Button) { open(task.id) },
        support = listOfNotNull(date, by).joinToString(" · "),
        done = true,
        control = true,
        leading = {
            LarCheckbox(
                true,
                { actions.unmark(completion) },
                enabled = canUnmark(completion, state.role, state.userId, now),
                modifier = Modifier.semantics { contentDescription = "${if (skipped) "Pulada" else "Feita"}: $title" },
            )
        },
        extra = { completion.rejection?.let { Rejection(it) } },
    )
}

/** Quem faz: a pessoa ou o grupo que o celular conhece. */
private fun assignee(
    state: HomeState,
    task: LocalRow,
): Pair<LocalRow, String>? {
    val person = state.people.find { it.id == task.text("assignee_person_id") }
    if (person != null) return person to shownName(person)
    val group = state.groups.find { it.id == task.text("assignee_group_id") }
    return group?.let { it to it.text("name").orEmpty() }
}

private fun userName(
    state: HomeState,
    userId: String?,
): String? {
    val personId = state.users.find { it.id == userId }?.text("person_id")
    return state.people.find { it.id == personId }?.let(::shownName)
}

@Composable
private fun TaskRow(
    state: HomeState,
    task: LocalRow,
    now: Instant,
    actions: TaskActions,
    open: (String) -> Unit,
) {
    val done = task.done()
    val who = assignee(state, task)
    val late = overdue(task, now)
    val due = task.dueDate()?.let { dueText(it, task.dueTime(), homeNow(now).toLocalDate()) }
    val title = task.text("title").orEmpty()
    val support =
        if (done) {
            doneByText(userName(state, task.text("done_by")))
        } else {
            listOfNotNull(who?.second, due.takeUnless { late }).joinToString(" · ").ifEmpty { null }
        }
    ListRow(
        title = title,
        modifier = Modifier.clickable(role = Role.Button) { open(task.id) },
        support = support,
        done = done,
        control = true,
        leading = {
            LarCheckbox(
                done,
                { actions.mark(task, !done) },
                enabled = !done || canUnmark(task, state.role, state.userId, now),
                modifier = Modifier.semantics { contentDescription = "Feita: $title" },
            )
        },
        extra = {
            if (late && due != null) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.xs),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    val color = MaterialTheme.colorScheme.error
                    LarIcon(R.drawable.ms_warning, null, Modifier.size(16.dp), color)
                    Text("Atrasada: $due", style = MaterialTheme.typography.bodySmall, color = color)
                }
            }
            task.recurrence()?.takeUnless { done }?.let { RepeatLine(repeatText(it)) }
            task.rejection?.let { Rejection(it) }
        },
    ) {
        if (who != null) {
            val (row, name) = who
            Avatar(row.text("color"), name.take(1).uppercase(), row.text(PHOTO), 32.dp)
        }
    }
}

@Composable
private fun RepeatLine(text: String) {
    Row(
        horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.xs),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val color = MaterialTheme.colorScheme.onSurfaceVariant
        LarIcon(R.drawable.ms_repeat, null, Modifier.size(16.dp), color)
        Text(text, style = MaterialTheme.typography.bodySmall, color = color)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TaskDetail(
    state: HomeState,
    task: LocalRow,
    /** Com repetição e sem ocorrência aberta. */
    over: Boolean,
    now: Instant,
    actions: TaskActions,
    edit: (() -> Unit)?,
    close: () -> Unit,
) {
    var confirming by remember { mutableStateOf(false) }
    val title = task.text("title").orEmpty()
    if (confirming) {
        ConfirmDialog(
            title = "Apagar “$title”?",
            text = "A tarefa some de todos os celulares.",
            action = "Apagar",
            onConfirm = {
                actions.delete(TASK, task.id)
                close()
            },
            onDismiss = { confirming = false },
        )
        return
    }
    val today = homeNow(now).toLocalDate()
    LarDialog(
        title = title,
        onDismiss = close,
        confirm = { if (edit != null) LarButton("Editar", edit) },
        dismiss = { LarButton("Fechar", close, variant = LarButtonVariant.Ghost) },
        delete =
            if (edit == null) {
                null
            } else {
                { LarButton("Apagar", { confirming = true }, variant = LarButtonVariant.Danger) }
            },
    ) {
        Column(
            Modifier.verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
        ) {
            Text("Quem faz: ${assignee(state, task)?.second ?: "ninguém"}")
            val due = task.dueDate()?.let { dueText(it, task.dueTime(), today) }
            Text("Prazo: ${due ?: "sem data"}")
            val rule = task.recurrence()
            if (rule != null) {
                Text("Repetição: ${repeatDetail(rule, task.dueDate())}")
                LastMark(state, task, now, actions)
                if (!over && !isChild(state.role)) {
                    LarButton(
                        "Pular esta",
                        { actions.skip(task) },
                        // Em destaque quando a ocorrência está atrasada.
                        variant =
                            if (overdue(task, now)) LarButtonVariant.Primary else LarButtonVariant.Secondary,
                    )
                }
            }
            val tags = state.tags.filter { it.id in task.ids("tag_ids") }
            if (tags.isNotEmpty()) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
                    tags.forEach { Badge(it.text("name").orEmpty(), LarTheme.colors.pastel(it.text("color"))) }
                }
            }
            task.text("notes")?.let { Text(it) }
            // Só chega a quem vê a saúde da pessoa (docs/02-permissoes.md).
            if (task.text("source_id") != null) {
                Text(
                    "Criada a partir de um aviso de saúde",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (task.done() && rule == null) {
                Text(doneByText(userName(state, task.text("done_by"))))
                if (canUnmark(task, state.role, state.userId, now)) {
                    LarButton("Desmarcar", { actions.mark(task, false) }, variant = LarButtonVariant.Secondary)
                }
            }
            task.rejection?.let { Rejection(it) }
        }
    }
}

/** "Última: hoje, feito por Ana", com o desfazer no mesmo dia. */
@Composable
private fun LastMark(
    state: HomeState,
    task: LocalRow,
    now: Instant,
    actions: TaskActions,
) {
    val last =
        state.completions.filter { it.text("task_id") == task.id }.maxByOrNull { it.text("done_at").orEmpty() }
            ?: return
    val day = last.doneDate()?.let { dueText(it, null, homeNow(now).toLocalDate()) }
    val by = markedText(userName(state, last.text("done_by")), last.skipped())
    Text("Última: ${listOfNotNull(day, by).joinToString(", ")}")
    if (canUnmark(last, state.role, state.userId, now)) {
        LarButton("Desmarcar a última", { actions.unmark(last) }, variant = LarButtonVariant.Ghost)
    }
    last.rejection?.let { Rejection(it) }
}

@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
private fun TaskForm(
    state: HomeState,
    task: LocalRow?,
    now: Instant,
    actions: TaskActions,
    seed: TaskDraft? = null,
    close: () -> Unit,
) {
    // Como a tarefa estava ao abrir: só o que a pessoa mudar é gravado.
    // Guardado junto com os campos: refeito depois de um sync, o que a pessoa não mexeu contaria.
    // Lista vazia: tarefa nova, porque o que se guarda não pode ser nulo.
    val packed = rememberSaveable { task?.let { draftOf(it).pack() } ?: ArrayList() }
    val before = if (packed.isEmpty()) null else unpackDraft(packed)
    val start = before ?: seed ?: TaskDraft()
    var title by rememberSaveable { mutableStateOf(start.title) }
    var notes by rememberSaveable { mutableStateOf(start.notes) }
    var personId by rememberSaveable { mutableStateOf(start.personId) }
    var groupId by rememberSaveable { mutableStateOf(start.groupId) }
    var date by rememberSaveable { mutableStateOf(start.date?.toString()) }
    var time by rememberSaveable { mutableStateOf(start.time?.toString()) }
    var tags by rememberSaveable { mutableStateOf(start.tagIds.joinToString(",")) }
    var pickingDate by rememberSaveable { mutableStateOf(false) }
    var pickingTime by rememberSaveable { mutableStateOf(false) }
    val repeat = rememberRepeatState(start.repeat)
    val chosen = tags.split(",").filter { it.isNotEmpty() }
    val today = homeNow(now).toLocalDate()
    val day = date?.let(LocalDate::parse)
    val hour = time?.let(LocalTime::parse)
    val own = ownReminder(state.reminders, task?.id, state.userId)
    val warn = rememberWarnState(own)
    val lead = warn.lead?.let(::taskLead)?.takeIf { day != null }
    val rule = repeat.rule().takeIf { day != null }
    val problem = repeatProblem(rule, day, before, today)
    val usual =
        taskRecipients(state.userId.orEmpty(), personId, groupId, state.people, state.groups, state.users)
            .filter { it.isNotEmpty() }
    val discard =
        rememberDiscard(
            listOf(title, notes, personId, groupId, date, time, tags, repeat.snapshot(), warn.lead, warn.chosen),
            back = true,
            close = close,
        )

    fun assign(
        person: String?,
        group: String?,
    ) {
        personId = person
        groupId = group
    }

    fun saveTask() {
        val after = TaskDraft(title, notes, personId, groupId, day, hour, chosen, rule, seed?.source)
        val fields = draftFields(before, after, today)
        val saved = if (fields.isEmpty()) null else Operation(TASK, task?.id, fields)
        val warning = warnOperation(own, FROM_TASK, task?.id ?: NEW_EVENT, lead, warn.recipients(usual))
        val all = listOfNotNull(saved, warning)
        if (all.isNotEmpty()) actions.saveAll(all)
        close()
    }

    Column(
        Modifier.safeDrawingPadding().imePadding().fillMaxSize(),
    ) {
        Column(
            Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(LarTheme.spacing.md),
            verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.md),
        ) {
            Text(
                "Nova tarefa".takeIf { task == null } ?: "Editar tarefa",
                Modifier.heading(),
                style = MaterialTheme.typography.headlineLarge,
            )
            LarTextField(
                value = title,
                onValueChange = { title = it.take(120) },
                label = "O que fazer",
                modifier = Modifier.fillMaxWidth(),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            )
            Text("Quem faz", style = MaterialTheme.typography.labelLarge)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
                LarFilterChip("Ninguém", personId == null && groupId == null, { assign(null, null) })
                state.people.sortedBy { !livesHere(it) }.forEach { person ->
                    LarFilterChip(shownName(person), personId == person.id, { assign(person.id, null) })
                }
                state.groups.forEach { group ->
                    LarFilterChip(group.text("name").orEmpty(), groupId == group.id, { assign(null, group.id) })
                }
            }
            Text("Prazo", style = MaterialTheme.typography.labelLarge)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
                LarButton(
                    day?.let { dueText(it, null, today) } ?: "Escolher data",
                    { pickingDate = true },
                    variant = LarButtonVariant.Secondary,
                    icon = R.drawable.ms_calendar_month,
                )
                if (day != null) {
                    LarButton(
                        hour?.toString() ?: "Escolher hora",
                        { pickingTime = true },
                        variant = LarButtonVariant.Secondary,
                        icon = R.drawable.ms_schedule,
                    )
                    LarButton(
                        "Sem data",
                        {
                            date = null
                            time = null
                            repeat.clear()
                        },
                        variant = LarButtonVariant.Ghost,
                    )
                    if (hour != null) LarButton("Sem hora", { time = null }, variant = LarButtonVariant.Ghost)
                }
            }
            // Escolher uma repetição sem prazo põe o prazo de hoje.
            RepeatPicker(repeat, day ?: today) { if (date == null) date = today.toString() }
            if (problem != null) Notice(problem)
            // Sem prazo não há quando avisar.
            if (day != null && state.userId != null) {
                WarnPicker(state, warn, "Avisar", TASK_LEAD_OPTIONS, lead, usual)
            }
            TagSelector(state, chosen, actions.save, actions.delete) { tags = it.joinToString(",") }
            LarTextField(
                value = notes,
                onValueChange = { notes = it.take(4000) },
                label = "Notas",
                modifier = Modifier.fillMaxWidth(),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                singleLine = false,
                minLines = 3,
            )
        }
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        Row(
            Modifier.fillMaxWidth().padding(horizontal = LarTheme.spacing.md, vertical = LarTheme.spacing.sm),
            horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
        ) {
            LarButton(
                "Salvar",
                ::saveTask,
                modifier = Modifier.weight(1f),
                enabled = title.isNotBlank() && problem == null,
            )
            LarButton("Cancelar", discard.leave, Modifier.weight(1f), variant = LarButtonVariant.Ghost)
        }
    }

    if (pickingDate) {
        // O calendário do Material conta os dias em UTC.
        val picker =
            rememberDatePickerState(
                initialSelectedDateMillis = (day ?: today).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli(),
            )
        DatePickerDialog(
            onDismissRequest = { pickingDate = false },
            confirmButton = {
                LarButton("Escolher", {
                    picker.selectedDateMillis?.let {
                        date =
                            Instant
                                .ofEpochMilli(it)
                                .atZone(ZoneOffset.UTC)
                                .toLocalDate()
                                .toString()
                    }
                    pickingDate = false
                })
            },
            dismissButton = {
                LarButton("Cancelar", { pickingDate = false }, variant = LarButtonVariant.Ghost)
            },
        ) { DatePicker(picker) }
    }
    if (pickingTime) {
        val picker = rememberTimePickerState(hour?.hour ?: 9, hour?.minute ?: 0, is24Hour = true)
        LarDialog(
            title = "Hora",
            onDismiss = { pickingTime = false },
            confirm = {
                LarButton("Escolher", {
                    time = LocalTime.of(picker.hour, picker.minute).toString()
                    pickingTime = false
                })
            },
            dismiss = { LarButton("Cancelar", { pickingTime = false }, variant = LarButtonVariant.Ghost) },
        ) { TimeInput(picker) }
    }
}
