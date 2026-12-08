package lar.app.ui

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import lar.app.HomeState
import lar.app.LarViewModel
import lar.app.R
import lar.app.reminders.FROM_DOCUMENT
import lar.app.reminders.FROM_EVENT
import lar.app.reminders.Firing
import lar.app.ui.kit.BottomBar
import lar.app.ui.kit.NavItem

/** As abas do app. Hoje entra na fatia dela. */
@Composable
fun MainScreen(
    state: HomeState,
    refreshing: Boolean,
    model: LarViewModel,
    leaveButton: @Composable () -> Unit,
) {
    var tab by rememberSaveable { mutableStateOf("lists") }
    // Guarda o que estava aberto em cada aba ao trocar.
    val tabs = rememberSaveableStateHolder()
    // O dia que a tela de uma pessoa pediu para a Agenda abrir.
    var agendaDay by rememberSaveable { mutableStateOf<String?>(null) }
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

    fun showDocument(id: String) {
        document = id
        more = "documents"
        tab = "more"
    }
    val askedDocument by model.openDocument.collectAsStateWithLifecycle()
    LaunchedEffect(askedDocument) {
        askedDocument?.let {
            showDocument(it)
            model.documentOpened()
        }
    }
    AskNotifications(model)

    fun openItem(firing: Firing) {
        if (firing.origin == FROM_DOCUMENT) {
            firing.itemId?.let(::showDocument)
        } else if (firing.origin == FROM_EVENT) {
            agendaDay = firing.itemDate?.toString()
            tab = "agenda"
        } else {
            tab = "tasks"
        }
    }
    Surface(Modifier.fillMaxSize()) {
        Column {
            Box(Modifier.weight(1f).consumeWindowInsets(WindowInsets.navigationBars)) {
                tabs.SaveableStateProvider(tab) {
                    when (tab) {
                        "agenda" ->
                            AgendaScreen(state, refreshing, model, jumpTo = agendaDay, jumped = { agendaDay = null })
                        "lists" -> ListsScreen(state, refreshing, model)
                        "tasks" -> TasksScreen(state, refreshing, model)
                        else -> {
                            BackHandler(enabled = more != null) { more = null }
                            when (more) {
                                "family" ->
                                    FamilyScreen(state, refreshing, model, leaveButton) { date ->
                                        agendaDay = date.toString()
                                        tab = "agenda"
                                    }
                                "reminders" ->
                                    RemindersScreen(state, refreshing, model, ::openItem, ::showDocument)
                                "documents" ->
                                    DocumentsScreen(state, refreshing, model, document) { document = null }
                                "settings" ->
                                    SettingsContent(
                                        state,
                                        rememberAlarmHealth(),
                                        model::fileLimit,
                                        model::birthdayWarnings,
                                    )
                                else -> MoreContent(state.role) { more = it }
                            }
                        }
                    }
                }
            }
            AppBottomBar(tab) {
                // Tocar em "Mais" de novo volta ao menu.
                if (it == "more" && tab == "more") more = null
                tab = it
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
        NavItem(R.drawable.ms_today, "Hoje", soon = true)
        NavItem(R.drawable.ms_calendar_month, "Agenda", selected = tab == "agenda") { select("agenda") }
        NavItem(R.drawable.ms_checklist, "Listas", selected = tab == "lists") { select("lists") }
        NavItem(R.drawable.ms_task_alt, "Tarefas", selected = tab == "tasks") { select("tasks") }
        NavItem(R.drawable.ms_menu, "Mais", selected = tab == "more") { select("more") }
    }
}
