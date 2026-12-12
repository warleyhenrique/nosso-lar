package lar.app.health

import lar.app.people.shownName
import lar.app.sync.LocalRow
import java.time.LocalDate
import java.time.temporal.ChronoUnit

// Carteira de vacinação, F2.3 (docs/modulos/saude.md). As mesmas regras da web e da casa; os casos
// comuns estão em contract/fixtures/vaccines.json.

const val VACCINE_NOTE = "Doses esperadas seguem o Calendário Nacional de Vacinação. Confira com o pediatra."
const val NO_VACCINES = "Nenhuma vacina registrada. Use + para guardar as que você tem em mãos."
const val NO_BIRTH_DATE = "Sem a data de nascimento não dá para prever as doses. Preencha em Família."
private const val SOON_DAYS = 30L

enum class VaccineStatus { Applied, Late, Planned }

enum class VaccineTone { Success, Warning, Error, Info }

data class VaccineChip(
    val status: VaccineStatus,
    val tone: VaccineTone,
    val text: String,
)

enum class VaccineFilter(
    val label: String,
    val status: VaccineStatus?,
) {
    All("Todas", null),
    Late("Atrasadas", VaccineStatus.Late),
    Planned("Previstas", VaccineStatus.Planned),
    Applied("Aplicadas", VaccineStatus.Applied),
}

fun LocalRow.dayOf(field: String): LocalDate? = text(field)?.let { runCatching { LocalDate.parse(it) }.getOrNull() }

/**
 * A data que a dose ainda espera: a esperada, sem aplicação; ou a próxima de uma avulsa, enquanto não
 * há aplicação mais nova da mesma vacina.
 */
fun pendingDate(
    dose: LocalRow,
    all: List<LocalRow>,
): LocalDate? {
    val applied = dose.dayOf("applied_on")
    if (dose.text("calendar_key") != null) return if (applied == null) dose.dayOf("due_on") else null
    val next = dose.dayOf("next_due_on") ?: return null
    val vaccine = dose.text("vaccine")?.lowercase()
    val newer =
        all.any {
            it.text("person_id") == dose.text("person_id") &&
                it.text("vaccine")?.lowercase() == vaccine &&
                it.dayOf("applied_on")?.let { day -> applied != null && day > applied } == true
        }
    return if (newer) null else next
}

/** "21/07", com o ano quando não é o de hoje. */
fun shortDate(
    date: LocalDate,
    today: LocalDate,
): String = if (date.year == today.year) brDate(date).take(5) else brDate(date)

private fun dateChip(
    date: LocalDate,
    today: LocalDate,
    prefix: String,
): VaccineChip {
    if (date < today) {
        val text = "${prefix}atrasada · era para ${shortDate(date, today)}"
        return VaccineChip(VaccineStatus.Late, VaccineTone.Error, text)
    }
    val days = ChronoUnit.DAYS.between(today, date)
    if (days <= SOON_DAYS) {
        val soon =
            when (days) {
                0L -> "é hoje"
                1L -> "em 1 dia"
                else -> "em $days dias"
            }
        return VaccineChip(VaccineStatus.Planned, VaccineTone.Warning, "$prefix$soon")
    }
    return VaccineChip(VaccineStatus.Planned, VaccineTone.Info, "${prefix}prevista para ${shortDate(date, today)}")
}

/** Os selos de uma dose: a aplicação e, na avulsa, a próxima. */
fun doseChips(
    dose: LocalRow,
    all: List<LocalRow>,
    today: LocalDate,
): List<VaccineChip> {
    val applied =
        dose.dayOf("applied_on")?.let {
            VaccineChip(VaccineStatus.Applied, VaccineTone.Success, "aplicada em ${shortDate(it, today)}")
        }
    val next =
        pendingDate(dose, all)?.let { dateChip(it, today, if (applied != null) "próxima: " else "") }
    return listOfNotNull(applied, next)
}

/** As doses de uma pessoa agrupadas por vacina, na ordem da primeira dose de cada uma. */
fun vaccineGroups(
    doses: List<LocalRow>,
    personId: String,
    filter: VaccineFilter,
    today: LocalDate,
): List<Pair<String, List<LocalRow>>> {
    val mine = doses.filter { it.text("person_id") == personId }
    return mine
        .sortedBy { it.text("applied_on") ?: it.text("due_on").orEmpty() }
        .filter { dose ->
            filter.status == null || doseChips(dose, mine, today).any { it.status == filter.status }
        }.groupBy { it.text("vaccine").orEmpty().lowercase() }
        .values
        .map { it.first().text("vaccine").orEmpty() to it }
}

/** "Dengue · 1ª dose de Clara". */
fun vaccineNotice(
    dose: LocalRow,
    person: LocalRow?,
): String =
    listOfNotNull(dose.text("vaccine"), dose.text("dose_label")).joinToString(" · ") +
        person?.let { " de ${shownName(it)}" }.orEmpty()

/** O que o formulário de uma dose tem. */
data class VaccineDraft(
    val vaccine: String = "",
    val label: String = "",
    val applied: LocalDate? = null,
    val place: String = "",
    val lot: String = "",
    val next: LocalDate? = null,
)

fun vaccineDraftOf(
    row: LocalRow?,
    today: LocalDate,
): VaccineDraft =
    VaccineDraft(
        vaccine = row?.text("vaccine").orEmpty(),
        label = row?.text("dose_label").orEmpty(),
        // Registrar a aplicação já vem com hoje.
        applied = row?.dayOf("applied_on") ?: today,
        place = row?.text("place").orEmpty(),
        lot = row?.text("lot").orEmpty(),
        next = row?.dayOf("next_due_on"),
    )

fun vaccineProblem(
    draft: VaccineDraft,
    today: LocalDate,
): String? {
    val applied = draft.applied
    return when {
        draft.vaccine.isBlank() -> "Diga o nome da vacina."
        applied == null -> "Diga o dia da aplicação."
        applied > today -> "A aplicação não pode ser no futuro."
        draft.next != null && draft.next <= applied -> "A próxima dose tem de ser depois da aplicação."
        else -> null
    }
}
