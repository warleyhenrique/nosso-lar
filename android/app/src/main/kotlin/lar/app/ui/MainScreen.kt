package lar.app.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import lar.app.HomeState
import lar.app.LarViewModel
import lar.app.R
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
    Surface(Modifier.fillMaxSize()) {
        Column {
            Box(Modifier.weight(1f).consumeWindowInsets(WindowInsets.navigationBars)) {
                tabs.SaveableStateProvider(tab) {
                    when (tab) {
                        "agenda" ->
                            AgendaScreen(state, refreshing, model, jumpTo = agendaDay, jumped = { agendaDay = null })
                        "lists" -> ListsScreen(state, refreshing, model)
                        "tasks" -> TasksScreen(state, refreshing, model)
                        else ->
                            FamilyScreen(state, refreshing, model, leaveButton) { date ->
                                agendaDay = date.toString()
                                tab = "agenda"
                            }
                    }
                }
            }
            AppBottomBar(tab) { tab = it }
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
