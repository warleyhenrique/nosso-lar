package lar.app.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import lar.app.HomeState
import lar.app.LarViewModel

/** As abas do app. Hoje e Agenda entram nas fatias delas. */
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
    Surface(Modifier.fillMaxSize()) {
        Column {
            Box(Modifier.weight(1f).consumeWindowInsets(WindowInsets.navigationBars)) {
                tabs.SaveableStateProvider(tab) {
                    if (tab == "lists") {
                        ListsScreen(state, refreshing, model)
                    } else {
                        HomeScreen(state, refreshing, model, leaveButton)
                    }
                }
            }
            NavigationBar {
                NavigationBarItem(
                    selected = tab == "lists",
                    onClick = { tab = "lists" },
                    icon = { Text("🛒") },
                    label = { Text("Listas") },
                )
                NavigationBarItem(
                    selected = tab == "more",
                    onClick = { tab = "more" },
                    icon = { Text("☰") },
                    label = { Text("Mais") },
                )
            }
        }
    }
}
