package lar.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.Role
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import lar.app.HomeState
import lar.app.lists.isChild
import lar.app.people.shownName
import lar.app.reminders.leadMinutes
import lar.app.reminders.recipients
import lar.app.reminders.ringsText
import lar.app.sync.LocalRow
import lar.app.ui.kit.LarFilterChip
import lar.app.ui.theme.LarTheme

/** O que gravar do aviso ao salvar o item. `lead` nulo é "Não avisar". */
internal data class Warn(
    val lead: Int?,
    val recipients: List<String>,
)

/** O que está escolhido em "Avisar". */
internal class WarnState(
    lead: MutableState<Int?>,
    chosen: MutableState<String?>,
) {
    /** Nulo: não avisar. */
    var lead by lead
    var chosen by chosen

    /** Enquanto a pessoa não mexe nos avisados, valem os de partida. */
    fun recipients(usual: List<String>): List<String> = chosen?.split(",")?.filter { it.isNotEmpty() } ?: usual
}

@Composable
internal fun rememberWarnState(existing: LocalRow?): WarnState =
    WarnState(
        lead = rememberSaveable { mutableStateOf(existing?.leadMinutes()) },
        chosen = rememberSaveable { mutableStateOf(existing?.recipients()?.joinToString(",")) },
    )

/** Os usuários que dá para avisar, com o nome de cada um. A criança só avisa a si. */
internal fun warnable(state: HomeState): List<Pair<String, String>> =
    state.users
        .filter { (it.values["active"] as? JsonPrimitive)?.booleanOrNull == true }
        .filter { !isChild(state.role) || it.id == state.userId }
        .map { user ->
            val person = state.people.find { it.id == user.text("person_id") }
            val name = if (user.id == state.userId) "Você" else person?.let(::shownName) ?: "Outra pessoa"
            user.id to name
        }.sortedBy { it.first != state.userId }

/** Quem é avisado, em chips. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun RecipientChips(
    state: HomeState,
    chosen: List<String>,
    /** Só estes dá para avisar; nulo é qualquer um. */
    only: Set<String>? = null,
    change: (List<String>) -> Unit,
) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
        warnable(state).filter { only == null || it.first in only }.forEach { (id, name) ->
            val on = id in chosen
            LarFilterChip(name, on, { change(if (on) chosen - id else chosen + id) }, role = Role.Checkbox)
        }
    }
}

/** "Avisar antes", no evento, e "Avisar", na tarefa. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun WarnPicker(
    state: HomeState,
    warn: WarnState,
    label: String,
    options: List<Pair<Int, String>>,
    /** A escolha já ajustada ao tipo do item. */
    lead: Int?,
    usual: List<String>,
    /** Na folha, o nome já está na linha que abre o seletor. */
    showLabel: Boolean = true,
) {
    if (showLabel) Text(label, style = MaterialTheme.typography.labelLarge)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
        LarFilterChip("Não avisar", lead == null, { warn.lead = null })
        options.forEach { (minutes, text) -> LarFilterChip(text, lead == minutes, { warn.lead = minutes }) }
    }
    if (lead == null) return
    val recipients = warn.recipients(usual)
    Muted(ringsText(recipients, state.userId, state.users, state.people))
    RecipientChips(state, recipients) { warn.chosen = it.joinToString(",") }
}
