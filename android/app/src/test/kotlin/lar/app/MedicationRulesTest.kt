package lar.app

import kotlinx.serialization.json.JsonPrimitive
import lar.app.health.DoseState
import lar.app.health.MedicationDraft
import lar.app.health.NEEDS_TIME
import lar.app.health.SKIPPED
import lar.app.health.TAKEN
import lar.app.health.canMark
import lar.app.health.doseSituation
import lar.app.health.healthId
import lar.app.health.intervalWarning
import lar.app.health.maybeStale
import lar.app.health.medicationProblem
import lar.app.health.medicationRecipients
import lar.app.reminders.FROM_MEDICATION
import lar.app.reminders.ReminderData
import lar.app.reminders.parseTag
import lar.app.reminders.plan
import lar.app.reminders.reconcile
import lar.app.reminders.takenByOther
import lar.app.sync.DOSE
import lar.app.sync.LocalRow
import lar.app.sync.MEDICATION
import lar.app.sync.REMINDER
import lar.app.sync.REMINDER_ACK
import lar.app.ui.doseOperations
import lar.app.ui.medicationOperations
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

private val HOUSE: ZoneId = ZoneId.of("America/Sao_Paulo")

/** 15:00 de 10/06/2027 em São Paulo. */
private val KEY: Instant = Instant.parse("2027-06-10T18:00:00Z")

private val DAY: LocalDate = LocalDate.parse("2027-06-10")

class MedicationRulesTest {
    private val medication =
        localRow(
            "m1",
            "person_id" to text("p-davi"),
            "name" to text("Amoxicilina"),
            "dose" to text("250 mg"),
            "times" to texts("15:00"),
            "starts_on" to text("2027-06-10"),
            "ends_on" to text("2027-06-16"),
            "min_interval_hours" to JsonPrimitive(6),
        )

    private val reminder =
        localRow(
            "r1",
            "origin" to text(FROM_MEDICATION),
            "linked_id" to text("m1"),
            "lead_minutes" to JsonPrimitive(0),
            "recipient_user_ids" to texts("u-ana", "u-bruno"),
        )

    private fun dose(
        status: String,
        by: String = "u-bruno",
    ) = localRow(
        "d-$status",
        "medication_id" to text("m1"),
        "scheduled_at" to text(KEY.toString()),
        "status" to text(status),
        "at" to text("2027-06-10T18:12:00Z"),
        "by_user_id" to text(by),
    )

    private fun planned(doses: List<LocalRow>) =
        plan(
            ReminderData(reminders = listOf(reminder), medications = listOf(medication), doses = doses),
            "u-ana",
            KEY.minusSeconds(3600),
            KEY.plusSeconds(3600),
            HOUSE,
            false,
        )

    @Test
    fun `toca na hora e de novo aos 30 minutos`() {
        val found = planned(emptyList())

        assertEquals(listOf(KEY, KEY.plus(Duration.ofMinutes(30))), found.map { it.at })
        assertEquals(listOf(false, true), found.map { it.followup })
        assertEquals(listOf(KEY, KEY), found.map { it.key })
        assertEquals(true, parseTag(found.last().tag)?.followup)
        assertEquals(false, parseTag(found.first().tag)?.followup)
    }

    @Test
    fun `dose tomada ou pulada para o toque e o reforco`() {
        assertTrue(planned(listOf(dose(TAKEN))).all { it.closed })
        assertTrue(planned(listOf(dose(SKIPPED))).all { it.closed })
    }

    @Test
    fun `apagar o registro nao faz o alarme tocar de novo`() {
        val now = KEY.plusSeconds(60)
        val rang = reconcile(planned(emptyList()), emptyList(), now)

        val skipped = reconcile(planned(listOf(dose(SKIPPED))), rang.save, now)

        assertEquals(1, skipped.cancel.size)
        val after = rang.save.associateBy { it.tag } + skipped.save.associateBy { it.tag }
        val erased = reconcile(planned(emptyList()), after.values.toList(), now.plusSeconds(60))
        assertTrue(erased.ring.isEmpty())
    }

    @Test
    fun `situacao da dose`() {
        fun state(
            doses: List<LocalRow>,
            now: Instant,
        ) = doseSituation(doses, emptyList(), "m1", "r1", KEY, now).state

        assertEquals(DoseState.Open, state(emptyList(), KEY.plusSeconds(29 * 60)))
        assertEquals(DoseState.Missed, state(emptyList(), KEY.plusSeconds(30 * 60)))
        assertEquals(DoseState.Skipped, state(listOf(dose(SKIPPED)), KEY))
        assertEquals(DoseState.Taken, state(listOf(dose(SKIPPED), dose(TAKEN)), KEY))
    }

    @Test
    fun `tomado por outro vira aviso, o proprio nao`() {
        val data =
            ReminderData(
                reminders = listOf(reminder),
                doses = listOf(dose(TAKEN)),
                users = listOf(localRow("u-bruno", "person_id" to text("p-bruno"))),
                people = listOf(localRow("p-bruno", "name" to text("Bruno Souza"))),
            )
        val tag = "r1|2027-06-10T18:00:00.000Z"

        assertEquals("Tomado às 15:12 · Bruno", takenByOther(data, tag, "u-ana", HOUSE))
        assertNull(takenByOther(data, tag, "u-bruno", HOUSE))
    }

    @Test
    fun `so deixa marcar a partir de 30 minutos antes`() {
        assertEquals(false, canMark(KEY, KEY.minusSeconds(31 * 60)))
        assertEquals(true, canMark(KEY, KEY.minusSeconds(30 * 60)))
    }

    @Test
    fun `intervalo minimo`() {
        val doses = listOf(dose(TAKEN))

        assertEquals(
            "Faz 2 h da última. O intervalo é de 6 h.",
            intervalWarning(medication, doses, Instant.parse("2027-06-10T20:20:00Z")),
        )
        assertNull(intervalWarning(medication, doses, Instant.parse("2027-06-11T00:12:00Z")))
    }

    @Test
    fun `sem sync bom ha mais de 15 minutos`() {
        val ok = KEY.toEpochMilli()

        assertEquals(false, maybeStale(ok, false, KEY.plusSeconds(15 * 60)))
        assertEquals(true, maybeStale(ok, false, KEY.plusSeconds(16 * 60)))
        assertEquals(true, maybeStale(ok, true, KEY))
        assertEquals(true, maybeStale(null, false, KEY))
    }

    @Test
    fun `quem pode ser avisado`() {
        val users =
            listOf("ana", "bruno").map {
                localRow("u-$it", "person_id" to text("p-$it"), "role" to text("member"))
            }
        val helena = localRow("p-helena", "guardian_user_ids" to texts("u-ana"))
        val adult = localRow("p-ana", "birth_date" to text("1990-03-02"))
        val child =
            localRow("p-davi", "birth_date" to text("2019-05-01"), "guardian_user_ids" to texts("u-ana", "u-bruno"))

        assertEquals(listOf("u-ana"), medicationRecipients(adult, users, "u-bruno"))
        assertEquals(listOf("u-ana", "u-bruno"), medicationRecipients(child, users, "u-ana"))
        assertEquals(listOf("u-ana"), medicationRecipients(helena, users, "u-bruno"))
    }

    @Test
    fun `o formulario pede horario ou se precisar`() {
        val draft = MedicationDraft(name = "Dipirona", startsOn = DAY, continuous = true, recipients = listOf("u-ana"))

        assertEquals(NEEDS_TIME, medicationProblem(draft))
        assertNull(medicationProblem(draft.copy(asNeeded = true)))
        assertNotNull(medicationProblem(draft.copy(asNeeded = true, interval = "73")))
    }

    @Test
    fun `o remedio novo sobe antes do lembrete, com id fixo`() {
        val draft =
            MedicationDraft(
                name = "Dipirona",
                times = listOf("08:00"),
                startsOn = DAY,
                continuous = true,
                recipients = listOf("u-ana"),
            )

        val operations = medicationOperations("p-ana", null, draft, draft)

        assertEquals(listOf(MEDICATION, REMINDER), operations.map { it.entity })
        assertEquals(healthId("medication_reminder", operations.first().id!!), operations.last().id)
    }

    @Test
    fun `tomei grava dose e marca, nao tomou grava so a dose`() {
        assertEquals(listOf(DOSE, REMINDER_ACK), doseOperations("m1", KEY, TAKEN, "u-ana", KEY).map { it.entity })
        assertEquals(listOf(DOSE), doseOperations("m1", KEY, SKIPPED, "u-ana", KEY).map { it.entity })
        assertEquals(listOf(DOSE), doseOperations("m1", null, TAKEN, "u-ana", KEY).map { it.entity })
    }
}
