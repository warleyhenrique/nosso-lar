package lar.app.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardCapitalization
import lar.app.HomeState
import lar.app.R
import lar.app.agenda.fullDate
import lar.app.health.AppointmentDraft
import lar.app.health.EXAM_DONE
import lar.app.health.EXAM_REQUESTED
import lar.app.health.EXAM_RESULT
import lar.app.health.EXAM_SCHEDULED
import lar.app.health.EXAM_STATUSES
import lar.app.health.ExamDraft
import lar.app.health.HOME_ZONE
import lar.app.health.appointmentDraftOf
import lar.app.health.appointmentFields
import lar.app.health.appointmentProblem
import lar.app.health.brDate
import lar.app.health.examDraftOf
import lar.app.health.examFields
import lar.app.health.examGroups
import lar.app.health.examProblem
import lar.app.health.examStatusName
import lar.app.health.noAppointments
import lar.app.health.noExams
import lar.app.health.professionalsOf
import lar.app.health.requestedChip
import lar.app.health.requestedDays
import lar.app.health.splitAppointments
import lar.app.people.shownName
import lar.app.sync.APPOINTMENT
import lar.app.sync.EXAM
import lar.app.sync.LocalRow
import lar.app.sync.uuidV7
import lar.app.ui.kit.Badge
import lar.app.ui.kit.ConfirmDialog
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.kit.LarCard
import lar.app.ui.kit.LarFilterChip
import lar.app.ui.kit.LarIconButton
import lar.app.ui.kit.LarTextField
import lar.app.ui.kit.ListRow
import lar.app.ui.kit.Notice
import lar.app.ui.kit.heading
import lar.app.ui.theme.LarTheme
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime

// Consultas e exames, F2.2 (docs/modulos/saude.md). Sem tela no Stitch: derivadas das de Saúde.

/** "18/06/2027 09:30", na hora de casa. */
private fun when24(at: String?): String {
    val instant = at?.let { runCatching { Instant.parse(it) }.getOrNull() } ?: return ""
    val zoned = instant.atZone(HOME_ZONE)
    return "${brDate(zoned.toLocalDate())} ${"%02d:%02d".format(zoned.hour, zoned.minute)}"
}

/** As duas abas de uma pessoa: "Consultas" (próximas e histórico) e "Exames" (por estado). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun VisitsPage(
    state: HomeState,
    person: LocalRow,
    today: LocalDate,
    tab: String,
    actions: HealthActions,
    go: (String) -> Unit,
) {
    val name = shownName(person)
    val now = remember(today) { Instant.now() }
    HealthColumn {
        LarIconButton(R.drawable.ms_arrow_back, "Voltar", { go("profile:${person.id}") })
        Text("Consultas e exames de $name", Modifier.heading(), style = MaterialTheme.typography.headlineLarge)
        Banners(state, actions.dismissNotice)
        Row(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            LarFilterChip("Consultas", tab != "exams", { go("visits:${person.id}:appointments") })
            LarFilterChip("Exames", tab == "exams", { go("visits:${person.id}:exams") })
        }
        if (tab == "exams") {
            val groups = examGroups(state.exams, person.id)
            if (groups.isEmpty()) Muted(noExams(name))
            groups.forEach { (status, rows) ->
                Text(examStatusName(status), style = MaterialTheme.typography.titleMedium)
                LarCard {
                    rows.forEachIndexed { index, exam ->
                        if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                        val days = requestedDays(exam, today)
                        ListRow(
                            exam.text("name").orEmpty(),
                            Modifier.clickable(onClickLabel = "Abrir", role = Role.Button) {
                                go("exam:${person.id}:${exam.id}")
                            },
                            support = exam.text("scheduled_at")?.let { when24(it) },
                            trailing = { if (days != null) Badge(requestedChip(days)) },
                            extra = { exam.rejection?.let { Rejection(it) } },
                        )
                    }
                }
            }
            LarButton("Novo exame", { go("exam:${person.id}:") }, icon = R.drawable.ms_add)
        } else {
            val split = splitAppointments(state.appointments, person.id, now)
            if (split.upcoming.isEmpty() && split.past.isEmpty()) Muted(noAppointments(name))
            if (split.upcoming.isNotEmpty()) AppointmentGroup("Próximas", split.upcoming, state, person, go)
            if (split.past.isNotEmpty()) AppointmentGroup("Histórico", split.past, state, person, go)
            LarButton("Nova consulta", { go("appt:${person.id}:") }, icon = R.drawable.ms_add)
        }
    }
}

@Composable
private fun AppointmentGroup(
    title: String,
    rows: List<LocalRow>,
    state: HomeState,
    person: LocalRow,
    go: (String) -> Unit,
) {
    Text(title, style = MaterialTheme.typography.titleMedium)
    LarCard {
        rows.forEachIndexed { index, row ->
            if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            val doctor = state.professionals.find { it.id == row.text("professional_id") }
            ListRow(
                when24(row.text("starts_at")),
                Modifier.clickable(onClickLabel = "Abrir", role = Role.Button) { go("appt:${person.id}:${row.id}") },
                support = listOfNotNull(doctor?.text("name"), row.text("reason")).joinToString(" · ").ifEmpty { null },
                extra = { row.rejection?.let { Rejection(it) } },
            )
        }
    }
}

/** Dia e hora, cada um com o seletor do Material. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DayAndHour(
    label: String,
    date: String?,
    time: String,
    today: LocalDate,
    optionalDate: Boolean,
    change: (String?, String) -> Unit,
) {
    var pickingDate by rememberSaveable { mutableStateOf(false) }
    var pickingTime by rememberSaveable { mutableStateOf(false) }
    val day = date?.let(LocalDate::parse)
    Text(label, style = MaterialTheme.typography.labelLarge)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
        LarButton(
            day?.let(::fullDate) ?: "Escolher dia",
            { pickingDate = true },
            variant = LarButtonVariant.Secondary,
            icon = R.drawable.ms_calendar_month,
        )
        LarButton(time, { pickingTime = true }, variant = LarButtonVariant.Secondary)
        if (day != null && optionalDate) LarButton("Tirar", { change(null, time) }, variant = LarButtonVariant.Ghost)
    }
    if (pickingDate) PickDate(day ?: today, { pickingDate = false }) { change(it.toString(), time) }
    if (pickingTime) {
        PickTime(
            LocalTime.parse(time),
            { pickingTime = false },
        ) { change(date, "%02d:%02d".format(it.hour, it.minute)) }
    }
}

private fun parseDay(text: String?): LocalDate? = text?.let { runCatching { LocalDate.parse(it) }.getOrNull() }

/** "Nova consulta" e "Consulta": os dados, os arquivos e "Apagar". `row` nulo é a nova. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun AppointmentPage(
    state: HomeState,
    person: LocalRow,
    row: LocalRow?,
    today: LocalDate,
    actions: HealthActions,
    go: (String) -> Unit,
) {
    val before = remember(row?.id) { row?.let { appointmentDraftOf(it) } }
    val start = before ?: AppointmentDraft(date = today.plusDays(1))
    var doctor by rememberSaveable { mutableStateOf(start.professionalId) }
    var date by rememberSaveable { mutableStateOf(start.date?.toString()) }
    var time by rememberSaveable { mutableStateOf("%02d:%02d".format(start.time?.hour ?: 9, start.time?.minute ?: 0)) }
    var reason by rememberSaveable { mutableStateOf(start.reason) }
    var notes by rememberSaveable { mutableStateOf(start.notes) }
    var tried by rememberSaveable { mutableStateOf(false) }
    var deleting by rememberSaveable { mutableStateOf(false) }
    val draft = AppointmentDraft(doctor, parseDay(date), LocalTime.parse(time), reason, notes)
    val problem = appointmentProblem(draft)
    val back = { go("visits:${person.id}:appointments") }
    HealthColumn {
        LarIconButton(R.drawable.ms_arrow_back, "Voltar", back)
        Text(
            if (row == null) "Nova consulta" else "Consulta",
            Modifier.heading(),
            style = MaterialTheme.typography.headlineLarge,
        )
        row?.rejection?.let { Rejection(it) }
        DayAndHour("Quando", date, time, today, optionalDate = false) { d, t ->
            date = d
            time = t
        }
        Text("Profissional", style = MaterialTheme.typography.labelLarge)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            LarFilterChip("Nenhum", doctor == null, { doctor = null })
            professionalsOf(person.id, state.professionals).forEach {
                LarFilterChip(it.text("name").orEmpty(), doctor == it.id, { doctor = it.id })
            }
        }
        LarTextField(
            value = reason,
            onValueChange = { reason = it.take(200) },
            label = "Motivo",
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        )
        LarTextField(
            value = notes,
            onValueChange = { notes = it.take(4000) },
            label = "Anotações",
            singleLine = false,
            minLines = 3,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        )
        Muted("Consulta futura vira um evento de 60 minutos na agenda, sem o motivo nem as anotações.")
        if (tried && problem != null) Notice(problem)
        Row(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            LarButton("Salvar", {
                if (problem == null) {
                    val fields = appointmentFields(person.id, before, draft)
                    if (fields.isNotEmpty()) actions.save(row?.id ?: uuidV7().toString(), fields, APPOINTMENT)
                    back()
                } else {
                    tried = true
                }
            })
            LarButton("Cancelar", back, variant = LarButtonVariant.Ghost)
        }
        if (row != null) {
            Text("Arquivos", style = MaterialTheme.typography.titleMedium)
            FilesSection(
                state,
                row.id,
                actions.files,
                { attachment, previous -> go("file:${person.id}:$attachment:appt:${row.id}:$previous") },
                "appointment",
            )
            LarButton("Apagar consulta", { deleting = true }, variant = LarButtonVariant.Danger)
        }
    }
    if (deleting && row != null) {
        ConfirmDialog(
            title = "Apagar a consulta?",
            text = "A consulta, o evento da agenda, os lembretes dele e os arquivos somem. Não dá para desfazer.",
            action = "Apagar",
            onConfirm = {
                actions.delete(APPOINTMENT, row.id)
                back()
            },
            onDismiss = { deleting = false },
        )
    }
}

/** "Novo exame" e "Exame": os dados e o resultado. `row` nulo é o novo. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ExamPage(
    state: HomeState,
    person: LocalRow,
    row: LocalRow?,
    today: LocalDate,
    actions: HealthActions,
    go: (String) -> Unit,
) {
    val before = remember(row?.id) { row?.let { examDraftOf(it) } }
    val start = before ?: ExamDraft()
    var name by rememberSaveable { mutableStateOf(start.name) }
    var status by rememberSaveable { mutableStateOf(start.status) }
    var doctor by rememberSaveable { mutableStateOf(start.professionalId) }
    var origin by rememberSaveable { mutableStateOf(start.appointmentId) }
    var date by rememberSaveable { mutableStateOf(start.date?.toString()) }
    var time by rememberSaveable { mutableStateOf("%02d:%02d".format(start.time?.hour ?: 7, start.time?.minute ?: 0)) }
    var lab by rememberSaveable { mutableStateOf(start.lab) }
    var tried by rememberSaveable { mutableStateOf(false) }
    var deleting by rememberSaveable { mutableStateOf(false) }
    val draft =
        ExamDraft(name, status, doctor, origin, parseDay(date), LocalTime.parse(time), start.requestedOn, lab)
    val problem = examProblem(draft)
    val back = { go("visits:${person.id}:exams") }
    HealthColumn {
        LarIconButton(R.drawable.ms_arrow_back, "Voltar", back)
        Text(
            if (row ==
                null
            ) {
                "Novo exame"
            } else {
                "Exame"
            },
            Modifier.heading(),
            style = MaterialTheme.typography.headlineLarge,
        )
        row?.rejection?.let { Rejection(it) }
        LarTextField(
            value = name,
            onValueChange = { name = it.take(120) },
            label = "Nome do exame",
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        )
        Text("Situação", style = MaterialTheme.typography.labelLarge)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            EXAM_STATUSES.forEach { LarFilterChip(examStatusName(it), status == it, { status = it }) }
        }
        if (status != EXAM_REQUESTED) {
            DayAndHour("Quando", date, time, today, optionalDate = status != EXAM_SCHEDULED) { d, t ->
                date = d
                time = t
            }
        }
        Text("Quem pediu", style = MaterialTheme.typography.labelLarge)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            LarFilterChip("Ninguém", doctor == null, { doctor = null })
            professionalsOf(person.id, state.professionals).forEach {
                LarFilterChip(it.text("name").orEmpty(), doctor == it.id, { doctor = it.id })
            }
        }
        val visits = state.appointments.filter { it.text("person_id") == person.id }
        if (visits.isNotEmpty()) {
            Text("Consulta de origem", style = MaterialTheme.typography.labelLarge)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
                LarFilterChip("Nenhuma", origin == null, { origin = null })
                visits.sortedByDescending { it.text("starts_at") }.forEach {
                    LarFilterChip(when24(it.text("starts_at")), origin == it.id, { origin = it.id })
                }
            }
        }
        LarTextField(
            value = lab,
            onValueChange = { lab = it.take(120) },
            label = "Laboratório",
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        )
        if (tried && problem != null) Notice(problem)
        Row(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            LarButton("Salvar", {
                if (problem == null) {
                    val fields = examFields(person.id, before, draft)
                    if (fields.isNotEmpty()) actions.save(row?.id ?: uuidV7().toString(), fields, EXAM)
                    back()
                } else {
                    tried = true
                }
            })
            LarButton("Cancelar", back, variant = LarButtonVariant.Ghost)
        }
        if (row != null) {
            Text("Resultado", style = MaterialTheme.typography.titleMedium)
            FilesSection(
                state,
                row.id,
                actions.files,
                { attachment, previous -> go("file:${person.id}:$attachment:exam:${row.id}:$previous") },
                "exam",
            )
            if (status != EXAM_RESULT &&
                status != EXAM_DONE
            ) {
                Muted("Depois de anexar o resultado, marque “Resultado recebido”.")
            }
            LarButton("Apagar exame", { deleting = true }, variant = LarButtonVariant.Danger)
        }
    }
    if (deleting && row != null) {
        ConfirmDialog(
            title = "Apagar o exame?",
            text = "O exame, o evento da agenda e os arquivos somem. Não dá para desfazer.",
            action = "Apagar",
            onConfirm = {
                actions.delete(EXAM, row.id)
                back()
            },
            onDismiss = { deleting = false },
        )
    }
}
