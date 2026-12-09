package lar.app

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import lar.app.health.AppointmentDraft
import lar.app.health.EXAM_DONE
import lar.app.health.EXAM_REQUESTED
import lar.app.health.EXAM_RESULT
import lar.app.health.EXAM_SCHEDULED
import lar.app.health.ExamDraft
import lar.app.health.HealthEvent
import lar.app.health.VisitTarget
import lar.app.health.appointmentFields
import lar.app.health.appointmentProblem
import lar.app.health.examFields
import lar.app.health.examGroups
import lar.app.health.examProblem
import lar.app.health.healthEventOf
import lar.app.health.inUseText
import lar.app.health.lockTitle
import lar.app.health.requestedChip
import lar.app.health.requestedDays
import lar.app.health.splitAppointments
import lar.app.health.visitOf
import lar.app.health.visitsUsing
import lar.app.sync.LocalRow
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

private fun visitRow(
    id: String,
    vararg values: Pair<String, JsonElement>,
) = LocalRow(id, values.toMap())

private val TODAY_V = LocalDate.parse("2027-06-10")
private val NOW_V = Instant.parse("2027-06-10T15:00:00Z")

private val ANA_V = visitRow("p-ana", "name" to text("Ana Souza"), "birth_date" to text("1990-03-02"))
private val BRUNO_V = visitRow("p-bruno", "name" to text("Bruno Souza"), "birth_date" to text("1988-01-01"))
private val DAVI_V =
    visitRow(
        "p-davi",
        "name" to text("Davi Souza"),
        "birth_date" to text("2019-05-01"),
        "guardian_user_ids" to texts("u-ana", "u-bruno"),
    )
private val USERS_V =
    listOf(
        visitRow("u-ana", "person_id" to text("p-ana"), "role" to text("admin"), "active" to JsonPrimitive(true)),
        visitRow("u-bruno", "person_id" to text("p-bruno"), "role" to text("member"), "active" to JsonPrimitive(true)),
    )
private val PEOPLE_V = listOf(ANA_V, BRUNO_V, DAVI_V)

class VisitRulesTest {
    @Test
    fun `consultas: proximas da mais perto, historico da mais nova`() {
        val rows =
            listOf(
                visitRow("a1", "person_id" to text("p-ana"), "starts_at" to text("2027-07-01T12:00:00Z")),
                visitRow("a2", "person_id" to text("p-ana"), "starts_at" to text("2027-06-20T12:00:00Z")),
                visitRow("a3", "person_id" to text("p-ana"), "starts_at" to text("2027-01-05T12:00:00Z")),
                visitRow("a4", "person_id" to text("p-ana"), "starts_at" to text("2027-05-05T12:00:00Z")),
                visitRow("b1", "person_id" to text("p-bruno"), "starts_at" to text("2027-06-20T12:00:00Z")),
            )

        val split = splitAppointments(rows, "p-ana", NOW_V)

        assertEquals(listOf("a2", "a1"), split.upcoming.map { it.id })
        assertEquals(listOf("a4", "a3"), split.past.map { it.id })
    }

    @Test
    fun `exames agrupados por estado na ordem do fluxo, sem grupo vazio`() {
        val rows =
            listOf(
                visitRow("e1", "person_id" to text("p-ana"), "status" to text(EXAM_DONE)),
                visitRow("e2", "person_id" to text("p-ana"), "status" to text(EXAM_REQUESTED)),
                visitRow("e3", "person_id" to text("p-ana"), "status" to text(EXAM_REQUESTED)),
                visitRow("e4", "person_id" to text("p-bruno"), "status" to text(EXAM_SCHEDULED)),
            )

        val groups = examGroups(rows, "p-ana")

        assertEquals(listOf(EXAM_REQUESTED, EXAM_DONE), groups.map { it.first })
        assertEquals(2, groups.first().second.size)
    }

    @Test
    fun `chip pedido ha N dias so passa de 30 dias e so em Pedido`() {
        fun exam(
            status: String,
            on: String,
        ) = visitRow("e", "status" to text(status), "requested_on" to text(on))

        assertEquals(41L, requestedDays(exam(EXAM_REQUESTED, "2027-04-30"), TODAY_V))
        assertEquals("pedido há 41 dias", requestedChip(41))
        assertNull(requestedDays(exam(EXAM_REQUESTED, "2027-05-11"), TODAY_V))
        assertNull(requestedDays(exam(EXAM_SCHEDULED, "2027-01-01"), TODAY_V))
    }

    @Test
    fun `consulta nova leva pessoa e horario, edicao so o que mudou`() {
        val draft = AppointmentDraft("pr-1", LocalDate.parse("2027-06-18"), LocalTime.of(15, 0), "", "")

        val created = appointmentFields("p-ana", null, draft)
        assertEquals(JsonPrimitive("p-ana"), created["person_id"])
        assertEquals(JsonPrimitive("2027-06-18T18:00:00.000Z"), created["starts_at"])
        assertEquals(JsonPrimitive("pr-1"), created["professional_id"])

        val moved = appointmentFields("p-ana", draft, draft.copy(time = LocalTime.of(16, 0)))
        assertEquals(setOf("starts_at"), moved.keys)
        assertNull(appointmentProblem(draft))
        assertNotNull(appointmentProblem(draft.copy(date = null)))
    }

    @Test
    fun `exame de volta para Pedido apaga a data`() {
        val scheduled =
            ExamDraft(
                name = "Urina",
                status = EXAM_SCHEDULED,
                date = LocalDate.parse("2027-06-12"),
                time = LocalTime.of(7, 0),
            )

        val back = examFields("p-ana", scheduled, scheduled.copy(status = EXAM_REQUESTED))

        assertEquals(JsonPrimitive(EXAM_REQUESTED), back["status"])
        assertEquals(JsonNull, back["scheduled_at"])
    }

    @Test
    fun `exame feito e resultado recebido mantem a data, e agendado exige data`() {
        val scheduled =
            ExamDraft(
                name = "Urina",
                status = EXAM_SCHEDULED,
                date = LocalDate.parse("2027-06-12"),
                time = LocalTime.of(7, 0),
            )

        assertEquals(setOf("status"), examFields("p-ana", scheduled, scheduled.copy(status = EXAM_DONE)).keys)
        assertEquals(setOf("status"), examFields("p-ana", scheduled, scheduled.copy(status = EXAM_RESULT)).keys)
        assertNotNull(examProblem(scheduled.copy(date = null)))
        assertNotNull(examProblem(scheduled.copy(name = " ")))
        assertNull(examProblem(scheduled))
    }

    @Test
    fun `evento de saude: quem abre, quem so le e quem ve mascarado`() {
        val ordinary = visitRow("ev0", "title" to text("Natação"))
        val mine =
            visitRow(
                "ev1",
                "health_person_id" to text("p-ana"),
                "source_kind" to text("appointment"),
                "source_id" to text("a1"),
            )
        val masked = visitRow("ev2", "health_person_id" to text("p-ana"))

        assertEquals(HealthEvent.ORDINARY, healthEventOf(ordinary, "member", "u-bruno", USERS_V, PEOPLE_V))
        assertEquals(HealthEvent.OPENABLE, healthEventOf(mine, "admin", "u-ana", USERS_V, PEOPLE_V))
        // Bruno não vê a saúde da Ana: o evento dela chega mascarado, sem origem.
        assertEquals(HealthEvent.MASKED, healthEventOf(masked, "member", "u-bruno", USERS_V, PEOPLE_V))
        // Criança com login: o evento do próprio chega completo, só leitura.
        assertEquals(HealthEvent.READ_ONLY, healthEventOf(mine, "child", "u-davi", USERS_V, PEOPLE_V))
        assertEquals(VisitTarget("p-ana", "appointment", "a1"), visitOf(mine))
        assertNull(visitOf(masked))
    }

    @Test
    fun `tela de bloqueio: adulto so com o nome, crianca e comum tem o titulo completo`() {
        val adult = visitRow("ev1", "health_person_id" to text("p-ana"))
        val child = visitRow("ev2", "health_person_id" to text("p-davi"))

        assertEquals("Lembrete · Ana", lockTitle(adult, PEOPLE_V, TODAY_V)?.substringBefore(" Souza"))
        assertNull(lockTitle(child, PEOPLE_V, TODAY_V))
        assertNull(lockTitle(visitRow("ev3"), PEOPLE_V, TODAY_V))
        assertNull(lockTitle(null, PEOPLE_V, TODAY_V))
    }

    @Test
    fun `profissional em uso lista consultas e exames`() {
        val appointments =
            listOf(visitRow("a1", "professional_id" to text("pr-1"), "starts_at" to text("2027-06-18T18:00:00Z")))
        val exams = listOf(visitRow("e1", "requested_by_professional_id" to text("pr-1"), "name" to text("urina")))

        val uses = visitsUsing("pr-1", appointments, exams)

        assertEquals(listOf("consulta de 18/06/2027", "exame urina"), uses)
        assertTrue(inUseText("Dra. Lia", uses).contains("em uso"))
        assertTrue(visitsUsing("pr-2", appointments, exams).isEmpty())
    }
}
