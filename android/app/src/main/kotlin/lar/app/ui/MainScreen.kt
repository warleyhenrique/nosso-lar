package lar.app.ui

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import lar.app.HomeState
import lar.app.LarViewModel
import lar.app.R
import lar.app.lists.archived
import lar.app.lists.orderLists
import lar.app.reminders.FROM_DOCUMENT
import lar.app.reminders.FROM_EVENT
import lar.app.reminders.FROM_MEDICATION
import lar.app.reminders.Firing
import lar.app.tasks.pack
import lar.app.tasks.unpackDraft
import lar.app.ui.kit.BottomBar
import lar.app.ui.kit.NavItem
import lar.app.update.Updater
import java.time.Instant

/** As abas do app. Abre no Hoje. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MainScreen(
    state: HomeState,
    refreshing: Boolean,
    model: LarViewModel,
    leaveButton: @Composable () -> Unit,
) {
    val context = LocalContext.current
    if (state.updateRequired) {
        val status by Updater.status.collectAsStateWithLifecycle()
        Surface(Modifier.fillMaxSize()) { UpdateRequired(status, { Updater.start(context) }, model::refresh) }
        return
    }
    var tab by rememberSaveable { mutableStateOf("today") }
    // O que o Hoje pediu para abrir: um formulário novo ou uma tarefa.
    var create by rememberSaveable { mutableStateOf<String?>(null) }
    var task by rememberSaveable { mutableStateOf<String?>(null) }
    // A tarefa que um aviso do Hoje pediu, já preenchida.
    var taskSeed by rememberSaveable { mutableStateOf<ArrayList<String>?>(null) }
    // Guarda o que estava aberto em cada aba ao trocar.
    val tabs = rememberSaveableStateHolder()
    // O dia que a tela de uma pessoa pediu para a Agenda abrir.
    var agendaDay by rememberSaveable { mutableStateOf<String?>(null) }
    // "id do evento|data da ocorrência", quando o Hoje pede um evento aberto.
    var agendaEventKey by rememberSaveable { mutableStateOf<String?>(null) }
    // A tela aberta em "Mais"; nulo é o menu.
    var more by rememberSaveable { mutableStateOf<String?>(null) }
    // O toque na notificação abre os Lembretes.
    val asked by model.openReminders.collectAsStateWithLifecycle()
    LaunchedEffect(asked) {
        if (asked) {
            tab = "more"
            more = "reminders"
            model.remindersOpened()
        }
    }
    // O documento que um aviso de validade pediu.
    var document by rememberSaveable { mutableStateOf<String?>(null) }
    // A consulta ou o exame que um evento de saúde da Agenda pediu: "pessoa:tipo:id".
    var visit by rememberSaveable { mutableStateOf<String?>(null) }

    // O aviso de vacina é do mesmo tipo do de validade: o id diz se abre a carteira ou o documento.
    fun showDocument(id: String) {
        val dose = state.vaccinations.find { it.id == id }
        val medication = state.medications.find { it.id == id }
        if (medication != null) {
            visit = "${medication.text("person_id")}:medication:$id"
            more = "health"
        } else if (dose != null) {
            visit = "${dose.text("person_id")}:vaccination:$id"
            more = "health"
        } else if (state.documents.any { it.id == id }) {
            document = id
            more = "documents"
        } else {
            more = "reminders"
        }
        tab = "more"
    }
    val askedDocument by model.openDocument.collectAsStateWithLifecycle()
    // Com o app recém-aberto, espera o banco chegar para saber o que o id é.
    LaunchedEffect(askedDocument, state.userId) {
        askedDocument?.takeIf { state.userId != null }?.let {
            showDocument(it)
            model.documentOpened()
        }
    }
    AskNotifications(model)

    fun openItem(firing: Firing) {
        if (firing.origin == FROM_DOCUMENT || firing.origin == FROM_MEDICATION) {
            firing.itemId?.let(::showDocument)
        } else if (firing.origin == FROM_EVENT) {
            agendaDay = firing.itemDate?.toString()
            tab = "agenda"
        } else {
            task = firing.itemId
            tab = "tasks"
        }
    }

    fun openMore(screen: String?) {
        more = screen
        tab = "more"
    }

    fun add(kind: String) {
        create = kind
        when (kind) {
            ADD_EVENT -> tab = "agenda"
            ADD_TASK -> tab = "tasks"
            ADD_REMINDER -> openMore("reminders")
            ADD_DOCUMENT -> openMore("documents")
            ADD_ITEM -> {
                // O campo de adicionar fica sempre à vista: basta abrir numa lista de compras.
                val shopping = orderLists(state.lists).filter { it.text("kind") == "shopping" && !it.archived() }
                if (shopping.none { it.id == state.lastList }) shopping.firstOrNull()?.let { model.openList(it.id) }
                create = null
                tab = "lists"
            }
        }
    }
    val today =
        TodayActions(
            refresh = model::refresh,
            dismissNotice = model::dismissNotice,
            onlyMine = model::todayOnlyMine,
            done = { model.markTask(it, true) },
            undo = model::undoTask,
            openTask = {
                task = it
                tab = "tasks"
            },
            openAgenda = { day, event ->
                agendaDay = day
                agendaEventKey = event
                tab = "agenda"
            },
            openReminders = { openMore("reminders") },
            openModule = ::openMore,
            openReminderItem = ::openItem,
            openList = {
                it?.let(model::openList)
                tab = "lists"
            },
            openDocument = { if (it == null) openMore("documents") else showDocument(it) },
            add = ::add,
            markDose = { medicationId, key, status ->
                model.saveEvents(doseOperations(medicationId, key, status, state.userId.orEmpty(), Instant.now()))
            },
            createTaskFrom = {
                taskSeed = it.pack()
                create = ADD_TASK
                tab = "tasks"
            },
            openHealthItem = { personId, kind, id ->
                visit = "$personId:$kind:$id"
                more = "health"
                tab = "more"
            },
            openHealth = { openMore("health") },
            update = { Updater.start(context) },
        )
    Surface(Modifier.fillMaxSize()) {
        Column {
            Box(Modifier.weight(1f).consumeWindowInsets(WindowInsets.navigationBars)) {
                tabs.SaveableStateProvider(tab) {
                    when (tab) {
                        "today" -> TodayScreen(state, refreshing, model, today)
                        "agenda" ->
                            AgendaScreen(
                                state,
                                refreshing,
                                model,
                                jumpTo = agendaDay,
                                jumped = {
                                    agendaDay = null
                                    agendaEventKey = null
                                },
                                jumpEvent = agendaEventKey,
                                startNew = create == ADD_EVENT,
                                started = { create = null },
                                openVisit = {
                                    visit = "${it.personId}:${it.kind}:${it.id}"
                                    more = "health"
                                    tab = "more"
                                },
                            )
                        "lists" -> ListsScreen(state, refreshing, model)
                        "tasks" ->
                            TasksScreen(
                                state,
                                refreshing,
                                model,
                                jumpTo = task,
                                jumped = { task = null },
                                startNew = create == ADD_TASK,
                                started = {
                                    create = null
                                    taskSeed = null
                                },
                                seed = taskSeed?.let(::unpackDraft),
                            )
                        else -> {
                            BackHandler(enabled = more != null) { more = null }
                            when (more) {
                                "family" ->
                                    FamilyScreen(state, refreshing, model, leaveButton) { date ->
                                        agendaDay = date.toString()
                                        tab = "agenda"
                                    }
                                "reminders" ->
                                    RemindersScreen(
                                        state,
                                        refreshing,
                                        model,
                                        ::openItem,
                                        ::showDocument,
                                        startNew = create == ADD_REMINDER,
                                        started = { create = null },
                                    )
                                "documents" ->
                                    DocumentsScreen(
                                        state,
                                        refreshing,
                                        model,
                                        document,
                                        { document = null },
                                        startNew = create == ADD_DOCUMENT,
                                        started = { create = null },
                                    )
                                "health" ->
                                    HealthScreen(state, refreshing, model, jumpTo = visit, jumped = {
                                        visit =
                                            null
                                    })
                                "settings" -> {
                                    val host by produceState<String?>(null) { value = model.host() }
                                    val appearance by model.appearance.collectAsState()
                                    SettingsContent(
                                        state,
                                        rememberAlarmHealth(),
                                        model::fileLimit,
                                        host = host,
                                        update = { Updater.start(context) },
                                        appearance = appearance,
                                        chooseAppearance = model::chooseAppearance,
                                        birthdays = model::birthdayWarnings,
                                    )
                                }
                                else -> MoreContent(state.role) { more = it }
                            }
                        }
                    }
                }
            }
            // Com o teclado aberto, a barra sai: o campo preso embaixo (Listas) fica logo acima dele.
            if (!WindowInsets.isImeVisible) {
                AppBottomBar(tab) {
                    // Tocar em "Mais" de novo volta ao menu.
                    if (it == "more" && tab == "more") more = null
                    tab = it
                }
            }
        }
    }
}

/** Pede a permissão de notificar uma vez por abertura; o Android deixa de perguntar após duas recusas. */
@Composable
private fun AskNotifications(model: LarViewModel) {
    val context = LocalContext.current
    val ask =
        rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) model.refreshAlarms()
        }
    var asked by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        val permission = Manifest.permission.POST_NOTIFICATIONS
        if (!asked && context.checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
            asked = true
            ask.launch(permission)
        }
    }
}

@Composable
internal fun AppBottomBar(
    tab: String,
    select: (String) -> Unit,
) {
    BottomBar {
        NavItem(R.drawable.ms_today, "Hoje", selected = tab == "today") { select("today") }
        NavItem(R.drawable.ms_calendar_month, "Agenda", selected = tab == "agenda") { select("agenda") }
        NavItem(R.drawable.ms_checklist, "Listas", selected = tab == "lists") { select("lists") }
        NavItem(R.drawable.ms_task_alt, "Tarefas", selected = tab == "tasks") { select("tasks") }
        NavItem(R.drawable.ms_menu, "Mais", selected = tab == "more") { select("more") }
    }
}
