package lar.app.health

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.intOrNull
import lar.app.agenda.instantOf
import lar.app.agenda.wire
import lar.app.people.ids
import lar.app.sync.LocalRow
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit

// Remédios e doses, F2.4 (docs/modulos/saude.md, docs/07-lembretes.md). As mesmas regras da web; os
// casos de contract/fixtures/reminders.json testam os dois. Sem nada de Android.

/** O reforço, e quando a dose sem registro passa a "esquecida". */
val FOLLOWUP: Duration = Duration.ofMinutes(30)

/** Sem sync bom há mais que isto, o reforço avisa que talvez alguém já tenha dado. */
private val STALE: Duration = Duration.ofMinutes(15)

const val NO_MEDICATIONS = "Nenhum remédio em uso. Use + para registrar."
const val NO_ENDED = "Nenhum remédio encerrado."
const val NO_DOSES = "Nenhuma dose registrada nos últimos 30 dias."
const val NEEDS_TIME = "Defina um horário ou marque 'se precisar'."
const val END_BEFORE_START = "O fim precisa ser depois do início."
const val NO_CONNECTION = "Sem conexão: talvez alguém já tenha dado. Confira antes."

const val TAKEN = "taken"
const val SKIPPED = "skipped"
const val MISSED = "missed"

private val CLOCK = DateTimeFormatter.ofPattern("HH:mm")

fun clock(
    at: Instant,
    zone: ZoneId = HOME_ZONE,
): String = CLOCK.format(at.atZone(zone))

private fun moment(text: String?): Instant? =
    text?.let { runCatching { Instant.parse(it).truncatedTo(ChronoUnit.MILLIS) }.getOrNull() }

fun LocalRow.takenAt(): Instant? = moment(text("at"))

fun LocalRow.scheduledAt(): Instant? = moment(text("scheduled_at"))

fun LocalRow.times(): List<String> = ids("times")

fun LocalRow.asNeeded(): Boolean = (values["as_needed"] as? JsonPrimitive)?.booleanOrNull == true

fun LocalRow.continuous(): Boolean = (values["continuous"] as? JsonPrimitive)?.booleanOrNull == true

fun LocalRow.minInterval(): Int? = (values["min_interval_hours"] as? JsonPrimitive)?.intOrNull

fun medicationTitle(medication: LocalRow): String =
    listOfNotNull(medication.text("name"), medication.text("dose")).joinToString(" ")

data class MedicationMoment(
    /** A hora da casa: o `scheduled_at` e o `occurrence_at`. */
    val key: Instant,
    /** A hora do lugar onde o celular está. */
    val at: Instant,
    val date: LocalDate,
)

/** Os horários que tocam entre `from` e `to`. "Se precisar" não toca; o encerrado, só o de antes. */
fun medicationMoments(
    medication: LocalRow,
    from: Instant,
    to: Instant,
    phoneZone: ZoneId,
): List<MedicationMoment> {
    if (medication.asNeeded()) return emptyList()
    val times =
        medication
            .times()
            .mapNotNull { runCatching { LocalTime.parse(it) }.getOrNull() }
            .sorted()
    val start = medication.dayOf("starts_on") ?: return emptyList()
    if (times.isEmpty()) return emptyList()
    val end = medication.dayOf("ends_on")
    val ended = moment(medication.text("ended_at"))
    val first = maxOf(start, from.atZone(phoneZone).toLocalDate().minusDays(1))
    val wide = to.atZone(phoneZone).toLocalDate().plusDays(1)
    val last = if (end != null && end < wide) end else wide
    return generateSequence(first) { it.plusDays(1) }
        .takeWhile { it <= last }
        .flatMap { date ->
            times.map { MedicationMoment(instantOf(date, it, HOME_ZONE), instantOf(date, it, phoneZone), date) }
        }.filter { ended == null || it.key < ended }
        .toList()
}

/** As doses registradas daquele horário, da primeira para a última. */
fun dosesAt(
    doses: List<LocalRow>,
    medicationId: String,
    key: Instant,
): List<LocalRow> =
    doses
        .filter { it.text("medication_id") == medicationId && it.scheduledAt() == key }
        .sortedBy { it.takenAt() ?: Instant.MAX }

enum class DoseState { Taken, Skipped, Done, Missed, Open }

data class DoseSituation(
    val state: DoseState,
    val taken: List<LocalRow> = emptyList(),
)

/** Fechada por marca `done` ou por dose `taken` ou `skipped`. "Tomado às" sai só da dose. */
fun doseSituation(
    doses: List<LocalRow>,
    acks: List<LocalRow>,
    medicationId: String,
    reminderId: String?,
    key: Instant,
    now: Instant,
): DoseSituation {
    val here = dosesAt(doses, medicationId, key)
    val taken = here.filter { it.text("status") == TAKEN }
    if (taken.isNotEmpty()) return DoseSituation(DoseState.Taken, taken)
    if (here.any { it.text("status") == SKIPPED }) return DoseSituation(DoseState.Skipped)
    val done =
        acks.any {
            it.text("reminder_id") == reminderId &&
                it.text("action") == "done" &&
                moment(it.text("occurrence_at")) == key
        }
    if (done) return DoseSituation(DoseState.Done)
    val late = now >= key.plus(FOLLOWUP) || here.any { it.text("status") == MISSED }
    return DoseSituation(if (late) DoseState.Missed else DoseState.Open)
}

/** "Duas doses das 15:00: Ana às 15:02 e Bruno às 15:05". */
fun doubleText(
    key: Instant,
    taken: List<LocalRow>,
    nameOf: (String?) -> String,
): String {
    if (taken.size < 2) return ""
    val each = taken.map { "${nameOf(it.text("by_user_id"))} às ${it.takenAt()?.let { at -> clock(at) }.orEmpty()}" }
    val many = if (taken.size == 2) "Duas" else taken.size.toString()
    return "$many doses das ${clock(key)}: ${each.dropLast(1).joinToString(", ")} e ${each.last()}"
}

fun lastTaken(
    doses: List<LocalRow>,
    medicationId: String,
): LocalRow? =
    doses
        .filter { it.text("medication_id") == medicationId && it.text("status") == TAKEN }
        .maxByOrNull { it.takenAt() ?: Instant.MIN }

/** "Faz 2 h da última. O intervalo é de 6 h.", ou nulo se já passou. */
fun intervalWarning(
    medication: LocalRow,
    doses: List<LocalRow>,
    now: Instant,
): String? {
    val hours = medication.minInterval() ?: return null
    val last = lastTaken(doses, medication.id)?.takenAt() ?: return null
    val minutes = Duration.between(last, now).toMinutes()
    if (minutes >= hours * 60L) return null
    val since = if (minutes < 60) "${minutes.coerceAtLeast(0)} min" else "${minutes / 60} h"
    return "Faz $since da última. O intervalo é de $hours h."
}

/** Encerrado à mão ou com o fim já passado. */
fun isOver(
    medication: LocalRow,
    today: LocalDate,
): Boolean =
    medication.text("ended_at") != null ||
        (!medication.continuous() && medication.dayOf("ends_on")?.let { it < today } == true)

/**
 * Quem pode ser avisado, como a casa decide (ADR 0019): o usuário adulto da pessoa; sem ele, os
 * responsáveis; sem eles, quem está gravando.
 */
fun medicationRecipients(
    person: LocalRow,
    users: List<LocalRow>,
    userId: String?,
): List<String> {
    val adults =
        users.filter {
            (it.values["active"] as? JsonPrimitive)?.booleanOrNull != false && it.text("role") != "child"
        }
    val own = adults.filter { it.text("person_id") == person.id }
    val guardians = adults.filter { it.id in person.ids("guardian_user_ids") }
    return own.ifEmpty { guardians.ifEmpty { adults.filter { it.id == userId } } }.map { it.id }
}

/** "Tomei" e "Não tomou" aparecem a partir daqui, para um toque errado não calar a dose da noite. */
private val EARLY: Duration = Duration.ofMinutes(30)

fun canMark(
    key: Instant,
    now: Instant,
): Boolean = now >= key.minus(EARLY)

/** O último sync falhou, ou o último bom tem mais de 15 minutos. */
fun maybeStale(
    lastOk: Long?,
    failed: Boolean,
    now: Instant,
): Boolean = failed || lastOk == null || Duration.between(Instant.ofEpochMilli(lastOk), now) > STALE

data class MedicationDraft(
    val name: String = "",
    val dose: String = "",
    val times: List<String> = listOf(""),
    val asNeeded: Boolean = false,
    val interval: String = "",
    val startsOn: LocalDate? = null,
    val endsOn: LocalDate? = null,
    val continuous: Boolean = false,
    val prescribedBy: String? = null,
    val recipients: List<String> = emptyList(),
)

fun draftOfMedication(
    medication: LocalRow?,
    today: LocalDate,
    recipients: List<String>,
): MedicationDraft =
    if (medication == null) {
        MedicationDraft(startsOn = today, recipients = recipients)
    } else {
        MedicationDraft(
            name = medication.text("name").orEmpty(),
            dose = medication.text("dose").orEmpty(),
            times = medication.times().ifEmpty { listOf("") },
            asNeeded = medication.asNeeded(),
            interval = medication.minInterval()?.toString().orEmpty(),
            startsOn = medication.dayOf("starts_on"),
            endsOn = medication.dayOf("ends_on"),
            continuous = medication.continuous(),
            prescribedBy = medication.text("prescribed_by_id"),
            recipients = recipients,
        )
    }

private fun MedicationDraft.cleanTimes(): List<String> =
    if (asNeeded) emptyList() else times.filter { it.isNotBlank() }.distinct().sorted()

private fun MedicationDraft.cleanInterval(): Int? = if (asNeeded) interval.trim().toIntOrNull() else null

fun medicationProblem(draft: MedicationDraft): String? {
    val interval = draft.interval.trim()
    return when {
        draft.name.isBlank() -> "Diga o nome do remédio."
        !draft.asNeeded && draft.cleanTimes().isEmpty() -> NEEDS_TIME
        draft.cleanTimes().any { runCatching { LocalTime.parse(it) }.isFailure } -> "Confira os horários."
        draft.asNeeded && interval.isNotEmpty() && interval.toIntOrNull() !in 1..72 ->
            "O intervalo vai de 1 a 72 horas."
        draft.startsOn == null -> "Diga quando começa."
        !draft.continuous && draft.endsOn == null -> "Diga quando termina ou marque 'uso contínuo'."
        !draft.continuous && draft.endsOn!! < draft.startsOn -> END_BEFORE_START
        draft.recipients.isEmpty() -> "Escolha quem avisar."
        else -> null
    }
}

private fun text(value: String?): JsonElement = if (value.isNullOrBlank()) JsonNull else JsonPrimitive(value.trim())

private fun list(values: List<String>) = JsonArray(values.map(::JsonPrimitive))

/** Todos os campos de um remédio novo. */
fun medicationFields(
    personId: String,
    draft: MedicationDraft,
): Map<String, JsonElement> =
    buildMap {
        put("person_id", JsonPrimitive(personId))
        put("name", text(draft.name))
        if (draft.dose.isNotBlank()) put("dose", text(draft.dose))
        put("times", list(draft.cleanTimes()))
        put("as_needed", JsonPrimitive(draft.asNeeded))
        draft.cleanInterval()?.let { put("min_interval_hours", JsonPrimitive(it)) }
        put("starts_on", JsonPrimitive(draft.startsOn.toString()))
        if (draft.continuous) {
            put("continuous", JsonPrimitive(true))
        } else {
            put("continuous", JsonPrimitive(false))
            put("ends_on", JsonPrimitive(draft.endsOn.toString()))
        }
        draft.prescribedBy?.let { put("prescribed_by_id", JsonPrimitive(it)) }
    }

/** Só o que mudou; os avisados vão no lembrete. */
fun medicationChanges(
    before: MedicationDraft,
    after: MedicationDraft,
): Map<String, JsonElement> =
    buildMap {
        if (before.name != after.name.trim()) put("name", text(after.name))
        if (before.dose != after.dose.trim()) put("dose", text(after.dose))
        if (before.cleanTimes() != after.cleanTimes()) put("times", list(after.cleanTimes()))
        if (before.asNeeded != after.asNeeded) put("as_needed", JsonPrimitive(after.asNeeded))
        if (before.cleanInterval() != after.cleanInterval()) {
            put("min_interval_hours", after.cleanInterval()?.let(::JsonPrimitive) ?: JsonNull)
        }
        if (before.startsOn != after.startsOn) put("starts_on", JsonPrimitive(after.startsOn.toString()))
        if (before.continuous != after.continuous) put("continuous", JsonPrimitive(after.continuous))
        if (!after.continuous && (before.endsOn != after.endsOn || before.continuous)) {
            put("ends_on", JsonPrimitive(after.endsOn.toString()))
        }
        if (after.continuous && before.endsOn != null) put("ends_on", JsonNull)
        if (before.prescribedBy != after.prescribedBy) put("prescribed_by_id", text(after.prescribedBy))
    }

/** "Encerrar" manda só o instante: o fim, a casa acerta. */
fun endFields(now: Instant): Map<String, JsonElement> = mapOf("ended_at" to JsonPrimitive(wire(now)))

/** Sem `by_user_id`: quem diz quem deu é a casa. `key` nulo é a dose do "se precisar". */
fun doseFields(
    medicationId: String,
    key: Instant?,
    status: String,
    now: Instant,
): Map<String, JsonElement> =
    buildMap {
        put("medication_id", JsonPrimitive(medicationId))
        key?.let { put("scheduled_at", JsonPrimitive(wire(it))) }
        put("status", JsonPrimitive(status))
        put("at", JsonPrimitive(wire(now)))
    }
