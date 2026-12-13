package lar.app.health

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import lar.app.agenda.instantOf
import lar.app.agenda.wire
import lar.app.people.shownName
import lar.app.sync.LocalRow
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.temporal.ChronoUnit

// Consultas e exames, F2.2 (docs/modulos/saude.md). Sem nada de Android, para testar na JVM.

const val EXAM_REQUESTED = "requested"
const val EXAM_SCHEDULED = "scheduled"
const val EXAM_DONE = "done"
const val EXAM_RESULT = "result_received"

/** Passou disto, o pedido ganha o chip de atenção (sem lembrete automático). */
const val REQUESTED_ATTENTION_DAYS = 30L

const val RESULT_OFFLINE = "Esse resultado não está neste celular. Ele baixa quando a VPN ligar."

val EXAM_STATUSES = listOf(EXAM_REQUESTED, EXAM_SCHEDULED, EXAM_DONE, EXAM_RESULT)

fun examStatusName(status: String?): String =
    when (status) {
        EXAM_REQUESTED -> "Pedido"
        EXAM_SCHEDULED -> "Agendado"
        EXAM_DONE -> "Feito"
        EXAM_RESULT -> "Resultado recebido"
        else -> "—"
    }

fun noAppointments(name: String) = "Nenhuma consulta de $name ainda."

fun noExams(name: String) = "Nenhum exame de $name ainda."

private fun LocalRow.startsAt(): Instant? = text("starts_at")?.let { runCatching { Instant.parse(it) }.getOrNull() }

private fun LocalRow.scheduledAt(): Instant? =
    text("scheduled_at")?.let {
        runCatching { Instant.parse(it) }.getOrNull()
    }

/** As consultas de uma pessoa: as próximas (da mais perto) e o histórico (da mais nova para a mais velha). */
data class Appointments(
    val upcoming: List<LocalRow>,
    val past: List<LocalRow>,
)

fun splitAppointments(
    rows: List<LocalRow>,
    personId: String,
    now: Instant,
): Appointments {
    val mine = rows.filter { it.text("person_id") == personId }
    val (later, before) = mine.partition { (it.startsAt() ?: Instant.MIN) >= now }
    return Appointments(
        upcoming = later.sortedBy { it.startsAt() },
        past = before.sortedByDescending { it.startsAt() },
    )
}

/** Quantas consultas ainda vão acontecer, de todas as pessoas que vieram. */
fun upcomingAppointments(
    rows: List<LocalRow>,
    now: Instant,
): Int = rows.count { (it.startsAt() ?: Instant.MIN) >= now }

/** Os exames de uma pessoa por estado, na ordem do fluxo, sem grupo vazio. */
fun examGroups(
    rows: List<LocalRow>,
    personId: String,
): List<Pair<String, List<LocalRow>>> {
    val mine = rows.filter { it.text("person_id") == personId }

    fun key(row: LocalRow) = row.text("scheduled_at") ?: row.text("requested_on").orEmpty()
    return EXAM_STATUSES
        .map { status -> status to mine.filter { it.text("status") == status }.sortedByDescending(::key) }
        .filter { it.second.isNotEmpty() }
}

/** Dias desde o pedido, só para exame ainda "Pedido" há mais de 30 dias; senão nulo. */
fun requestedDays(
    exam: LocalRow,
    today: LocalDate,
): Long? {
    if (exam.text("status") != EXAM_REQUESTED) return null
    val on = exam.text("requested_on")?.let { runCatching { LocalDate.parse(it) }.getOrNull() } ?: return null
    val days = ChronoUnit.DAYS.between(on, today)
    return days.takeIf { it > REQUESTED_ATTENTION_DAYS }
}

fun requestedChip(days: Long) = "pedido há $days dias"

// --- Formulário da consulta ------------------------------------------------------------------

data class AppointmentDraft(
    val professionalId: String? = null,
    val date: LocalDate? = null,
    val time: LocalTime? = LocalTime.of(9, 0),
    val reason: String = "",
    val notes: String = "",
)

fun appointmentDraftOf(row: LocalRow?): AppointmentDraft {
    val at = row?.startsAt()?.atZone(HOME_ZONE)
    return AppointmentDraft(
        professionalId = row?.text("professional_id"),
        date = at?.toLocalDate(),
        time = at?.toLocalTime() ?: LocalTime.of(9, 0),
        reason = row?.text("reason").orEmpty(),
        notes = row?.text("notes").orEmpty(),
    )
}

fun appointmentProblem(draft: AppointmentDraft): String? =
    if (draft.date == null || draft.time == null) "Escolha o dia e a hora da consulta." else null

private fun String.asText(): JsonElement = trim().takeIf { it.isNotEmpty() }?.let(::JsonPrimitive) ?: JsonNull

private fun startsAtOf(draft: AppointmentDraft): String = wire(instantOf(draft.date!!, draft.time!!, HOME_ZONE))

/** Só o que mudou desde `before`; consulta nova leva a pessoa e o horário. */
fun appointmentFields(
    personId: String,
    before: AppointmentDraft?,
    draft: AppointmentDraft,
): Map<String, JsonElement> {
    val start = before ?: AppointmentDraft(time = null)
    val changed = mutableMapOf<String, JsonElement>()
    if (before == null) changed["person_id"] = JsonPrimitive(personId)
    if (before == null || draft.date != start.date || draft.time != start.time) {
        changed["starts_at"] = JsonPrimitive(startsAtOf(draft))
    }
    if (draft.professionalId != start.professionalId) {
        changed["professional_id"] = draft.professionalId?.let(::JsonPrimitive) ?: JsonNull
    }
    if (draft.reason.trim() != start.reason.trim()) changed["reason"] = draft.reason.asText()
    if (draft.notes.trim() != start.notes.trim()) changed["notes"] = draft.notes.asText()
    return if (before == null || changed.isNotEmpty()) changed else emptyMap()
}

// --- Formulário do exame ---------------------------------------------------------------------

data class ExamDraft(
    val name: String = "",
    val status: String = EXAM_REQUESTED,
    val professionalId: String? = null,
    val appointmentId: String? = null,
    val date: LocalDate? = null,
    val time: LocalTime? = LocalTime.of(7, 0),
    val requestedOn: LocalDate? = null,
    val lab: String = "",
)

fun examDraftOf(row: LocalRow?): ExamDraft {
    val at = row?.scheduledAt()?.atZone(HOME_ZONE)
    return ExamDraft(
        name = row?.text("name").orEmpty(),
        status = row?.text("status") ?: EXAM_REQUESTED,
        professionalId = row?.text("requested_by_professional_id"),
        appointmentId = row?.text("appointment_id"),
        date = at?.toLocalDate(),
        time = at?.toLocalTime() ?: LocalTime.of(7, 0),
        requestedOn = row?.text("requested_on")?.let { runCatching { LocalDate.parse(it) }.getOrNull() },
        lab = row?.text("lab").orEmpty(),
    )
}

fun examProblem(draft: ExamDraft): String? =
    when {
        draft.name.isBlank() -> "Escreva o nome do exame."
        draft.status == EXAM_SCHEDULED && (draft.date == null || draft.time == null) ->
            "Escolha o dia e a hora do exame agendado."
        else -> null
    }

private fun examInstant(draft: ExamDraft): String? =
    if (draft.date != null && draft.time != null) wire(instantOf(draft.date, draft.time, HOME_ZONE)) else null

/**
 * Só o que mudou. Voltar para "Pedido" tira a data (a casa apaga o evento); "Feito" e "Resultado
 * recebido" a mantêm. Exame novo leva a pessoa, o nome e o estado.
 */
fun examFields(
    personId: String,
    before: ExamDraft?,
    draft: ExamDraft,
): Map<String, JsonElement> {
    val start = before ?: ExamDraft(name = "\u0000", status = "\u0000", time = null)
    val changed = mutableMapOf<String, JsonElement>()
    if (before == null) changed["person_id"] = JsonPrimitive(personId)
    if (before == null || draft.name.trim() != start.name.trim()) changed["name"] = JsonPrimitive(draft.name.trim())
    if (before == null || draft.status != start.status) changed["status"] = JsonPrimitive(draft.status)
    if (draft.professionalId != start.professionalId) {
        changed["requested_by_professional_id"] = draft.professionalId?.let(::JsonPrimitive) ?: JsonNull
    }
    if (draft.appointmentId != start.appointmentId) {
        changed["appointment_id"] = draft.appointmentId?.let(::JsonPrimitive) ?: JsonNull
    }
    if (draft.requestedOn != start.requestedOn) {
        changed["requested_on"] = draft.requestedOn?.let { JsonPrimitive(it.toString()) } ?: JsonNull
    }
    if (draft.lab.trim() != start.lab.trim()) changed["lab"] = draft.lab.asText()
    val timeChanged = draft.date != start.date || draft.time != start.time
    when {
        draft.status == EXAM_REQUESTED -> if (start.date != null) changed["scheduled_at"] = JsonNull
        timeChanged || (draft.status == EXAM_SCHEDULED && start.status != EXAM_SCHEDULED) -> {
            val at = examInstant(draft)
            if (at !=
                null
            ) {
                changed["scheduled_at"] = JsonPrimitive(at)
            } else if (before !=
                null
            ) {
                changed["scheduled_at"] = JsonNull
            }
        }
    }
    return changed
}

// --- Agenda --------------------------------------------------------------------------------

/** O evento de saúde, para quem olha. */
enum class HealthEvent {
    /** Evento comum. */
    ORDINARY,

    /** Consulta ou exame que o usuário vê: abre o registro. */
    OPENABLE,

    /** Completo, mas sem registro aqui (a criança com login vê o próprio). */
    READ_ONLY,

    /** "Compromisso · [nome]": só o horário. */
    MASKED,
}

fun healthEventOf(
    event: LocalRow,
    role: String?,
    userId: String?,
    users: List<LocalRow>,
    people: List<LocalRow>,
): HealthEvent {
    val personId = event.text("health_person_id") ?: return HealthEvent.ORDINARY
    val person = people.find { it.id == personId }
    return when {
        person != null && seesHealth(role, userId, users, person) -> HealthEvent.OPENABLE
        event.text("source_kind") != null -> HealthEvent.READ_ONLY
        else -> HealthEvent.MASKED
    }
}

/** Para onde "Abrir consulta" leva: (pessoa, tipo, id). */
data class VisitTarget(
    val personId: String,
    val kind: String,
    val id: String,
)

fun visitOf(event: LocalRow): VisitTarget? {
    val person = event.text("health_person_id") ?: return null
    val kind = event.text("source_kind") ?: return null
    val id = event.text("source_id") ?: return null
    return VisitTarget(person, kind, id)
}

/**
 * Na tela de bloqueio o evento de saúde de adulto não mostra o médico nem o local: só "Lembrete ·
 * [nome]". Criança mostra completo para os responsáveis (docs/06-seguranca.md). Nulo: comum.
 */
fun lockTitle(
    event: LocalRow?,
    people: List<LocalRow>,
    today: LocalDate,
): String? = event?.text("health_person_id")?.let { personLockTitle(it, people, today) }

/** O mesmo para o que é da saúde de alguém sem ser evento, como o aviso de vacina. */
fun personLockTitle(
    personId: String?,
    people: List<LocalRow>,
    today: LocalDate,
): String? {
    val person = people.find { it.id == personId } ?: return "Lembrete"
    if (isChildAge(person.text("birth_date"), today)) return null
    return "Lembrete · ${shownName(person)}"
}

/** Os profissionais em uso: "consulta de 18/06/2027", "exame urina". */
fun visitsUsing(
    professionalId: String,
    appointments: List<LocalRow>,
    exams: List<LocalRow>,
): List<String> =
    appointments
        .filter { it.text("professional_id") == professionalId }
        .map { "consulta de ${it.startsAt()?.atZone(HOME_ZONE)?.toLocalDate()?.let(::brDate).orEmpty()}" } +
        exams
            .filter { it.text("requested_by_professional_id") == professionalId }
            .map { "exame ${it.text("name").orEmpty()}" }

fun brDate(date: LocalDate): String = "%02d/%02d/%04d".format(date.dayOfMonth, date.monthValue, date.year)

fun inUseText(
    name: String,
    uses: List<String>,
): String = "$name está em uso: ${uses.joinToString(", ")}. Mude ou apague esses registros antes."
