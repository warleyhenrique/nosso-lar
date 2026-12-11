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
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonPrimitive
import lar.app.HomeState
import lar.app.R
import lar.app.agenda.Operation
import lar.app.agenda.instantOf
import lar.app.health.DoseState
import lar.app.health.HOME_ZONE
import lar.app.health.MISSED
import lar.app.health.MedicationDraft
import lar.app.health.NO_DOSES
import lar.app.health.NO_ENDED
import lar.app.health.NO_MEDICATIONS
import lar.app.health.SKIPPED
import lar.app.health.TAKEN
import lar.app.health.asNeeded
import lar.app.health.brDate
import lar.app.health.canMark
import lar.app.health.clock
import lar.app.health.continuous
import lar.app.health.dayOf
import lar.app.health.doseFields
import lar.app.health.doseKey
import lar.app.health.doseSituation
import lar.app.health.doubleText
import lar.app.health.draftOfMedication
import lar.app.health.endFields
import lar.app.health.healthId
import lar.app.health.intervalWarning
import lar.app.health.isOver
import lar.app.health.lastTaken
import lar.app.health.medicationChanges
import lar.app.health.medicationFields
import lar.app.health.medicationMoments
import lar.app.health.medicationProblem
import lar.app.health.medicationRecipients
import lar.app.health.medicationTitle
import lar.app.health.minInterval
import lar.app.health.professionalsOf
import lar.app.health.takenAt
import lar.app.health.times
import lar.app.people.idList
import lar.app.people.shownName
import lar.app.reminders.DONE
import lar.app.reminders.FROM_MEDICATION
import lar.app.reminders.ackFields
import lar.app.reminders.recipients
import lar.app.sync.DOSE
import lar.app.sync.LocalRow
import lar.app.sync.MEDICATION
import lar.app.sync.REMINDER
import lar.app.sync.REMINDER_ACK
import lar.app.sync.uuidV7
import lar.app.ui.kit.Badge
import lar.app.ui.kit.ConfirmDialog
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonSize
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.kit.LarCard
import lar.app.ui.kit.LarDialog
import lar.app.ui.kit.LarFilterChip
import lar.app.ui.kit.LarIconButton
import lar.app.ui.kit.LarTextField
import lar.app.ui.kit.ListRow
import lar.app.ui.kit.Notice
import lar.app.ui.kit.heading
import lar.app.ui.theme.LarTheme
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId

// Remédios e doses, F2.4 (docs/modulos/saude.md). Sem tela no Stitch: derivada das de Saúde.

private const val MINUTE = 60_000L
private const val HISTORY_DAYS = 30L
private const val MAX_TIMES = 12

/** O relógio da tela: a dose vira "esquecida" sem a pessoa sair e voltar. */
@Composable
private fun rememberNow(fixed: Instant?): Instant {
    val now by produceState(fixed ?: Instant.now()) {
        while (fixed == null) {
            value = Instant.now()
            delay(MINUTE)
        }
    }
    return now
}

private fun scheduleText(medication: LocalRow): String =
    if (medication.asNeeded()) {
        val hours = medication.minInterval()
        "Se precisar" + if (hours != null) ", de $hours em $hours horas" else ""
    } else {
        medication.times().joinToString(", ")
    }

private fun periodText(medication: LocalRow): String {
    val start = medication.dayOf("starts_on")?.let(::brDate).orEmpty()
    return if (medication.continuous()) {
        "Desde $start, uso contínuo"
    } else {
        "De $start a ${medication.dayOf("ends_on")?.let(::brDate).orEmpty()}"
    }
}

private fun nextText(
    medication: LocalRow,
    now: Instant,
    zone: ZoneId,
): String? {
    if (medication.text("ended_at") != null) return null
    val next =
        medicationMoments(medication, now, now.plus(Duration.ofDays(8)), zone).firstOrNull { it.at > now }
            ?: return null
    val day = next.at.atZone(zone).toLocalDate()
    val today = now.atZone(zone).toLocalDate()
    val whenText =
        when (day) {
            today -> "hoje"
            today.plusDays(1) -> "amanhã"
            else -> brDate(day)
        }
    return "próxima: $whenText às ${clock(next.at, zone)}"
}

private fun nameOf(
    state: HomeState,
    userId: String?,
): String {
    // Gravada neste celular e ainda sem voltar da casa.
    if (userId == null || userId == state.userId) return "Você"
    val personId = state.users.find { it.id == userId }?.text("person_id")
    return state.people.find { it.id == personId }?.let(::shownName) ?: "Outra pessoa"
}

private fun medicationReminder(
    state: HomeState,
    medicationId: String,
): LocalRow? = state.reminders.find { it.text("origin") == FROM_MEDICATION && it.text("linked_id") == medicationId }

/** "Tomei" leva a dose e a marca que para o alarme dos outros; "Não tomou", só a dose. */
internal fun doseOperations(
    medicationId: String,
    key: Instant?,
    status: String,
    userId: String,
    now: Instant,
): List<Operation> {
    val dose = Operation(DOSE, uuidV7().toString(), doseFields(medicationId, key, status, now))
    if (key == null || status != TAKEN) return listOf(dose)
    val reminderId = healthId("medication_reminder", medicationId)
    val ack = ackFields(reminderId, key, DONE, userId, now)
    return listOf(dose, Operation(REMINDER_ACK, uuidV7().toString(), ack))
}

/** O remédio sobe antes do lembrete e das doses: a fila vai na ordem em que foi gravada. */
internal fun medicationOperations(
    personId: String,
    row: LocalRow?,
    before: MedicationDraft,
    draft: MedicationDraft,
): List<Operation> {
    val id = row?.id ?: uuidV7().toString()
    val fields = if (row == null) medicationFields(personId, draft) else medicationChanges(before, draft)
    val medication = if (fields.isEmpty()) null else Operation(MEDICATION, id, fields)
    val same = row != null && before.recipients.toSet() == draft.recipients.toSet()
    val reminderId = healthId("medication_reminder", id)
    val reminder =
        when {
            same -> null
            row == null ->
                mapOf(
                    "origin" to JsonPrimitive(FROM_MEDICATION),
                    "linked_kind" to JsonPrimitive(FROM_MEDICATION),
                    "linked_id" to JsonPrimitive(id),
                    "lead_minutes" to JsonPrimitive(0),
                    "subject_person_id" to JsonPrimitive(personId),
                    "recipient_user_ids" to idList(draft.recipients),
                )
            else -> mapOf("recipient_user_ids" to idList(draft.recipients))
        }?.let { Operation(REMINDER, reminderId, it) }
    return listOfNotNull(medication, reminder)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun MedicationsPage(
    state: HomeState,
    person: LocalRow,
    actions: HealthActions,
    go: (String) -> Unit,
    fixedNow: Instant? = null,
) {
    val now = rememberNow(fixedNow)
    val zone = ZoneId.systemDefault()
    val today = now.atZone(HOME_ZONE).toLocalDate()
    var ended by rememberSaveable(person.id) { mutableStateOf(false) }
    val mine = state.medications.filter { it.text("person_id") == person.id }
    val shown = mine.filter { isOver(it, today) == ended }
    HealthColumn {
        LarIconButton(R.drawable.ms_arrow_back, "Voltar", { go("profile:${person.id}") })
        Text("Remédios de ${shownName(person)}", Modifier.heading(), style = MaterialTheme.typography.headlineLarge)
        Banners(state, actions.dismissNotice)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            LarFilterChip("Em uso", !ended, { ended = false })
            LarFilterChip("Encerrados", ended, { ended = true })
        }
        if (shown.isEmpty()) {
            Muted(if (ended) NO_ENDED else NO_MEDICATIONS)
        } else {
            LarCard {
                shown.forEachIndexed { index, medication ->
                    if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    val next = if (ended) null else nextText(medication, now, zone)
                    ListRow(
                        medicationTitle(medication),
                        Modifier.clickable(onClickLabel = "Abrir", role = Role.Button) {
                            go("med:${person.id}:${medication.id}")
                        },
                        support = scheduleText(medication),
                        extra = {
                            next?.let {
                                Badge(
                                    it,
                                    MaterialTheme.colorScheme.surfaceContainer to
                                        MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            medication.rejection?.let { Rejection(it) }
                        },
                    )
                }
            }
        }
        LarButton("Registrar remédio", { go("medform:${person.id}:") }, icon = R.drawable.ms_add)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun MedicationPage(
    state: HomeState,
    person: LocalRow,
    medication: LocalRow,
    actions: HealthActions,
    go: (String) -> Unit,
    fixedNow: Instant? = null,
) {
    val now = rememberNow(fixedNow)
    val today = now.atZone(HOME_ZONE).toLocalDate()
    val back = { go("meds:${person.id}") }
    var removing by rememberSaveable { mutableStateOf(false) }
    var ending by rememberSaveable { mutableStateOf(false) }
    var early by rememberSaveable { mutableStateOf<String?>(null) }
    var erasing by rememberSaveable { mutableStateOf<String?>(null) }
    val doses = state.doses.filter { it.text("medication_id") == medication.id }
    val reminder = medicationReminder(state, medication.id)
    val over = isOver(medication, today)
    val userId = state.userId.orEmpty()
    val mark: (Instant?, String) -> Unit = { key, status ->
        actions.saveAll(doseOperations(medication.id, key, status, userId, Instant.now()))
    }
    HealthColumn {
        LarIconButton(R.drawable.ms_arrow_back, "Voltar", back)
        Text(medication.text("name").orEmpty(), Modifier.heading(), style = MaterialTheme.typography.headlineLarge)
        Banners(state, actions.dismissNotice)
        medication.rejection?.let { Rejection(it) }
        LarCard {
            ListRow(medication.text("dose") ?: "—", support = "Dose")
            ListRow(scheduleText(medication), support = "Horários")
            ListRow(periodText(medication), support = "Período")
            val professional = state.professionals.find { it.id == medication.text("prescribed_by_id") }
            ListRow(professional?.text("name") ?: "—", support = "Quem receitou")
            val warned = reminder?.recipients().orEmpty().joinToString(", ") { nameOf(state, it) }
            ListRow(warned.ifEmpty { "—" }, support = "Avisados")
        }
        if (medication.asNeeded() && !over) {
            LarButton("Dei uma dose agora", {
                val warning = intervalWarning(medication, doses, Instant.now())
                if (warning == null) mark(null, TAKEN) else early = warning
            })
            lastTaken(doses, medication.id)?.takenAt()?.let {
                val day = it.atZone(HOME_ZONE).toLocalDate()
                Muted("Última: ${brDate(day)} às ${clock(it)}")
            }
        }
        val todays =
            medicationMoments(
                medication,
                instantOf(today, LocalTime.MIDNIGHT, HOME_ZONE),
                instantOf(today, LocalTime.MAX, HOME_ZONE),
                HOME_ZONE,
            ).filter { it.date == today }
        if (todays.isNotEmpty()) {
            Text("Doses de hoje", style = MaterialTheme.typography.titleMedium)
            LarCard {
                todays.forEachIndexed { index, moment ->
                    if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    val situation = doseSituation(doses, state.acks, medication.id, reminder?.id, moment.key, now)
                    val time = clock(moment.key)
                    val open =
                        (situation.state == DoseState.Open || situation.state == DoseState.Missed) &&
                            canMark(moment.key, now)
                    val first = situation.taken.firstOrNull()
                    val said =
                        when (situation.state) {
                            DoseState.Taken -> {
                                val at = first?.takenAt()?.let { clock(it) }.orEmpty()
                                "Tomada às $at por ${nameOf(state, first?.text("by_user_id"))}"
                            }
                            DoseState.Skipped -> "Não tomou"
                            DoseState.Done -> "Feita"
                            DoseState.Missed -> "Dose das $time esquecida"
                            DoseState.Open -> "Por tomar"
                        }
                    val double = doubleText(moment.key, situation.taken) { nameOf(state, it) }
                    ListRow(
                        time,
                        extra = {
                            val scheme = MaterialTheme.colorScheme
                            val colors = LarTheme.colors
                            Badge(
                                said,
                                when (situation.state) {
                                    DoseState.Missed -> scheme.errorContainer to scheme.onErrorContainer
                                    DoseState.Open -> colors.warningContainer to colors.onWarningContainer
                                    DoseState.Skipped -> scheme.surfaceContainer to scheme.onSurfaceVariant
                                    else -> colors.successContainer to colors.onSuccessContainer
                                },
                            )
                            if (double.isNotEmpty()) Notice(double)
                            if (open) {
                                FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
                                    LarButton("Tomei", { mark(moment.key, TAKEN) }, size = LarButtonSize.Sm)
                                    LarButton(
                                        "Não tomou",
                                        { mark(moment.key, SKIPPED) },
                                        variant = LarButtonVariant.Ghost,
                                        size = LarButtonSize.Sm,
                                    )
                                }
                            }
                        },
                    )
                }
            }
        }
        Text("Histórico", style = MaterialTheme.typography.titleMedium)
        val since = today.minusDays(HISTORY_DAYS)
        val days =
            doses
                .sortedByDescending { it.takenAt() ?: Instant.MIN }
                .groupBy { (it.doseKey() ?: it.takenAt() ?: now).atZone(HOME_ZONE).toLocalDate() }
                .filterKeys { it >= since }
                .toSortedMap(compareByDescending<LocalDate> { it })
        if (days.isEmpty()) Muted(NO_DOSES)
        days.forEach { (day, list) ->
            Text(brDate(day), style = MaterialTheme.typography.labelLarge)
            LarCard {
                list.forEach { dose ->
                    val slot = dose.doseKey()?.let { "${clock(it)} · " }.orEmpty()
                    val by = nameOf(state, dose.text("by_user_id"))
                    val said =
                        when (dose.text("status")) {
                            MISSED -> "Esquecida"
                            SKIPPED -> "Não tomou ($by)"
                            else -> "Tomada às ${dose.takenAt()?.let { clock(it) }.orEmpty()} por $by"
                        }
                    ListRow(
                        slot + said,
                        extra = { dose.rejection?.let { Rejection(it) } },
                        trailing = {
                            LarIconButton(R.drawable.ms_delete, "Apagar registro", { erasing = dose.id })
                        },
                    )
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            LarButton("Editar", { go("medform:${person.id}:${medication.id}") }, icon = R.drawable.ms_edit)
            if (!over) LarButton("Encerrar", { ending = true }, variant = LarButtonVariant.Secondary)
        }
        LarButton("Apagar remédio", { removing = true }, variant = LarButtonVariant.Danger)
    }
    val end = {
        actions.saveAll(listOf(Operation(MEDICATION, medication.id, endFields(Instant.now()))))
        ending = false
        removing = false
    }
    early?.let { warning ->
        LarDialog(
            title = "Dar outra dose agora?",
            onDismiss = { early = null },
            confirm = {
                LarButton("Dei mesmo assim", {
                    mark(null, TAKEN)
                    early = null
                })
            },
            dismiss = { LarButton("Cancelar", { early = null }, variant = LarButtonVariant.Ghost) },
        ) { Text(warning) }
    }
    if (ending) {
        LarDialog(
            title = "Encerrar este remédio?",
            onDismiss = { ending = false },
            confirm = { LarButton("Encerrar", end) },
            dismiss = { LarButton("Cancelar", { ending = false }, variant = LarButtonVariant.Ghost) },
        ) { Text("Os próximos horários deixam de tocar. O histórico fica.") }
    }
    if (removing) {
        LarDialog(
            title = "Apagar o remédio?",
            onDismiss = { removing = false },
            confirm = { if (!over) LarButton("Encerrar", end) },
            dismiss = { LarButton("Cancelar", { removing = false }, variant = LarButtonVariant.Ghost) },
            delete = {
                LarButton("Apagar", {
                    actions.delete(MEDICATION, medication.id)
                    removing = false
                    back()
                }, variant = LarButtonVariant.Danger)
            },
        ) {
            val lost =
                when (doses.size) {
                    0 -> ""
                    1 -> "Apaga também 1 dose registrada. "
                    else -> "Apaga também as ${doses.size} doses registradas. "
                }
            Text(lost + "Para guardar o histórico, use Encerrar.")
        }
    }
    erasing?.let { id ->
        ConfirmDialog(
            title = "Apagar o registro?",
            text = "O registro some do histórico. O alarme que já parou não volta a tocar.",
            action = "Apagar",
            onConfirm = {
                actions.delete(DOSE, id)
                erasing = null
            },
            onDismiss = { erasing = null },
        )
    }
}

/** `row` nulo é o remédio novo. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun MedicationFormPage(
    state: HomeState,
    person: LocalRow,
    row: LocalRow?,
    today: LocalDate,
    actions: HealthActions,
    go: (String) -> Unit,
) {
    val allowed = remember(person, state.users) { medicationRecipients(person, state.users, state.userId) }
    val start =
        remember(row?.id) {
            val warned = row?.let { medicationReminder(state, it.id)?.recipients() }
            draftOfMedication(row, today, warned ?: allowed)
        }
    var name by rememberSaveable { mutableStateOf(start.name) }
    var dose by rememberSaveable { mutableStateOf(start.dose) }
    // Os horários em texto, separados por vírgula: sobrevivem ao giro da tela.
    var times by rememberSaveable { mutableStateOf(start.times.joinToString(",")) }
    var asNeeded by rememberSaveable { mutableStateOf(start.asNeeded) }
    var interval by rememberSaveable { mutableStateOf(start.interval) }
    var startsOn by rememberSaveable { mutableStateOf(start.startsOn?.toString()) }
    var endsOn by rememberSaveable { mutableStateOf(start.endsOn?.toString()) }
    var continuous by rememberSaveable { mutableStateOf(start.continuous) }
    var prescribedBy by rememberSaveable { mutableStateOf(start.prescribedBy) }
    var warned by rememberSaveable { mutableStateOf(start.recipients.joinToString(",")) }
    var tried by rememberSaveable { mutableStateOf(false) }
    // Qual horário o relógio está escolhendo.
    var picking by rememberSaveable { mutableStateOf<Int?>(null) }
    val list = times.split(',')
    val draft =
        MedicationDraft(
            name = name,
            dose = dose,
            times = list,
            asNeeded = asNeeded,
            interval = interval,
            startsOn = startsOn?.let(LocalDate::parse),
            endsOn = endsOn?.let(LocalDate::parse),
            continuous = continuous,
            prescribedBy = prescribedBy,
            recipients = warned.split(',').filter { it.isNotEmpty() && it in allowed },
        )
    val problem = medicationProblem(draft)
    val back = { go(if (row == null) "meds:${person.id}" else "med:${person.id}:${row.id}") }
    val capital = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences)
    HealthColumn {
        LarIconButton(R.drawable.ms_arrow_back, "Voltar", back)
        Text(
            if (row == null) "Registrar remédio" else "Editar remédio",
            Modifier.heading(),
            style = MaterialTheme.typography.headlineLarge,
        )
        row?.rejection?.let { Rejection(it) }
        LarTextField(name, { name = it.take(60) }, "Remédio", keyboardOptions = capital)
        LarTextField(dose, { dose = it.take(60) }, "Dose (opcional), como na receita")
        LarFilterChip("Se precisar", asNeeded, { asNeeded = !asNeeded }, role = Role.Checkbox)
        if (asNeeded) {
            LarTextField(
                interval,
                { interval = it.filter(Char::isDigit).take(2) },
                "Intervalo mínimo em horas (opcional)",
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
            )
        } else {
            Text("Horários", style = MaterialTheme.typography.labelLarge)
            list.forEachIndexed { index, time ->
                Row(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
                    LarButton(
                        time.ifEmpty { "Escolher hora" },
                        { picking = index },
                        variant = LarButtonVariant.Secondary,
                        icon = R.drawable.ms_schedule,
                    )
                    if (list.size > 1) {
                        LarButton(
                            "Tirar",
                            { times = list.filterIndexed { at, _ -> at != index }.joinToString(",") },
                            variant = LarButtonVariant.Ghost,
                        )
                    }
                }
            }
            if (list.size < MAX_TIMES) {
                LarButton(
                    "Outro horário",
                    { times = "$times," },
                    variant = LarButtonVariant.Ghost,
                    icon = R.drawable.ms_add,
                )
            }
        }
        DateField("Começa em", startsOn, today) { startsOn = it }
        if (!continuous) DateField("Termina em", endsOn, today) { endsOn = it }
        LarFilterChip("Uso contínuo", continuous, { continuous = !continuous }, role = Role.Checkbox)
        val professionals = professionalsOf(person.id, state.professionals)
        if (professionals.isNotEmpty()) {
            Text("Quem receitou (opcional)", style = MaterialTheme.typography.labelLarge)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
                professionals.forEach { one ->
                    val on = prescribedBy == one.id
                    LarFilterChip(
                        one.text("name").orEmpty(),
                        on,
                        { prescribedBy = if (on) null else one.id },
                        role = Role.Checkbox,
                    )
                }
            }
        }
        Text("Avisados", style = MaterialTheme.typography.labelLarge)
        RecipientChips(state, draft.recipients, allowed.toSet()) { warned = it.joinToString(",") }
        if (tried && problem != null) Notice(problem)
        Row(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            LarButton("Salvar", {
                if (problem == null) {
                    val operations = medicationOperations(person.id, row, start, draft)
                    if (operations.isNotEmpty()) actions.saveAll(operations)
                    back()
                } else {
                    tried = true
                }
            })
            LarButton("Cancelar", back, variant = LarButtonVariant.Ghost)
        }
    }
    picking?.let { index ->
        val current =
            list.getOrNull(index)?.let { runCatching { LocalTime.parse(it) }.getOrNull() } ?: LocalTime.of(8, 0)
        PickTime(current, { picking = null }) { chosen ->
            times = list.mapIndexed { at, time -> if (at == index) chosen.toString() else time }.joinToString(",")
        }
    }
}
