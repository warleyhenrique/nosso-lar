package lar.app.ui

import androidx.annotation.DrawableRes
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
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
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonElement
import lar.app.HomeState
import lar.app.R
import lar.app.agenda.EventDraft
import lar.app.agenda.HOME_ZONE
import lar.app.agenda.clock
import lar.app.agenda.dayTitle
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
import lar.app.ui.kit.FormSheet
import lar.app.ui.kit.FormSheetRow
import lar.app.ui.kit.IconTile
import lar.app.ui.kit.IconTileTone
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonSize
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.kit.LarCard
import lar.app.ui.kit.LarDialog
import lar.app.ui.kit.LarFilterChip
import lar.app.ui.kit.LarTextField
import lar.app.ui.kit.Notice
import lar.app.ui.kit.heading
import lar.app.ui.kit.rememberDiscard
import lar.app.ui.theme.LarIcon
import lar.app.ui.theme.LarModule
import lar.app.ui.theme.LarTheme
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZoneOffset

private val DRAFT = listSaver<EventDraft, String>(save = { it.pack() }, restore = { unpackEventDraft(it) })

/** Qual data ou hora está sendo escolhida. */
private enum class Picking { StartDate, StartTime, EndDate, EndTime }

/** Qual seletor do cartão "Quando" está aberto. */
private enum class EventChoice { Repeat, Warn }

private const val TITLE_EXAMPLE = "Ex.: natação da Clara"

/**
 * "Novo evento" e "Editar evento", numa folha que sobe (ADR 0045, docs/modulos/agenda.md). `before` é como
 * estava ao abrir.
 */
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
    var choosing by rememberSaveable { mutableStateOf<EventChoice?>(null) }
    var details by rememberSaveable { mutableStateOf(opened.location.isNotBlank() || opened.notes.isNotBlank()) }
    var tried by rememberSaveable { mutableStateOf(false) }
    val repeat = rememberRepeatState(opened.repeat)
    val result = draft.copy(repeat = repeat.rule())
    val problem = draftProblem(result)
    val warn = rememberWarnState(own)
    val lead = warn.lead?.let { eventLead(it, draft.allDay) }
    val leads = eventLeadOptions(draft.allDay)
    val usual =
        eventRecipients(state.userId.orEmpty(), draft.participantIds, state.users).filter { it.isNotEmpty() }
    // A repetição vem do seletor, não do rascunho. O voltar chega pela folha.
    val discard =
        rememberDiscard(
            listOf(draft.copy(repeat = null), repeat.snapshot(), warn.lead, warn.chosen),
            close = cancel,
        )

    FormSheet(
        title = title,
        discard = discard,
        close = cancel,
        save = "Salvar",
        onSave = {
            if (problem == null) save(opened, result, Warn(lead, warn.recipients(usual))) else tried = true
        },
        header = {
            IconTile(R.drawable.ms_calendar_month, size = 48.dp, tone = IconTileTone.Module, module = LarModule.Agenda)
            TitleField(draft.title, Modifier.weight(1f)) { draft = draft.copy(title = it.take(120)) }
        },
        // Sem título ainda não é erro: só depois de tentar salvar.
        footer = { if (problem != null && (tried || draft.title.isNotBlank())) Notice(problem) },
    ) {
        TagSelector(state, draft.tagIds, saveTag, deleteTag, showLabel = false) { draft = draft.copy(tagIds = it) }

        Section("Quando")
        LarCard {
            FormSheetRow(
                R.drawable.ms_today,
                "Dia todo",
                Modifier.toggleable(draft.allDay, role = Role.Switch) { draft = draft.copy(allDay = it) },
                module = LarModule.Agenda,
            ) { Switch(draft.allDay, onCheckedChange = null) }
            Divider()
            Moment(R.drawable.ms_calendar_month, "Começa", draft.startDate, draft.startTime, draft.allDay, {
                picking = Picking.StartDate
            }) { picking = Picking.StartTime }
            Divider()
            Moment(R.drawable.ms_schedule, "Termina", draft.endDate, draft.endTime, draft.allDay, {
                picking = Picking.EndDate
            }) { picking = Picking.EndTime }
            if (!draft.allDay && zone != HOME_ZONE) {
                Text(
                    "Horários de São Paulo.",
                    Modifier.padding(horizontal = LarTheme.spacing.md, vertical = LarTheme.spacing.xs),
                    style = MaterialTheme.typography.bodySmall,
                )
            }
            Divider()
            FormSheetRow(
                R.drawable.ms_repeat,
                "Repetição",
                module = LarModule.Agenda,
                onClick = { choosing = if (choosing == EventChoice.Repeat) null else EventChoice.Repeat },
            ) { Value(repeat.rule()?.let(::repeatText) ?: "Não repete") }
            if (choosing == EventChoice.Repeat) {
                Picker { RepeatPicker(repeat, draft.startDate, showLabel = false) {} }
            }
            if (state.userId != null) {
                Divider()
                FormSheetRow(
                    R.drawable.ms_notifications,
                    "Avisar antes",
                    module = LarModule.Agenda,
                    onClick = { choosing = if (choosing == EventChoice.Warn) null else EventChoice.Warn },
                ) { Value(leads.find { it.first == lead }?.second ?: "Não avisar") }
                if (choosing == EventChoice.Warn) {
                    Picker { WarnPicker(state, warn, "Avisar antes", leads, lead, usual, showLabel = false) }
                }
            }
        }

        Section("Quem")
        Row(
            Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
        ) {
            // Ninguém marcado é a família toda (docs/modulos/agenda.md).
            val everyone = draft.participantIds.isEmpty() && draft.groupIds.isEmpty()
            Chooser("Todos", everyone, { draft = draft.copy(participantIds = emptyList(), groupIds = emptyList()) }) {
                EveryoneFace(everyone)
            }
            state.people.sortedBy { !livesHere(it) }.forEach { person ->
                val on = person.id in draft.participantIds
                val name = shownName(person)
                Chooser(name, on, {
                    val ids = draft.participantIds
                    draft = draft.copy(participantIds = if (on) ids - person.id else ids + person.id)
                }) { Avatar(person.text("color"), name.take(1).uppercase(), person.text(PHOTO), 48.dp, chosen = on) }
            }
        }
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

        LarCard {
            FormSheetRow(
                R.drawable.ms_edit,
                "Local e notas (opcional)",
                Modifier.semantics { stateDescription = if (details) "Aberto" else "Fechado" },
                onClick = { details = !details },
            )
            if (details) {
                Picker {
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
                }
            }
        }

        // Dentro da folha, para os calendários abrirem por cima dela.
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
}

/** O título em destaque no alto da folha, com o exemplo enquanto está vazio. */
@Composable
private fun TitleField(
    value: String,
    modifier: Modifier,
    change: (String) -> Unit,
) {
    val style = MaterialTheme.typography.headlineMedium
    BasicTextField(
        value = value,
        onValueChange = change,
        modifier = modifier.semantics { contentDescription = "Título" },
        textStyle = style.copy(color = MaterialTheme.colorScheme.onSurface),
        singleLine = true,
        cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        decorationBox = { field ->
            Box {
                if (value.isEmpty()) {
                    Text(TITLE_EXAMPLE, style = style, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                field()
            }
        },
    )
}

@Composable
private fun Section(text: String) {
    Text(text, Modifier.heading(), style = MaterialTheme.typography.titleMedium)
}

@Composable
private fun Divider() {
    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f))
}

@Composable
private fun Value(text: String) {
    Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

/** O seletor aberto embaixo da linha que o abriu. */
@Composable
private fun Picker(content: @Composable ColumnScope.() -> Unit) {
    Column(
        Modifier.fillMaxWidth().padding(horizontal = LarTheme.spacing.md).padding(bottom = LarTheme.spacing.md),
        verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
        content = content,
    )
}

/** Data e hora, cada uma um toque que abre o seu seletor; no dia todo, só a data. */
@Composable
private fun Moment(
    @DrawableRes icon: Int,
    label: String,
    date: LocalDate,
    time: LocalTime,
    allDay: Boolean,
    pickDate: () -> Unit,
    pickTime: () -> Unit,
) {
    FormSheetRow(icon, label, module = LarModule.Agenda) {
        LarButton(
            dayTitle(date),
            pickDate,
            Modifier.semantics { contentDescription = "$label: ${weekdayName(date)}, ${fullDate(date)}" },
            variant = LarButtonVariant.Ghost,
            size = LarButtonSize.Sm,
        )
        if (!allDay) {
            LarButton(
                clock(time),
                pickTime,
                Modifier.semantics { contentDescription = "$label às ${clock(time)}" },
                variant = LarButtonVariant.Ghost,
                size = LarButtonSize.Sm,
            )
        }
    }
}

/** Um avatar para tocar em "Quem": o escolhido ganha o anel mais grosso e a marca ao lado do nome. */
@Composable
private fun Chooser(
    name: String,
    on: Boolean,
    toggle: () -> Unit,
    face: @Composable () -> Unit,
) {
    Column(
        Modifier.width(72.dp).toggleable(on, role = Role.Checkbox) { toggle() },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.xs),
    ) {
        face()
        // A marca é um ícone, não só a cor.
        val color = if (on) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (on) LarIcon(R.drawable.ms_check, null, Modifier.size(16.dp), color)
            Text(
                name,
                style = MaterialTheme.typography.labelMedium,
                color = color,
                textAlign = TextAlign.Center,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

/** "Todos": a família inteira, no lugar de um rosto. */
@Composable
private fun EveryoneFace(on: Boolean) {
    val scheme = MaterialTheme.colorScheme
    Box(
        Modifier
            .size(48.dp)
            .border(if (on) 48.dp / 14 else 1.dp, if (on) scheme.primary else scheme.outlineVariant, CircleShape)
            .padding(if (on) 48.dp / 10 else 48.dp / 16)
            .background(scheme.surfaceContainer, CircleShape),
        contentAlignment = Alignment.Center,
    ) { LarIcon(R.drawable.ms_group, null, Modifier.size(22.dp), scheme.onSurfaceVariant) }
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
