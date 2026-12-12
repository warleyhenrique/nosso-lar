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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TimeInput
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonElement
import lar.app.HomeState
import lar.app.R
import lar.app.agenda.EventDraft
import lar.app.agenda.HOME_ZONE
import lar.app.agenda.clock
import lar.app.agenda.draftProblem
import lar.app.agenda.fullDate
import lar.app.agenda.pack
import lar.app.agenda.unpackEventDraft
import lar.app.agenda.weekdayName
import lar.app.files.PHOTO
import lar.app.people.ids
import lar.app.people.livesHere
import lar.app.people.shownName
import lar.app.reminders.eventLead
import lar.app.reminders.eventLeadOptions
import lar.app.reminders.eventRecipients
import lar.app.sync.LocalRow
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.kit.LarCheckbox
import lar.app.ui.kit.LarDialog
import lar.app.ui.kit.LarFilterChip
import lar.app.ui.kit.LarTextField
import lar.app.ui.kit.Notice
import lar.app.ui.kit.heading
import lar.app.ui.kit.rememberDiscard
import lar.app.ui.theme.LarIcon
import lar.app.ui.theme.LarTheme
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZoneOffset

private val DRAFT = listSaver<EventDraft, String>(save = { it.pack() }, restore = { unpackEventDraft(it) })

/** Qual data ou hora está sendo escolhida. */
private enum class Picking { StartDate, StartTime, EndDate, EndTime }

/** "Novo evento" e "Editar evento". `before` é como estava ao abrir. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun EventForm(
    state: HomeState,
    title: String,
    before: EventDraft,
    zone: ZoneId,
    saveTag: (String?, Map<String, JsonElement>, String) -> Unit,
    deleteTag: (String, String) -> Unit,
    save: (EventDraft, EventDraft, Warn) -> Unit,
    cancel: () -> Unit,
    /** O aviso que este usuário já tem para o evento. */
    own: LocalRow? = null,
) {
    // Guardado ao abrir: refeito depois de um sync, o que a pessoa não mexeu contaria como mudança.
    val opened = rememberSaveable(saver = DRAFT) { before }
    var draft by rememberSaveable(stateSaver = DRAFT) { mutableStateOf(opened) }
    var picking by rememberSaveable { mutableStateOf<Picking?>(null) }
    var tried by rememberSaveable { mutableStateOf(false) }
    val repeat = rememberRepeatState(opened.repeat)
    val result = draft.copy(repeat = repeat.rule())
    val problem = draftProblem(result)
    val warn = rememberWarnState(own)
    val lead = warn.lead?.let { eventLead(it, draft.allDay) }
    val usual =
        eventRecipients(state.userId.orEmpty(), draft.participantIds, state.users).filter { it.isNotEmpty() }
    // A repetição vem do seletor, não do rascunho.
    val discard =
        rememberDiscard(
            listOf(draft.copy(repeat = null), repeat.snapshot(), warn.lead, warn.chosen),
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
        Text(title, Modifier.heading(), style = MaterialTheme.typography.headlineLarge)
        LarTextField(
            value = draft.title,
            onValueChange = { draft = draft.copy(title = it.take(120)) },
            label = "Título",
            modifier = Modifier.fillMaxWidth(),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        )
        Row(
            Modifier.toggleable(draft.allDay, role = Role.Checkbox) { draft = draft.copy(allDay = it) },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            LarCheckbox(draft.allDay, null)
            Text("Dia todo")
        }
        Moment("Começa", draft.startDate, draft.startTime.takeUnless { draft.allDay }, {
            picking = Picking.StartDate
        }) { picking = Picking.StartTime }
        Moment("Termina", draft.endDate, draft.endTime.takeUnless { draft.allDay }, {
            picking = Picking.EndDate
        }) { picking = Picking.EndTime }
        if (!draft.allDay && zone != HOME_ZONE) {
            Text("Horários de São Paulo.", style = MaterialTheme.typography.bodySmall)
        }
        RepeatPicker(repeat, draft.startDate) {}

        Text("Quem participa", style = MaterialTheme.typography.labelLarge)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            state.people.sortedBy { !livesHere(it) }.forEach { person ->
                val on = person.id in draft.participantIds
                val name = shownName(person)
                Column(
                    Modifier
                        .width(72.dp)
                        .toggleable(on, role = Role.Checkbox) {
                            val ids = draft.participantIds
                            draft = draft.copy(participantIds = if (on) ids - person.id else ids + person.id)
                        },
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Avatar(person.text("color"), name.take(1).uppercase(), person.text(PHOTO), 48.dp)
                    // A marca é um ícone, não só a cor.
                    val color =
                        if (on) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (on) LarIcon(R.drawable.ms_check, null, Modifier.size(16.dp), color)
                        Text(
                            name,
                            style = MaterialTheme.typography.labelMedium,
                            color = color,
                            textAlign = TextAlign.Center,
                        )
                    }
                }
            }
        }
        Text(
            "Ninguém marcado é a família toda.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (state.groups.isNotEmpty()) {
            Text("Grupos", style = MaterialTheme.typography.labelLarge)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
                state.groups.forEach { group ->
                    val on = group.id in draft.groupIds
                    LarFilterChip(group.text("name").orEmpty(), on, {
                        // Escolher um grupo põe as pessoas dele e guarda o grupo.
                        val members = group.ids("member_person_ids")
                        draft =
                            draft.copy(
                                groupIds = if (on) draft.groupIds - group.id else draft.groupIds + group.id,
                                participantIds =
                                    if (on) draft.participantIds else (draft.participantIds + members).distinct(),
                            )
                    }, role = Role.Checkbox)
                }
            }
        }
        TagSelector(state, draft.tagIds, saveTag, deleteTag) { draft = draft.copy(tagIds = it) }
        LarTextField(
            value = draft.location,
            onValueChange = { draft = draft.copy(location = it.take(200)) },
            label = "Local",
            modifier = Modifier.fillMaxWidth(),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        )
        LarTextField(
            value = draft.notes,
            onValueChange = { draft = draft.copy(notes = it.take(4000)) },
            label = "Notas",
            modifier = Modifier.fillMaxWidth(),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            singleLine = false,
            minLines = 3,
        )
        if (state.userId != null) {
            WarnPicker(state, warn, "Avisar antes", eventLeadOptions(draft.allDay), lead, usual)
        }
        // Sem título ainda não é erro: só depois de tentar salvar.
        if (problem != null && (tried || draft.title.isNotBlank())) Notice(problem)
        Row(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            LarButton("Salvar", {
                if (problem == null) save(opened, result, Warn(lead, warn.recipients(usual))) else tried = true
            })
            LarButton("Cancelar", discard.leave, variant = LarButtonVariant.Ghost)
        }
    }

    when (picking) {
        Picking.StartDate ->
            PickDate(draft.startDate, { picking = null }) { draft = draft.moveStart(date = it) }
        Picking.EndDate -> PickDate(draft.endDate, { picking = null }) { draft = draft.copy(endDate = it) }
        Picking.StartTime ->
            PickTime(draft.startTime, { picking = null }) { draft = draft.moveStart(time = it) }
        Picking.EndTime -> PickTime(draft.endTime, { picking = null }) { draft = draft.copy(endTime = it) }
        null -> Unit
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Moment(
    label: String,
    date: LocalDate,
    time: LocalTime?,
    pickDate: () -> Unit,
    pickTime: () -> Unit,
) {
    Text(label, style = MaterialTheme.typography.labelLarge)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
        LarButton(
            "${weekdayName(date)}, ${fullDate(date)}",
            pickDate,
            variant = LarButtonVariant.Secondary,
            icon = R.drawable.ms_calendar_month,
        )
        if (time != null) {
            LarButton(clock(time), pickTime, variant = LarButtonVariant.Secondary, icon = R.drawable.ms_schedule)
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun PickDate(
    start: LocalDate,
    close: () -> Unit,
    chosen: (LocalDate) -> Unit,
) {
    // O calendário do Material conta os dias em UTC.
    val picker =
        rememberDatePickerState(
            initialSelectedDateMillis = start.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli(),
        )
    DatePickerDialog(
        onDismissRequest = close,
        confirmButton = {
            LarButton("Escolher", {
                picker.selectedDateMillis?.let {
                    chosen(Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate())
                }
                close()
            })
        },
        dismissButton = { LarButton("Cancelar", close, variant = LarButtonVariant.Ghost) },
    ) { DatePicker(picker) }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun PickTime(
    start: LocalTime,
    close: () -> Unit,
    chosen: (LocalTime) -> Unit,
) {
    val picker = rememberTimePickerState(start.hour, start.minute, is24Hour = true)
    LarDialog(
        title = "Hora",
        onDismiss = close,
        confirm = {
            LarButton("Escolher", {
                chosen(LocalTime.of(picker.hour, picker.minute))
                close()
            })
        },
        dismiss = { LarButton("Cancelar", close, variant = LarButtonVariant.Ghost) },
    ) { TimeInput(picker) }
}
