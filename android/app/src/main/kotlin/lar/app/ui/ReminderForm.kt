package lar.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardCapitalization
import lar.app.HomeState
import lar.app.R
import lar.app.agenda.clock
import lar.app.agenda.fullDate
import lar.app.agenda.weekdayName
import lar.app.people.livesHere
import lar.app.people.shownName
import lar.app.reminders.ManualDraft
import lar.app.reminders.manualProblem
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.kit.LarFilterChip
import lar.app.ui.kit.LarTextField
import lar.app.ui.kit.Notice
import lar.app.ui.kit.heading
import lar.app.ui.kit.rememberDiscard
import lar.app.ui.theme.LarTheme
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime

/** "Novo lembrete" e "Editar lembrete". `before` é como estava; nulo no novo. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ReminderForm(
    state: HomeState,
    before: ManualDraft?,
    start: ManualDraft,
    now: Instant,
    save: (ManualDraft) -> Unit,
    cancel: () -> Unit,
) {
    var title by rememberSaveable { mutableStateOf(start.title) }
    var subject by rememberSaveable { mutableStateOf(start.subjectId) }
    var date by rememberSaveable { mutableStateOf(start.date.toString()) }
    var time by rememberSaveable { mutableStateOf(start.time.toString()) }
    var recipients by rememberSaveable { mutableStateOf(start.recipients.joinToString(",")) }
    var pickingDate by rememberSaveable { mutableStateOf(false) }
    var pickingTime by rememberSaveable { mutableStateOf(false) }
    var tried by rememberSaveable { mutableStateOf(false) }
    val repeat = rememberRepeatState(start.repeat)
    val day = LocalDate.parse(date)
    val hour = LocalTime.parse(time)
    val chosen = recipients.split(",").filter { it.isNotEmpty() }
    val draft = ManualDraft(title, subject, day, hour, repeat.rule(), chosen)
    val problem = manualProblem(before, draft, now)
    val discard =
        rememberDiscard(
            listOf(title, subject, date, time, recipients, repeat.snapshot()),
            back = true,
            close = cancel,
        )

    Column(
        Modifier
            .safeDrawingPadding()
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(LarTheme.spacing.md),
        verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.md),
    ) {
        Text(
            if (before == null) "Novo lembrete" else "Editar lembrete",
            modifier = Modifier.heading(),
            style = MaterialTheme.typography.headlineLarge,
        )
        LarTextField(
            value = title,
            onValueChange = { title = it.take(120) },
            label = "O que lembrar",
            modifier = Modifier.fillMaxWidth(),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        )
        Text("Quando", style = MaterialTheme.typography.labelLarge)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            LarButton(
                "${weekdayName(day)}, ${fullDate(day)}",
                { pickingDate = true },
                variant = LarButtonVariant.Secondary,
                icon = R.drawable.ms_calendar_month,
            )
            LarButton(
                clock(hour),
                { pickingTime = true },
                variant = LarButtonVariant.Secondary,
                icon = R.drawable.ms_schedule,
            )
        }
        RepeatPicker(repeat, day) {}
        Text("Sobre quem", style = MaterialTheme.typography.labelLarge)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            LarFilterChip("Ninguém", subject == null, { subject = null })
            state.people.sortedBy { !livesHere(it) }.forEach { person ->
                LarFilterChip(shownName(person), subject == person.id, { subject = person.id })
            }
        }
        Text("Avisar", style = MaterialTheme.typography.labelLarge)
        RecipientChips(state, chosen) { recipients = it.joinToString(",") }
        // Sem título ainda não é erro: só depois de tentar salvar.
        if (problem != null && (tried || title.isNotBlank())) Notice(problem)
        Row(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            LarButton("Salvar", { if (problem == null) save(draft) else tried = true })
            LarButton("Cancelar", discard.leave, variant = LarButtonVariant.Ghost)
        }
    }

    if (pickingDate) PickDate(day, { pickingDate = false }) { date = it.toString() }
    if (pickingTime) PickTime(hour, { pickingTime = false }) { time = it.toString() }
}
