package lar.app.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import lar.app.HomeState
import lar.app.LarViewModel
import lar.app.R
import lar.app.agenda.clock
import lar.app.files.PHOTO
import lar.app.lists.isChild
import lar.app.people.shownName
import lar.app.reminders.Firing
import lar.app.reminders.MANUAL
import lar.app.sync.LocalRow
import lar.app.tasks.dueDate
import lar.app.tasks.dueTime
import lar.app.tasks.homeNow
import lar.app.tasks.overdue
import lar.app.today.Alert
import lar.app.today.CARD_LINES
import lar.app.today.Coming
import lar.app.today.Today
import lar.app.today.TodayData
import lar.app.today.adminText
import lar.app.today.greeting
import lar.app.today.longDate
import lar.app.today.nothingToday
import lar.app.today.shortDay
import lar.app.today.statusAge
import lar.app.today.todayOf
import lar.app.today.unpackAlerts
import lar.app.ui.kit.AddOption
import lar.app.ui.kit.AddSheet
import lar.app.ui.kit.DayTile
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonSize
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.kit.LarCard
import lar.app.ui.kit.LarCheckbox
import lar.app.ui.kit.LarFilterChip
import lar.app.ui.kit.LarIconButton
import lar.app.ui.kit.LarIconTone
import lar.app.ui.kit.LarSnackbar
import lar.app.ui.kit.ListRow
import lar.app.ui.kit.ghostEdge
import lar.app.ui.kit.heading
import lar.app.ui.theme.LarIcon
import lar.app.ui.theme.LarTheme
import lar.app.update.UpdateStatus
import lar.app.update.Updater
import java.time.Instant
import java.time.ZoneId

private const val MINUTE = 60_000L
private const val UNDO_TIME = 4_000L

const val ADD_EVENT = "event"
const val ADD_TASK = "task"
const val ADD_REMINDER = "reminder"
const val ADD_ITEM = "item"
const val ADD_DOCUMENT = "document"

private val ADD_OPTIONS =
    listOf(
        AddOption(ADD_EVENT, R.drawable.ms_calendar_month, "Evento"),
        AddOption(ADD_TASK, R.drawable.ms_task_alt, "Tarefa"),
        AddOption(ADD_REMINDER, R.drawable.ms_notifications, "Lembrete"),
        AddOption(ADD_ITEM, R.drawable.ms_shopping_cart, "Item de compras"),
        AddOption(ADD_DOCUMENT, R.drawable.ms_description, "Documento"),
    )

/** O que o Hoje pede a quem o usa. Assim ele se desenha num teste, sem o `LarViewModel`. */
internal class TodayActions(
    val refresh: () -> Unit = {},
    val dismissNotice: () -> Unit = {},
    val onlyMine: (Boolean) -> Unit = {},
    val done: (LocalRow) -> Unit = {},
    val undo: (LocalRow) -> Unit = {},
    /** Nulo abre a lista de tarefas. */
    val openTask: (String?) -> Unit = {},
    /** O dia (`AAAA-MM-DD`) que a Agenda abre e, se for um evento, qual ("id|data"). */
    val openAgenda: (String, String?) -> Unit = { _, _ -> },
    val openReminders: () -> Unit = {},
    val openReminderItem: (Firing) -> Unit = {},
    /** Nulo abre as listas como estavam. */
    val openList: (String?) -> Unit = {},
    /** Nulo abre os documentos. */
    val openDocument: (String?) -> Unit = {},
    val add: (String) -> Unit = {},
    /** Baixa e instala a versão nova do app. */
    val update: () -> Unit = {},
)

internal fun HomeState.todayData() =
    TodayData(
        userId = userId,
        users = users,
        people = people,
        groups = groups,
        events = events,
        exceptions = exceptions,
        tasks = tasks,
        completions = completions,
        reminders = reminders,
        acks = acks,
        documents = documents,
        documentTypes = documentTypes,
        lists = lists,
        items = items,
        update = update != null,
    )

@Composable
internal fun TodayScreen(
    state: HomeState,
    refreshing: Boolean,
    model: LarViewModel,
    actions: TodayActions,
) {
    // O que atrasou, o que já tocou e a troca de dia andam sozinhos com a tela aberta.
    val now by produceState(Instant.now()) {
        while (true) {
            value = Instant.now()
            delay(MINUTE - System.currentTimeMillis() % MINUTE)
        }
    }
    TodayContent(state, refreshing, now, ZoneId.systemDefault(), actions, rememberAlarmHealth())
}

@Composable
internal fun TodayContent(
    state: HomeState,
    refreshing: Boolean,
    now: Instant,
    zone: ZoneId,
    actions: TodayActions,
    health: AlarmHealth,
) {
    val today = todayOf(state.todayData(), now, zone, state.todayOnlyMine)
    val admin =
        if (state.role == "admin") unpackAlerts(state.serverStatus).mapNotNull(::adminText) else emptyList()
    val child = isChild(state.role)
    var adding by rememberSaveable { mutableStateOf(false) }
    // A tarefa recém-marcada, enquanto dá para desfazer.
    var marked by remember { mutableStateOf<LocalRow?>(null) }
    LaunchedEffect(marked) {
        if (marked != null) {
            delay(UNDO_TIME)
            marked = null
        }
    }
    val me = state.users.find { it.id == state.userId }?.text("person_id")
    val name = state.people.find { it.id == me }?.let(::shownName)

    Box(Modifier.fillMaxSize()) {
        Refreshable(refreshing, actions.refresh) {
            Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(LarTheme.spacing.md),
                verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.md),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(greeting(now, name), Modifier.heading(), style = MaterialTheme.typography.headlineLarge)
                        Text(
                            longDate(now),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    if (!child) {
                        LarIconButton(R.drawable.ms_add, "Adicionar", { adding = true }, tone = LarIconTone.Primary)
                    }
                }
                if (!child) {
                    ChipRow {
                        LarFilterChip("Só eu", state.todayOnlyMine, { actions.onlyMine(true) })
                        LarFilterChip("Família", !state.todayOnlyMine, { actions.onlyMine(false) })
                    }
                }
                Banners(state, actions.dismissNotice)
                AlarmWarnings(health)
                // Enquanto os dados chegam, nenhum cartão diz que não há nada (a faixa já avisa).
                if (state.firstSync) return@Column
                val mark = { task: LocalRow ->
                    actions.done(task)
                    marked = task
                }
                AlertsCard(state, today, now, actions)
                AdminCard(admin, state, now)
                AgendaCard(state, today, now, zone, actions)
                TasksCard(state, today, now, actions, mark)
                NextTasksCard(state, today, now, actions, mark)
                RemindersCard(state, today, zone, actions)
                ShoppingCard(state, today, actions)
                ComingCard(state, today, now, actions)
            }
        }
        marked?.let { task ->
            LarSnackbar(
                "Feita: ${task.text("title").orEmpty()}",
                "Desfazer",
                {
                    actions.undo(task)
                    marked = null
                },
                Modifier.align(Alignment.BottomCenter).padding(LarTheme.spacing.md),
            )
        }
    }
    if (adding) {
        AddSheet(ADD_OPTIONS, {
            adding = false
            actions.add(it)
        }) { adding = false }
    }
}

/** A frase do cartão sem linhas e o botão de criar, que a criança não vê. */
private class Empty(
    val text: String,
    val action: String? = null,
    val onClick: () -> Unit = {},
)

private fun emptyCard(
    state: HomeState,
    actions: TodayActions,
    text: String,
    action: String,
    kind: String,
) = Empty(text, action.takeUnless { isChild(state.role) }) { actions.add(kind) }

/** Um cartão do Hoje: o título, as linhas separadas e o "Ver tudo". */
@Composable
private fun TodayCard(
    title: String,
    lines: List<@Composable () -> Unit>,
    all: (() -> Unit)?,
    empty: Empty? = null,
) {
    if (lines.isEmpty() && empty == null) return
    LarCard {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = LarTheme.spacing.md),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                title,
                Modifier.weight(1f).padding(vertical = 12.dp),
                style = MaterialTheme.typography.titleMedium,
            )
            if (all != null && lines.isNotEmpty()) {
                LarButton(
                    "Ver tudo",
                    all,
                    Modifier.ghostEdge(atEnd = true).semantics { contentDescription = "Ver tudo de $title" },
                    variant = LarButtonVariant.Ghost,
                    size = LarButtonSize.Sm,
                )
            }
        }
        lines.forEach { line ->
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f))
            line()
        }
        if (lines.isEmpty() && empty != null) {
            Column(Modifier.padding(horizontal = LarTheme.spacing.md).padding(bottom = LarTheme.spacing.sm)) {
                Text(
                    empty.text,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                if (empty.action != null) {
                    LarButton(
                        empty.action,
                        empty.onClick,
                        Modifier.ghostEdge(),
                        variant = LarButtonVariant.Ghost,
                        size = LarButtonSize.Sm,
                        icon = R.drawable.ms_add,
                    )
                }
            }
        }
    }
}

@Composable
private fun AlertsCard(
    state: HomeState,
    today: Today,
    now: Instant,
    actions: TodayActions,
) {
    val shown = today.alerts.take(CARD_LINES)
    // "Ver tudo" abre o módulo do primeiro que ficou de fora.
    val hidden = today.alerts.getOrNull(CARD_LINES)
    val updating by Updater.status.collectAsState()
    TodayCard(
        "Avisos",
        shown.map { alert ->
            @Composable {
                when (alert) {
                    Alert.Update ->
                        ListRow(
                            title = "Tem uma versão nova do app",
                            support = updateText(updating),
                            leading = { LarIcon(R.drawable.ms_download, null) },
                            trailing = {
                                LarButton(
                                    "Atualizar",
                                    actions.update,
                                    Modifier.ghostEdge(atEnd = true),
                                    variant = LarButtonVariant.Ghost,
                                    size = LarButtonSize.Sm,
                                    enabled = updating != UpdateStatus.Downloading,
                                )
                            },
                        )
                    is Alert.Expiring ->
                        ListRow(
                            title = alert.text,
                            modifier =
                                Modifier.clickable(role = Role.Button) { actions.openDocument(alert.documentId) },
                            leading = { LarIcon(R.drawable.ms_description, null) },
                            trailing = {
                                LarButton(
                                    "Ver",
                                    { actions.openDocument(alert.documentId) },
                                    Modifier.ghostEdge(atEnd = true),
                                    variant = LarButtonVariant.Ghost,
                                    size = LarButtonSize.Sm,
                                )
                            },
                        )
                    is Alert.Late -> {
                        val date = alert.task.dueDate()
                        val due = date?.let { dueText(it, alert.task.dueTime(), homeNow(now).toLocalDate()) }
                        ListRow(
                            title = alert.task.text("title").orEmpty(),
                            modifier = Modifier.clickable(role = Role.Button) { actions.openTask(alert.task.id) },
                            support =
                                listOfNotNull("Atrasada: $due", assigneeName(state, alert.task)).joinToString(" · "),
                            leading = {
                                LarIcon(R.drawable.ms_warning, null, tint = MaterialTheme.colorScheme.error)
                            },
                        )
                    }
                }
            }
        },
        hidden?.let {
            { if (it is Alert.Late) actions.openTask(null) else actions.openDocument(null) }
        },
    )
}

@Composable
private fun AdminCard(
    alerts: List<String>,
    state: HomeState,
    now: Instant,
) {
    // Sem a última conversa com a casa, o cartão diz de quando é o que mostra.
    val age = state.serverStatusAt?.takeIf { state.failed }?.let { statusAge(it, now) }
    TodayCard(
        "Administração",
        alerts.map { text ->
            @Composable {
                ListRow(
                    title = text,
                    support = age,
                    leading = { LarIcon(R.drawable.ms_dns, null) },
                )
            }
        },
        null,
    )
}

@Composable
private fun AgendaCard(
    state: HomeState,
    today: Today,
    now: Instant,
    zone: ZoneId,
    actions: TodayActions,
) {
    val date = homeNow(now).toLocalDate().toString()
    val open = { actions.openAgenda(date, null) }
    val parties: List<@Composable () -> Unit> =
        today.birthdays.map { party ->
            @Composable {
                ListRow(
                    title = party.title,
                    modifier = Modifier.clickable(role = Role.Button, onClick = open),
                    leading = { LarIcon(R.drawable.ms_cake, null) },
                )
            }
        }
    val events: List<@Composable () -> Unit> =
        today.events.map { item ->
            @Composable {
                val who = item.event.participantIds.mapNotNull { id -> state.people.find { it.id == id } }
                ListRow(
                    title = item.instance.title,
                    modifier =
                        Modifier.clickable(role = Role.Button) {
                            actions.openAgenda(date, "${item.event.id}|${item.instance.date}")
                        },
                    support = item.time?.let(::clock) ?: "Dia todo",
                    trailing = { who.forEach { Face(it) } },
                )
            }
        }
    val lines = parties + events
    val shown = lines.take(CARD_LINES).toMutableList()
    // "Agora" vai antes do próximo compromisso com horário, e não gasta uma das linhas do cartão.
    if (today.events.any { it.time != null }) {
        // A hora dos eventos vem no fuso do aparelho.
        val time = now.atZone(zone).toLocalTime()
        val next = today.events.indexOfFirst { item -> item.time?.let { !it.isBefore(time) } == true }
        val at = parties.size + if (next == -1) today.events.size else next
        val marker: @Composable () -> Unit = { NowMarker() }
        if (at <= shown.size) shown.add(at, marker)
    }
    TodayCard(
        "Agenda de hoje",
        shown,
        open,
        emptyCard(state, actions, nothingToday(now), "Novo evento", ADD_EVENT),
    )
}

@Composable
private fun NowMarker() {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = LarTheme.spacing.md, vertical = LarTheme.spacing.sm),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
    ) {
        Text("Agora", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
        HorizontalDivider(Modifier.weight(1f), color = MaterialTheme.colorScheme.primary.copy(alpha = 0.45f))
    }
}

@Composable
private fun Face(person: LocalRow) {
    val name = shownName(person)
    Box(Modifier.semantics { contentDescription = name }) {
        Avatar(person.text("color"), name.take(1).uppercase(), person.text(PHOTO), size = 28.dp)
    }
}

private fun assigneeName(
    state: HomeState,
    task: LocalRow,
): String? =
    state.people.find { it.id == task.text("assignee_person_id") }?.let(::shownName)
        ?: state.groups.find { it.id == task.text("assignee_group_id") }?.text("name")

@Composable
private fun TasksCard(
    state: HomeState,
    today: Today,
    now: Instant,
    actions: TodayActions,
    mark: (LocalRow) -> Unit,
) {
    val text = if (today.allDone) "Tudo feito por hoje." else "Nenhuma tarefa para hoje."
    TodayCard(
        "Tarefas de hoje",
        today.tasks.take(CARD_LINES).map { task ->
            @Composable {
                val hour = task.dueTime()?.let(::clock)
                val late = if (overdue(task, now)) "Atrasada" else null
                TaskLine(state, task, listOf(assigneeName(state, task), hour, late), actions, mark)
            }
        },
        { actions.openTask(null) },
        emptyCard(state, actions, text, "Nova tarefa", ADD_TASK),
    )
}

/** Só quando hoje não tem o que fazer: é para adiantar. */
@Composable
private fun NextTasksCard(
    state: HomeState,
    today: Today,
    now: Instant,
    actions: TodayActions,
    mark: (LocalRow) -> Unit,
) {
    if (today.tasks.isNotEmpty()) return
    TodayCard(
        "Próximas tarefas",
        today.nextTasks.take(CARD_LINES).map { task ->
            @Composable {
                val due = task.dueDate()?.let { dueText(it, task.dueTime(), homeNow(now).toLocalDate()) }
                TaskLine(state, task, listOf(due, assigneeName(state, task)), actions, mark)
            }
        },
        { actions.openTask(null) },
    )
}

@Composable
private fun TaskLine(
    state: HomeState,
    task: LocalRow,
    support: List<String?>,
    actions: TodayActions,
    mark: (LocalRow) -> Unit,
) {
    val title = task.text("title").orEmpty()
    val person = state.people.find { it.id == task.text("assignee_person_id") }
    ListRow(
        title = title,
        modifier = Modifier.clickable(role = Role.Button) { actions.openTask(task.id) },
        support = support.filterNotNull().joinToString(" · ").ifEmpty { null },
        control = true,
        leading = {
            LarCheckbox(
                false,
                { mark(task) },
                modifier = Modifier.semantics { contentDescription = "Feita: $title" },
            )
        },
        trailing = { person?.let { Face(it) } },
    )
}

@Composable
private fun ComingCard(
    state: HomeState,
    today: Today,
    now: Instant,
    actions: TodayActions,
) {
    val tomorrow = homeNow(now).toLocalDate().plusDays(1)
    TodayCard(
        "Próximos dias",
        today.coming.take(CARD_LINES).map { line ->
            @Composable {
                val tile: @Composable () -> Unit = {
                    DayTile(
                        shortDay(line.date).take(3),
                        line.date.dayOfMonth.toString(),
                        shortDay(line.date),
                    )
                }
                when (line) {
                    is Coming.Party ->
                        ListRow(
                            title = line.birthday.title,
                            modifier =
                                Modifier.clickable(role = Role.Button) {
                                    actions.openAgenda(line.date.toString(), null)
                                },
                            support = "Dia todo",
                            leading = tile,
                        )
                    is Coming.Meeting -> {
                        val item = line.item
                        val who = item.event.participantIds.mapNotNull { id -> state.people.find { it.id == id } }
                        val until = line.until?.let { "até ${shortDay(it)}" }
                        ListRow(
                            title = item.instance.title,
                            modifier =
                                Modifier.clickable(role = Role.Button) {
                                    actions.openAgenda(line.date.toString(), "${item.event.id}|${item.instance.date}")
                                },
                            support =
                                listOfNotNull(item.time?.let(::clock) ?: "Dia todo", until).joinToString(" · "),
                            leading = tile,
                            trailing = { who.forEach { Face(it) } },
                        )
                    }
                }
            }
        },
        { actions.openAgenda(tomorrow.toString(), null) },
        Empty("Semana livre por enquanto."),
    )
}

@Composable
private fun RemindersCard(
    state: HomeState,
    today: Today,
    zone: ZoneId,
    actions: TodayActions,
) {
    TodayCard(
        "Lembretes de hoje",
        today.reminders.take(CARD_LINES).map { line ->
            @Composable {
                val firing = line.firing
                ListRow(
                    title = firing.title,
                    modifier =
                        Modifier.clickable(role = Role.Button) {
                            if (firing.origin == MANUAL) actions.openReminders() else actions.openReminderItem(firing)
                        },
                    support = clock(firing.at.atZone(zone).toLocalTime()),
                    leading = { LarIcon(R.drawable.ms_notifications, null) },
                )
            }
        },
        actions.openReminders,
        emptyCard(state, actions, "Nenhum lembrete para hoje.", "Novo lembrete", ADD_REMINDER),
    )
}

@Composable
private fun ShoppingCard(
    state: HomeState,
    today: Today,
    actions: TodayActions,
) {
    TodayCard(
        "Compras",
        today.shopping.take(CARD_LINES).map { line ->
            @Composable {
                ListRow(
                    title = line.text,
                    modifier = Modifier.clickable(role = Role.Button) { actions.openList(line.listId) },
                    leading = { LarIcon(R.drawable.ms_shopping_cart, null) },
                    trailing = { LarIcon(R.drawable.ms_chevron_right, null) },
                )
            }
        },
        { actions.openList(null) },
        emptyCard(state, actions, "Nada para comprar.", "Item de compras", ADD_ITEM),
    )
}
