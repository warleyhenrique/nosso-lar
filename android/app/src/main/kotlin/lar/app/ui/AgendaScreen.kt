package lar.app.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonElement
import lar.app.HomeState
import lar.app.LarViewModel
import lar.app.R
import lar.app.agenda.AgendaDay
import lar.app.agenda.AgendaFilter
import lar.app.agenda.AgendaItem
import lar.app.agenda.Birthday
import lar.app.agenda.Event
import lar.app.agenda.EventDraft
import lar.app.agenda.EventException
import lar.app.agenda.Instance
import lar.app.agenda.NEW_EVENT
import lar.app.agenda.Operation
import lar.app.agenda.SHORT_MONTH
import lar.app.agenda.Scope
import lar.app.agenda.agendaDays
import lar.app.agenda.agendaEvent
import lar.app.agenda.agendaException
import lar.app.agenda.birthDate
import lar.app.agenda.birthdays
import lar.app.agenda.clock
import lar.app.agenda.createFields
import lar.app.agenda.dayTitle
import lar.app.agenda.deletePlan
import lar.app.agenda.draftOf
import lar.app.agenda.filterEmptyText
import lar.app.agenda.fullDate
import lar.app.agenda.instanceOf
import lar.app.agenda.mondayOf
import lar.app.agenda.monthRange
import lar.app.agenda.monthTitle
import lar.app.agenda.savePlan
import lar.app.agenda.scopes
import lar.app.agenda.splitBlocked
import lar.app.agenda.weekdayName
import lar.app.agenda.whenText
import lar.app.health.HealthEvent
import lar.app.health.VisitTarget
import lar.app.health.healthEventOf
import lar.app.health.visitOf
import lar.app.lists.isChild
import lar.app.people.livesHere
import lar.app.people.shownName
import lar.app.reminders.FROM_EVENT
import lar.app.reminders.leftBehind
import lar.app.reminders.ownReminder
import lar.app.reminders.warnOperation
import lar.app.sync.EVENT
import lar.app.sync.LocalRow
import lar.app.tasks.homeNow
import lar.app.ui.kit.Badge
import lar.app.ui.kit.ConfirmDialog
import lar.app.ui.kit.EmptyState
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.kit.LarCard
import lar.app.ui.kit.LarDialog
import lar.app.ui.kit.LarFilterChip
import lar.app.ui.kit.LarIconButton
import lar.app.ui.kit.LarIconTone
import lar.app.ui.kit.ListRow
import lar.app.ui.kit.heading
import lar.app.ui.theme.LarTheme
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

// A Agenda do app (docs/modulos/agenda.md). Não tem tela no Stitch: deriva da web e do kit.

private const val MINUTE = 60_000L
private const val DOTS = 3
private val WEEK_HEAD = listOf("seg", "ter", "qua", "qui", "sex", "sáb", "dom")

internal enum class AgendaView(
    val label: String,
    val period: String,
) {
    Day("Dia", "neste dia"),
    Week("Semana", "nesta semana"),
    Month("Mês", "neste mês"),
}

/** O que a tela pede a quem a usa. Assim ela se desenha num teste, sem o `LarViewModel`. */
internal class AgendaActions(
    val refresh: () -> Unit,
    val dismissNotice: () -> Unit,
    val saveEvents: (List<Operation>) -> Unit,
    val filter: (AgendaFilter) -> Unit,
    val saveTag: (String?, Map<String, JsonElement>, String) -> Unit,
    val deleteTag: (String, String) -> Unit,
    /** Um recado que fica na faixa até a pessoa fechar. */
    val notify: (String) -> Unit = {},
)

@Composable
internal fun AgendaScreen(
    state: HomeState,
    refreshing: Boolean,
    model: LarViewModel,
    /** O dia pedido de outra tela (`AAAA-MM-DD`); `jumped` avisa que já foi aberto. */
    jumpTo: String? = null,
    jumped: () -> Unit = {},
    jumpEvent: String? = null,
    /** O Hoje pediu um formulário novo; `started` avisa que já abriu. */
    startNew: Boolean = false,
    started: () -> Unit = {},
    /** Evento de consulta ou exame: abre o registro em Saúde. */
    openVisit: (VisitTarget) -> Unit = {},
) {
    val actions =
        remember(model) {
            AgendaActions(
                refresh = model::refresh,
                dismissNotice = model::dismissNotice,
                saveEvents = model::saveEvents,
                filter = model::filterAgenda,
                saveTag = model::save,
                deleteTag = model::delete,
                notify = model::notify,
            )
        }
    // O "hoje" anda sozinho com a tela aberta.
    val now by produceState(Instant.now()) {
        while (true) {
            value = Instant.now()
            delay(MINUTE)
        }
    }
    AgendaContent(
        state,
        refreshing,
        now,
        ZoneId.systemDefault(),
        actions,
        jumpTo = jumpTo,
        jumped = jumped,
        jumpEvent = jumpEvent,
        startNew = startNew,
        started = started,
        openVisit = openVisit,
    )
}

/** O evento aberto: o id dele e a data original da ocorrência. */
private fun keyDate(key: String): LocalDate = LocalDate.parse(key.substringAfter('|'))

@Composable
internal fun AgendaContent(
    state: HomeState,
    refreshing: Boolean,
    now: Instant,
    zone: ZoneId,
    actions: AgendaActions,
    start: AgendaView = AgendaView.Week,
    jumpTo: String? = null,
    jumped: () -> Unit = {},
    jumpEvent: String? = null,
    startNew: Boolean = false,
    started: () -> Unit = {},
    openVisit: (VisitTarget) -> Unit = {},
) {
    val today = homeNow(now).toLocalDate()
    var view by rememberSaveable { mutableStateOf(start) }
    var selected by rememberSaveable { mutableStateOf(today.toString()) }
    var opened by rememberSaveable { mutableStateOf<String?>(null) }
    // O aniversário aberto: "id da pessoa|data".
    var party by rememberSaveable { mutableStateOf<String?>(null) }
    // Nulo: a agenda. Vazio: evento novo.
    var editing by rememberSaveable { mutableStateOf<String?>(null) }
    // Uma gravação à espera de "Só este / Este e os próximos / Todos".
    var question by remember { mutableStateOf<Question?>(null) }
    val scroll = rememberScrollState()
    val events = remember(state.events) { state.events.mapNotNull { it.agendaEvent() } }
    val exceptions = remember(state.exceptions) { state.exceptions.mapNotNull { it.agendaException() } }
    val day = LocalDate.parse(selected)

    // Um formulário aberto continua como estava: o dia pedido aparece quando ele fechar.
    LaunchedEffect(jumpTo) {
        if (jumpTo != null) {
            selected = jumpTo
            view = AgendaView.Day
            opened = jumpEvent
            party = null
            // O filtro podia esconder justamente o que foi tocado.
            actions.filter(AgendaFilter())
            scroll.scrollTo(0)
            jumped()
        }
    }

    LaunchedEffect(startNew) {
        if (startNew) {
            selected = today.toString()
            opened = null
            party = null
            editing = ""
            started()
        }
    }

    fun event(key: String?): Event? = key?.let { events.find { event -> event.id == it.substringBefore('|') } }

    val key = editing
    if (key != null) {
        val event = event(key)
        // Apagado por outro enquanto era editado: volta, em vez de virar "Novo evento".
        if (key.isNotEmpty() && event == null) {
            LaunchedEffect(key) { editing = null }
        } else {
            BackHandler { editing = null }
            val date = if (event == null) day else keyDate(key)
            val before =
                if (event == null) {
                    EventDraft(startDate = day)
                } else {
                    draftOf(event, instanceOf(event, exceptions, date))
                }

            val own = ownReminder(state.reminders, event?.id, state.userId)

            fun save(
                was: EventDraft,
                next: EventDraft,
                warn: Warn,
            ) {
                fun warning(itemId: String) = warnOperation(own, FROM_EVENT, itemId, warn.lead, warn.recipients)
                if (event == null) {
                    val created = Operation(EVENT, null, createFields(next))
                    actions.saveEvents(listOfNotNull(created, warning(NEW_EVENT)))
                    editing = null
                    return
                }
                val plan = { scope: Scope ->
                    val changes = savePlan(event, exceptions, date, was, next, scope)
                    // "Este e os próximos" cria outro evento: o aviso vai para ele, e o antigo fica.
                    val split = changes.any { it.entity == EVENT && it.id == null }
                    val added =
                        when {
                            !split -> warning(event.id)
                            // Sem aviso para a série nova, o do evento antigo continua como está.
                            warn.lead != null && warn.recipients.isNotEmpty() -> warning(NEW_EVENT)
                            else -> null
                        }
                    changes + listOfNotNull(added)
                }
                val whole = savePlan(event, exceptions, date, was, next, Scope.All)
                if (whole.isEmpty() || event.recurrence == null) {
                    val all = whole + listOfNotNull(warning(event.id))
                    if (all.isNotEmpty()) actions.saveEvents(all)
                    editing = null
                    return
                }
                val options = scopes(event, date, was, next)
                question =
                    Question("Mudar quais?", "Salvar", false, options, splitBlocked(event, date)) {
                        val changes = plan(it)
                        actions.saveEvents(changes)
                        if (changes.any { change -> change.entity == EVENT && change.id == null }) {
                            leftBehind(state.reminders, event.id, state.userId, state.users, state.people)
                                ?.let(actions.notify)
                        }
                        editing = null
                    }
            }
            // Trocar de item com o formulário aberto começa outro, sem herdar os campos.
            key(key) {
                EventForm(
                    state = state,
                    title = if (event == null) "Novo evento" else "Editar evento",
                    before = before,
                    zone = zone,
                    saveTag = actions.saveTag,
                    deleteTag = actions.deleteTag,
                    save = ::save,
                    cancel = { editing = null },
                    own = own,
                )
            }
        }
    } else {
        Home(
            state,
            events,
            exceptions,
            view,
            day,
            today,
            zone,
            refreshing,
            actions,
            scroll,
            Navigation(
                view = { view = it },
                select = { selected = it.toString() },
                open = { opened = "${it.event.id}|${it.instance.date}" },
                openBirthday = { party = "${it.person.id}|${it.date}" },
                create = { editing = "" },
            ),
        )
    }

    val shown = event(opened)
    if (shown != null && editing == null) {
        val date = keyDate(opened!!)
        EventDetail(
            state = state,
            event = shown,
            exceptions = exceptions,
            date = date,
            zone = zone,
            openVisit = openVisit,
            edit = {
                editing = opened
                opened = null
            },
            remove = {
                if (shown.recurrence == null) {
                    actions.saveEvents(deletePlan(shown, exceptions, date, Scope.All))
                } else {
                    question =
                        Question("Apagar quais?", "Apagar", true, scopes(shown, date), splitBlocked(shown, date)) {
                            actions.saveEvents(deletePlan(shown, exceptions, date, it))
                        }
                }
                opened = null
            },
            close = { opened = null },
        )
    }
    question?.let { asked -> ScopeDialog(asked) { question = null } }
    party?.let { chosen ->
        val date = keyDate(chosen)
        val person = state.people.filter { it.id == chosen.substringBefore('|') }
        // Apagada ou com outro nascimento: não há mais o que mostrar.
        birthdays(person, date, date).firstOrNull()?.let { BirthdayDetail(it) { party = null } }
    }
}

/** Só leitura: o aniversário muda com o nascimento, em Família. */
@Composable
private fun BirthdayDetail(
    birthday: Birthday,
    close: () -> Unit,
) {
    LarDialog(
        title = birthday.title,
        onDismiss = close,
        confirm = { LarButton("Fechar", close, variant = LarButtonVariant.Ghost) },
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            Text("${weekdayName(birthday.date)}, ${fullDate(birthday.date)}, dia todo")
            Muted("Calculado do nascimento. Para mudar, edite ${shownName(birthday.person)} em Família.")
        }
    }
}

private class Navigation(
    val view: (AgendaView) -> Unit,
    val select: (LocalDate) -> Unit,
    val open: (AgendaItem) -> Unit,
    val openBirthday: (Birthday) -> Unit,
    val create: () -> Unit,
)

private class Question(
    val title: String,
    val action: String,
    val danger: Boolean,
    val options: List<Scope>,
    val blocked: Boolean,
    val run: (Scope) -> Unit,
)

@Composable
private fun ScopeDialog(
    question: Question,
    close: () -> Unit,
) {
    var chosen by remember(question) { mutableStateOf(question.options.first()) }
    LarDialog(
        title = question.title,
        onDismiss = close,
        confirm = {
            LarButton(question.action, {
                close()
                question.run(chosen)
            }, variant = if (question.danger) LarButtonVariant.Danger else LarButtonVariant.Primary)
        },
        dismiss = { LarButton("Cancelar", close, variant = LarButtonVariant.Ghost) },
    ) {
        Column(Modifier.selectableGroup()) {
            question.options.forEach { option ->
                Row(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = 48.dp)
                        .selectable(option == chosen, role = Role.RadioButton) { chosen = option },
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    RadioButton(option == chosen, null)
                    Text(option.label, Modifier.padding(start = LarTheme.spacing.sm))
                }
            }
            if (question.blocked) Muted(SHORT_MONTH)
        }
    }
}

@Composable
private fun Home(
    state: HomeState,
    events: List<Event>,
    exceptions: List<EventException>,
    view: AgendaView,
    day: LocalDate,
    today: LocalDate,
    zone: ZoneId,
    refreshing: Boolean,
    actions: AgendaActions,
    scroll: ScrollState,
    go: Navigation,
) {
    val (from, to) =
        when (view) {
            AgendaView.Day -> day to day
            AgendaView.Week -> mondayOf(day) to mondayOf(day).plusDays(6)
            AgendaView.Month -> monthRange(day)
        }
    // Quem saiu do cadastro não prende o filtro.
    val filter =
        AgendaFilter(
            state.agendaFilter.personId?.takeIf { id -> state.people.any { it.id == id } },
            state.agendaFilter.tagId?.takeIf { id -> state.tags.any { it.id == id } },
        )
    val days = agendaDays(events, exceptions, from, to, zone, filter, state.people)

    Refreshable(refreshing, actions.refresh) {
        Column(
            Modifier.fillMaxSize().verticalScroll(scroll).padding(LarTheme.spacing.md),
            verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.md),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Agenda", Modifier.weight(1f).heading(), style = MaterialTheme.typography.headlineLarge)
                LarIconButton(R.drawable.ms_add, "Novo evento", go.create, tone = LarIconTone.Primary)
            }
            Banners(state, actions.dismissNotice)
            ChipRow {
                AgendaView.entries.forEach { LarFilterChip(it.label, view == it, { go.view(it) }) }
            }
            Period(view, day, from, today, go.select)
            Filters(state, filter, actions)
            // Sem evento gravado ainda há aniversários para mostrar.
            if (events.isEmpty() && state.people.none { birthDate(it) != null }) {
                if (!state.firstSync) NoEvents(go.create)
                return@Column
            }
            val empty = days.all { it.empty }
            if (filter.active && empty) {
                val names =
                    listOfNotNull(
                        state.people.find { it.id == filter.personId }?.let(::shownName),
                        state.tags.find { it.id == filter.tagId }?.text("name"),
                    )
                Muted(filterEmptyText(names, view.period))
                LarButton("Tirar filtro", { actions.filter(AgendaFilter()) }, variant = LarButtonVariant.Secondary)
            }
            when (view) {
                AgendaView.Day -> {
                    if (!empty) Items(state, days.single(), go)
                    if (empty && !filter.active) {
                        Muted("Nada marcado. Aproveite.")
                        LarButton("Novo evento", go.create, icon = R.drawable.ms_add)
                    }
                }
                AgendaView.Week -> {
                    if (empty && !filter.active) Muted("Semana livre por enquanto.")
                    WeekDays(state, days, today, go)
                }
                AgendaView.Month -> {
                    MonthGrid(state, days, day, today, go.select)
                    val chosen = days.find { it.date == day }
                    val count = chosen?.let { it.items.size + it.birthdays.size } ?: 0
                    Text(
                        when (count) {
                            0 -> dayTitle(day)
                            1 -> "${dayTitle(day)} · 1 evento"
                            else -> "${dayTitle(day)} · $count eventos"
                        },
                        style = MaterialTheme.typography.titleMedium,
                    )
                    if (chosen == null || chosen.empty) Muted("Nada marcado.") else Items(state, chosen, go)
                }
            }
        }
    }
}

@Composable
private fun NoEvents(create: () -> Unit) {
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
        EmptyState(
            R.drawable.ms_calendar_month,
            "Nada marcado",
            "Comece pelo que se repete: aulas, consultas, reuniões.",
        )
        LarButton("Novo evento", create, icon = R.drawable.ms_add)
    }
}

/** "Anterior", o período e "Próximo". */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Period(
    view: AgendaView,
    day: LocalDate,
    from: LocalDate,
    today: LocalDate,
    select: (LocalDate) -> Unit,
) {
    fun step(by: Long) =
        when (view) {
            AgendaView.Day -> day.plusDays(by)
            AgendaView.Week -> day.plusWeeks(by)
            AgendaView.Month -> day.plusMonths(by)
        }

    val title =
        when (view) {
            AgendaView.Day -> dayTitle(day)
            AgendaView.Week -> "Semana de ${dayTitle(from).substringAfter(", ")}"
            AgendaView.Month -> monthTitle(day)
        }
    Row(verticalAlignment = Alignment.CenterVertically) {
        LarIconButton(R.drawable.ms_chevron_right, "Anterior", { select(step(-1)) }, Modifier.rotate(180f))
        Text(title, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
        LarButton("Hoje", { select(today) }, variant = LarButtonVariant.Ghost)
        LarIconButton(R.drawable.ms_chevron_right, "Próximo", { select(step(1)) })
    }
}

@Composable
private fun Filters(
    state: HomeState,
    filter: AgendaFilter,
    actions: AgendaActions,
) {
    var editingTags by rememberSaveable { mutableStateOf(false) }
    var showTags by rememberSaveable { mutableStateOf(false) }
    ChipRow {
        state.people.sortedBy { !livesHere(it) }.forEach { person ->
            val on = filter.personId == person.id
            LarFilterChip(
                shownName(person),
                on,
                { actions.filter(filter.copy(personId = person.id.takeUnless { on })) },
                role = Role.Checkbox,
            )
        }
    }
    // Com um filtro de etiqueta ligado, elas ficam sempre à vista.
    val tagsOpen = showTags || filter.tagId != null
    Row(
        Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        LarButton(
            if (filter.tagId != null) "Etiqueta ativa" else "Etiquetas",
            { showTags = !showTags },
            variant = LarButtonVariant.Ghost,
        )
        if (tagsOpen && !isChild(state.role)) {
            LarButton("Gerenciar", { editingTags = true }, variant = LarButtonVariant.Ghost)
        }
    }
    if (tagsOpen) {
        ChipRow {
            state.tags.forEach { tag ->
                val on = filter.tagId == tag.id
                LarFilterChip(
                    tag.text("name").orEmpty(),
                    on,
                    { actions.filter(filter.copy(tagId = tag.id.takeUnless { on })) },
                    role = Role.Checkbox,
                )
            }
        }
    }
    if (editingTags) TagsDialog(state.tags, actions.saveTag, actions.deleteTag) { editingTags = false }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun WeekDays(
    state: HomeState,
    days: List<AgendaDay>,
    today: LocalDate,
    go: Navigation,
) {
    var index = 0
    Column(verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
        while (index < days.size) {
            val day = days[index]
            if (!day.empty) {
                WeekDay(state, day, today, go)
                index++
            } else {
                val empty = days.drop(index).takeWhile { it.empty }
                FlowRow(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
                    verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.xs),
                ) {
                    empty.forEach { freeDay ->
                        Box(
                            Modifier
                                .clip(CircleShape)
                                .background(MaterialTheme.colorScheme.surfaceContainer)
                                .heightIn(min = 48.dp)
                                .padding(horizontal = LarTheme.spacing.sm)
                                .clickable(
                                    role = Role.Button,
                                    onClick = {
                                        go.select(freeDay.date)
                                        go.view(AgendaView.Day)
                                    },
                                ).semantics {
                                    contentDescription = "${dayTitle(freeDay.date)}, sem eventos"
                                },
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(dayTitle(freeDay.date), style = MaterialTheme.typography.labelLarge)
                        }
                    }
                }
                index += empty.size
            }
        }
    }
}

@Composable
private fun WeekDay(
    state: HomeState,
    day: AgendaDay,
    today: LocalDate,
    go: Navigation,
) {
    Column(verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.xs)) {
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
                // Tocar no dia o abre, e o (+) passa a criar nele.
                .clickable(role = Role.Button) {
                    go.select(day.date)
                    go.view(AgendaView.Day)
                }.semantics { if (day.date == today) stateDescription = "hoje" },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                dayTitle(day.date),
                style = MaterialTheme.typography.titleMedium,
                color =
                    if (day.date == today) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface,
            )
        }
        if (!day.empty) Items(state, day, go)
    }
}

@Composable
private fun Items(
    state: HomeState,
    day: AgendaDay,
    go: Navigation,
) {
    LarCard {
        day.birthdays.forEachIndexed { index, birthday ->
            if (index > 0) RowDivider()
            ListRow(
                title = birthday.title,
                modifier =
                    Modifier.clickable(role = Role.Button) { go.openBirthday(birthday) },
                support = "Dia todo",
                leading = { Dots(state, emptyList(), listOf(birthday)) },
                trailing = {
                    Icon(
                        painterResource(R.drawable.ms_cake),
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                },
            )
        }
        day.items.forEachIndexed { index, item ->
            if (index > 0 || day.birthdays.isNotEmpty()) RowDivider()
            val tags = state.tags.filter { it.id in item.event.tagIds }.mapNotNull { it.text("name") }
            val time = item.time?.let(::clock) ?: "Dia todo"
            ListRow(
                title = item.instance.title,
                modifier = Modifier.clickable(role = Role.Button) { go.open(item) },
                support = (listOf(time) + tags).joinToString(" · "),
                leading = { Dots(state, listOf(item)) },
                extra = { item.event.rejection?.let { Rejection(it) } },
            )
        }
    }
}

@Composable
private fun RowDivider() {
    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f))
}

/** O ponto na cor de cada participante, até três, e "+2". Sem participantes, um ponto neutro. */
@Composable
private fun Dots(
    state: HomeState,
    items: List<AgendaItem>,
    birthdays: List<Birthday> = emptyList(),
) {
    val ids = (birthdays.map { it.person.id } + items.flatMap { it.event.participantIds }).distinct()
    val people = state.people.filter { it.id in ids }
    val family = items.any { it.event.participantIds.isEmpty() }
    val names = people.joinToString(", ", transform = ::shownName).ifEmpty { "Família toda" }
    Row(
        Modifier.semantics { contentDescription = names },
        horizontalArrangement = Arrangement.spacedBy(2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val neutral = MaterialTheme.colorScheme.outline
        val colors = people.map { LarTheme.colors.person(it.text("color")).ring }
        val all = if (family) colors + neutral else colors
        all.take(DOTS).forEach { Box(Modifier.size(8.dp).background(it, CircleShape)) }
        if (all.size > DOTS) Text("+${all.size - DOTS}", style = MaterialTheme.typography.labelSmall)
    }
}

@Composable
private fun MonthGrid(
    state: HomeState,
    days: List<AgendaDay>,
    selected: LocalDate,
    today: LocalDate,
    select: (LocalDate) -> Unit,
) {
    LarCard {
        Row(Modifier.fillMaxWidth().padding(top = LarTheme.spacing.sm, bottom = LarTheme.spacing.xs)) {
            WEEK_HEAD.forEach {
                Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                    Text(it, style = MaterialTheme.typography.labelSmall)
                }
            }
        }
        days.chunked(WEEK_HEAD.size).forEach { week ->
            Row(Modifier.fillMaxWidth()) {
                week.forEach { day ->
                    val count = day.items.size + day.birthdays.size
                    val events = if (count == 1) "1 evento" else "$count eventos"
                    val chosen = day.date == selected
                    val scheme = MaterialTheme.colorScheme
                    Column(
                        Modifier
                            .weight(1f)
                            .heightIn(min = 52.dp)
                            .selectable(chosen, role = Role.Button) { select(day.date) }
                            .semantics { contentDescription = "${dayTitle(day.date)}, $events" },
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        var circle = Modifier.size(32.dp)
                        if (chosen) circle = circle.background(scheme.primary, CircleShape)
                        if (day.date == today) circle = circle.border(2.dp, scheme.primary, CircleShape)
                        Box(circle, contentAlignment = Alignment.Center) {
                            Text(
                                day.date.dayOfMonth.toString(),
                                style = MaterialTheme.typography.labelLarge,
                                color =
                                    when {
                                        chosen -> scheme.onPrimary
                                        day.date.month != selected.month -> scheme.onSurfaceVariant.copy(alpha = 0.6f)
                                        else -> scheme.onSurface
                                    },
                            )
                        }
                        if (count > 0) Dots(state, day.items, day.birthdays)
                    }
                }
            }
        }
        Spacer(Modifier.height(LarTheme.spacing.sm))
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun EventDetail(
    state: HomeState,
    event: Event,
    exceptions: List<EventException>,
    date: LocalDate,
    zone: ZoneId,
    openVisit: (VisitTarget) -> Unit,
    edit: () -> Unit,
    remove: () -> Unit,
    close: () -> Unit,
) {
    var confirming by remember { mutableStateOf(false) }
    val instance = instanceOf(event, exceptions, date)
    // Evento de consulta ou exame (F2.2): só leitura; quem vê a saúde abre o registro.
    val row = state.events.find { it.id == event.id }
    val health = row?.let { healthEventOf(it, state.role, state.userId, state.users, state.people) }
    if (row != null && health != null && health != HealthEvent.ORDINARY) {
        HealthEventDetail(state, instance, event, zone, row, health, openVisit, close)
        return
    }
    if (confirming) {
        ConfirmDialog(
            title = "Apagar “${event.title}”?",
            text = "O evento some de todos os celulares.",
            action = "Apagar",
            onConfirm = remove,
            onDismiss = { confirming = false },
        )
        return
    }
    LarDialog(
        title = instance.title,
        onDismiss = close,
        confirm = { LarButton("Editar", edit) },
        dismiss = { LarButton("Fechar", close, variant = LarButtonVariant.Ghost) },
        delete = {
            // Com repetição, quem pergunta é o "Apagar quais?".
            LarButton(
                "Apagar",
                { if (event.recurrence == null) confirming = true else remove() },
                variant = LarButtonVariant.Danger,
            )
        },
    ) {
        Column(
            Modifier.verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
        ) {
            Text(whenText(instance, event, zone))
            event.recurrence?.let { Text("Repetição: ${repeatDetail(it, event.baseDate)}") }
            val who = state.people.filter { it.id in event.participantIds }
            Text("Quem: ${who.joinToString(", ", transform = ::shownName).ifEmpty { "Família toda" }}")
            val tags = state.tags.filter { it.id in event.tagIds }
            if (tags.isNotEmpty()) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
                    tags.forEach { Badge(it.text("name").orEmpty(), LarTheme.colors.pastel(it.text("color"))) }
                }
            }
            instance.location?.let { Text("Local: $it") }
            instance.notes?.let { Text(it) }
            event.rejection?.let { Rejection(it) }
        }
    }
}

/** O evento de uma consulta ou exame: não se edita nem se apaga pela agenda (docs/modulos/saude.md). */
@Composable
private fun HealthEventDetail(
    state: HomeState,
    instance: Instance,
    event: Event,
    zone: ZoneId,
    row: LocalRow,
    health: HealthEvent,
    openVisit: (VisitTarget) -> Unit,
    close: () -> Unit,
) {
    val target = visitOf(row)
    val subject = state.people.find { it.id == event.healthPersonId }
    LarDialog(
        title = instance.title,
        onDismiss = close,
        confirm = {
            if (health == HealthEvent.OPENABLE && target != null) {
                LarButton(
                    when (target.kind) {
                        "exam" -> "Abrir exame"
                        "vaccination" -> "Abrir a carteira"
                        else -> "Abrir consulta"
                    },
                    {
                        close()
                        openVisit(target)
                    },
                )
            } else {
                LarButton("Fechar", close)
            }
        },
        dismiss = {
            if (health == HealthEvent.OPENABLE &&
                target != null
            ) {
                LarButton("Fechar", close, variant = LarButtonVariant.Ghost)
            }
        },
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            Text(whenText(instance, event, zone))
            if (health == HealthEvent.MASKED) {
                Text("Compromisso de saúde de outra pessoa: só o horário aparece.")
            } else {
                subject?.let { Text("De quem: ${shownName(it)}") }
                instance.location?.let { Text("Local: $it") }
                val source =
                    when (event.sourceKind) {
                        "exam" -> "um exame"
                        "vaccination" -> "uma vacina"
                        else -> "uma consulta"
                    }
                Text("Este evento vem de $source e muda por lá.")
            }
        }
    }
}
