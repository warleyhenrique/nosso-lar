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
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import lar.app.HomeState
import lar.app.R
import lar.app.health.NO_BIRTH_DATE
import lar.app.health.NO_VACCINES
import lar.app.health.VACCINE_NOTE
import lar.app.health.VaccineDraft
import lar.app.health.VaccineFilter
import lar.app.health.VaccineTone
import lar.app.health.brDate
import lar.app.health.dayOf
import lar.app.health.doseChips
import lar.app.health.vaccineDraftOf
import lar.app.health.vaccineGroups
import lar.app.health.vaccineProblem
import lar.app.people.shownName
import lar.app.sync.LocalRow
import lar.app.sync.VACCINATION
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
import java.time.LocalDate

// Carteira de vacinação, F2.3 (docs/modulos/saude.md). Sem tela no Stitch: derivada das de Saúde.

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DoseBadges(
    dose: LocalRow,
    all: List<LocalRow>,
    today: LocalDate,
) {
    val colors = LarTheme.colors
    val scheme = MaterialTheme.colorScheme
    FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.xs)) {
        doseChips(dose, all, today).forEach { chip ->
            Badge(
                chip.text,
                when (chip.tone) {
                    VaccineTone.Success -> colors.successContainer to colors.onSuccessContainer
                    VaccineTone.Warning -> colors.warningContainer to colors.onWarningContainer
                    VaccineTone.Error -> scheme.errorContainer to scheme.onErrorContainer
                    VaccineTone.Info -> scheme.surfaceContainer to scheme.onSurfaceVariant
                },
            )
        }
    }
}

/** A carteira de uma pessoa, agrupada por vacina, com o filtro por situação. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun VaccinesPage(
    state: HomeState,
    person: LocalRow,
    today: LocalDate,
    actions: HealthActions,
    go: (String) -> Unit,
) {
    val name = shownName(person)
    var filter by rememberSaveable(person.id) { mutableStateOf(VaccineFilter.All) }
    val mine = state.vaccinations.filter { it.text("person_id") == person.id }
    HealthColumn {
        LarIconButton(R.drawable.ms_arrow_back, "Voltar", { go("profile:${person.id}") })
        Text("Vacinas de $name", Modifier.heading(), style = MaterialTheme.typography.headlineLarge)
        Banners(state, actions.dismissNotice)
        Muted(VACCINE_NOTE)
        if (person.dayOf("birth_date") == null) Notice(NO_BIRTH_DATE)
        if (mine.isEmpty()) {
            Muted(NO_VACCINES)
        } else {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
                VaccineFilter.entries.forEach { LarFilterChip(it.label, filter == it, { filter = it }) }
            }
            val groups = vaccineGroups(state.vaccinations, person.id, filter, today)
            if (groups.isEmpty()) Muted("Nenhuma dose nesta situação.")
            groups.forEach { (vaccine, doses) ->
                Text(vaccine, style = MaterialTheme.typography.titleMedium)
                LarCard {
                    doses.forEachIndexed { index, dose ->
                        if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                        ListRow(
                            dose.text("dose_label") ?: "Dose",
                            Modifier.clickable(onClickLabel = "Abrir", role = Role.Button) {
                                go("dose:${person.id}:${dose.id}")
                            },
                            support = dose.text("place"),
                            extra = {
                                DoseBadges(dose, mine, today)
                                dose.rejection?.let { Rejection(it) }
                            },
                        )
                    }
                }
            }
        }
        LarButton("Registrar vacina", { go("dose:${person.id}:") }, icon = R.drawable.ms_add)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DayField(
    label: String,
    day: LocalDate?,
    today: LocalDate,
    optional: Boolean,
    change: (LocalDate?) -> Unit,
) {
    var picking by rememberSaveable { mutableStateOf(false) }
    Text(label, style = MaterialTheme.typography.labelLarge)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
        LarButton(
            day?.let(::brDate) ?: "Escolher dia",
            { picking = true },
            variant = LarButtonVariant.Secondary,
            icon = R.drawable.ms_calendar_month,
        )
        if (optional && day != null) LarButton("Tirar", { change(null) }, variant = LarButtonVariant.Ghost)
    }
    if (picking) PickDate(day ?: today, { picking = false }) { change(it) }
}

/** O que vai para a casa: na vacina nova, o que foi preenchido; na que já existe, só o que mudou. */
internal fun vaccineFields(
    personId: String,
    row: LocalRow?,
    draft: VaccineDraft,
): Map<String, JsonElement> {
    val expected = row?.text("calendar_key") != null
    val wanted =
        buildMap {
            put("applied_on", draft.applied?.toString())
            put("place", draft.place.trim().ifEmpty { null })
            put("lot", draft.lot.trim().ifEmpty { null })
            // O nome, o rótulo e a data da dose do calendário são da casa.
            if (!expected) {
                put("vaccine", draft.vaccine.trim())
                put("dose_label", draft.label.trim().ifEmpty { null })
                put("next_due_on", draft.next?.toString())
            }
        }
    val changed =
        wanted
            .filter { (field, value) -> value != row?.text(field) }
            .mapValues { (_, value) -> value?.let(::JsonPrimitive) ?: JsonNull }
    return if (row == null) mapOf("person_id" to JsonPrimitive(personId)) + changed else changed
}

/** "Registrar aplicação", "Editar aplicação" e a vacina avulsa. `row` nulo é a nova. */
@Composable
internal fun DosePage(
    state: HomeState,
    person: LocalRow,
    row: LocalRow?,
    today: LocalDate,
    actions: HealthActions,
    go: (String) -> Unit,
) {
    val expected = row?.text("calendar_key") != null
    val start = remember(row?.id) { vaccineDraftOf(row, today) }
    var vaccine by rememberSaveable { mutableStateOf(start.vaccine) }
    var label by rememberSaveable { mutableStateOf(start.label) }
    var applied by rememberSaveable { mutableStateOf(start.applied?.toString()) }
    var place by rememberSaveable { mutableStateOf(start.place) }
    var lot by rememberSaveable { mutableStateOf(start.lot) }
    var next by rememberSaveable { mutableStateOf(start.next?.toString()) }
    var tried by rememberSaveable { mutableStateOf(false) }
    var deleting by rememberSaveable { mutableStateOf(false) }
    val draft = VaccineDraft(vaccine, label, applied?.let(LocalDate::parse), place, lot, next?.let(LocalDate::parse))
    val problem = vaccineProblem(draft, today)
    val back = { go("vaccines:${person.id}") }
    val capital = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences)
    HealthColumn {
        LarIconButton(R.drawable.ms_arrow_back, "Voltar", back)
        Text(
            when {
                row == null -> "Registrar vacina"
                row.text("applied_on") == null -> "Registrar aplicação"
                else -> "Editar aplicação"
            },
            Modifier.heading(),
            style = MaterialTheme.typography.headlineLarge,
        )
        row?.rejection?.let { Rejection(it) }
        if (expected && row != null) {
            Text(
                listOfNotNull(row.text("vaccine"), row.text("dose_label")).joinToString(" · "),
                style = MaterialTheme.typography.titleMedium,
            )
            DoseBadges(row, state.vaccinations.filter { it.text("person_id") == person.id }, today)
        } else {
            LarTextField(vaccine, { vaccine = it.take(80) }, "Vacina", keyboardOptions = capital)
            LarTextField(label, { label = it.take(40) }, "Dose (opcional)", keyboardOptions = capital)
        }
        DayField("Aplicada em", draft.applied, today, optional = false) { applied = it?.toString() }
        LarTextField(place, { place = it.take(120) }, "Local", keyboardOptions = capital)
        LarTextField(lot, { lot = it.take(60) }, "Lote")
        if (!expected) {
            DayField("Próxima dose em (opcional)", draft.next, today, optional = true) {
                next =
                    it?.toString()
            }
        }
        if (tried && problem != null) Notice(problem)
        Row(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            LarButton("Salvar", {
                if (problem == null) {
                    val fields = vaccineFields(person.id, row, draft)
                    if (fields.isNotEmpty()) actions.save(row?.id ?: uuidV7().toString(), fields, VACCINATION)
                    back()
                } else {
                    tried = true
                }
            })
            LarButton("Cancelar", back, variant = LarButtonVariant.Ghost)
        }
        if (row == null) {
            Muted("Salve a vacina para anexar o comprovante.")
        } else {
            if (expected && row.text("applied_on") != null) {
                LarButton("Desfazer aplicação", {
                    actions.save(row.id, mapOf("applied_on" to JsonNull), VACCINATION)
                    back()
                }, variant = LarButtonVariant.Ghost)
            }
            Text("Comprovante", style = MaterialTheme.typography.titleMedium)
            FilesSection(
                state,
                row.id,
                actions.files,
                { attachment, previous -> go("file:${person.id}:$attachment:dose:${row.id}:$previous") },
                "vaccination",
            )
            if (!expected) LarButton("Apagar vacina", { deleting = true }, variant = LarButtonVariant.Danger)
        }
    }
    if (deleting && row != null) {
        ConfirmDialog(
            title = "Apagar a vacina?",
            text = "O registro, o evento da agenda, o aviso e o comprovante somem. Não dá para desfazer.",
            action = "Apagar",
            onConfirm = {
                actions.delete(VACCINATION, row.id)
                back()
            },
            onDismiss = { deleting = false },
        )
    }
}
