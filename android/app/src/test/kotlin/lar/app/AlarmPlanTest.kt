package lar.app

import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonPrimitive
import lar.app.reminders.DISMISSED
import lar.app.reminders.DONE
import lar.app.reminders.Firing
import lar.app.reminders.ReminderData
import lar.app.reminders.WINDOW
import lar.app.reminders.ackFields
import lar.app.reminders.dismiss
import lar.app.reminders.markDone
import lar.app.reminders.plan
import lar.app.reminders.reconcile
import lar.app.sync.LocalRow
import lar.app.sync.REMINDER
import lar.app.sync.REMINDER_ACK
import lar.app.sync.SyncEngine
import lar.app.sync.TASK
import lar.app.sync.TASK_COMPLETION
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

private val HOME: ZoneId = ZoneId.of("America/Sao_Paulo")

/** Quarta, 09/06/2027, 16:30 em São Paulo. */
private val SWIM: Instant = Instant.parse("2027-06-09T19:30:00Z")

class AlarmPlanTest {
    private val swimming =
        localRow(
            "r-natacao",
            "origin" to text("manual"),
            "title" to text("Natação: levar touca"),
            "time_of_day" to text("16:30"),
            "start_date" to text("2027-06-09"),
            "recurrence" to
                kotlinx.serialization.json.JsonObject(
                    mapOf("freq" to text("weekly"), "byweekday" to texts("we", "fr")),
                ),
            "recipient_user_ids" to texts("u-ana", "u-bruno"),
        )

    private fun planned(
        now: Instant,
        user: String = "u-ana",
        reminder: LocalRow = swimming,
        acks: List<LocalRow> = emptyList(),
    ): List<Firing> {
        val data = ReminderData(reminders = listOf(reminder), acks = acks)
        return plan(data, user, now.minus(Duration.ofHours(48)), now.plus(Duration.ofHours(48)), HOME, false)
    }

    private fun ack(
        action: String,
        user: String,
        key: Instant = SWIM,
    ) = LocalRow("a-$user", ackFields("r-natacao", key, action, user, key))

    @Test
    fun `criterio 1 - agendado antes, toca na hora sem precisar da casa`() {
        val before = SWIM.minusSeconds(3600)
        val first = reconcile(planned(before), emptyList(), before)
        assertTrue(first.ring.isEmpty())
        assertEquals(SWIM, first.wake.first())

        val onTime = reconcile(planned(SWIM), first.save, SWIM)

        assertEquals(listOf(SWIM), onTime.ring.map { it.key })
        assertTrue(onTime.save.single { it.fired }.fireAt == SWIM.toEpochMilli())
    }

    @Test
    fun `o que ja tocou nao toca de novo`() {
        val first = reconcile(planned(SWIM), emptyList(), SWIM)

        val again = reconcile(planned(SWIM.plusSeconds(60)), first.save, SWIM.plusSeconds(60))

        assertTrue(again.ring.isEmpty())
        assertTrue(again.cancel.isEmpty())
    }

    @Test
    fun `celular desligado toca na volta se passou menos de 2 h`() {
        val soon = SWIM.plus(Duration.ofMinutes(119))
        assertEquals(1, reconcile(planned(soon), emptyList(), soon).ring.size)

        val late = SWIM.plus(Duration.ofMinutes(121))
        assertTrue(reconcile(planned(late), emptyList(), late).ring.isEmpty())
    }

    @Test
    fun `criterio 3 - dispensar some so de quem dispensou`() {
        val acks = listOf(ack(DISMISSED, "u-bruno"))
        val rang = reconcile(planned(SWIM), emptyList(), SWIM).save

        val bruno = reconcile(planned(SWIM, "u-bruno", acks = acks), rang, SWIM)
        val ana = reconcile(planned(SWIM, "u-ana", acks = acks), rang, SWIM)

        assertEquals(listOf("r-natacao|2027-06-09T19:30:00.000Z"), bruno.cancel)
        assertTrue(ana.cancel.isEmpty())
    }

    @Test
    fun `o feito de um tira a notificacao do outro`() {
        val rang = reconcile(planned(SWIM), emptyList(), SWIM).save

        val result = reconcile(planned(SWIM, acks = listOf(ack(DONE, "u-bruno"))), rang, SWIM)

        assertEquals(1, result.cancel.size)
        assertEquals(result.cancel, result.remove)
    }

    @Test
    fun `criterio 7 - pausado nao toca`() {
        val paused = swimming.copy(values = swimming.values + ("active" to JsonPrimitive(false)))

        assertTrue(planned(SWIM, reminder = paused).isEmpty())
    }

    @Test
    fun `quem nao e avisado nao agenda nada`() {
        assertTrue(planned(SWIM, "u-davi").isEmpty())
    }

    // F2.2, critérios 4 e 5: o aviso de uma consulta acompanha o horário do evento.
    private fun visitData(startsAt: String?): ReminderData {
        val reminder =
            localRow(
                "r-consulta",
                "origin" to text("event"),
                "linked_id" to text("ev-consulta"),
                "lead_minutes" to JsonPrimitive(60),
                "recipient_user_ids" to texts("u-ana"),
            )
        val events =
            if (startsAt == null) {
                emptyList()
            } else {
                val start = Instant.parse(startsAt)
                listOf(
                    localRow(
                        "ev-consulta",
                        "title" to text("Consulta · Dra. Lia"),
                        "starts_at" to text(startsAt),
                        "ends_at" to text(start.plus(Duration.ofMinutes(60)).toString()),
                        "health_person_id" to text("p-ana"),
                        "source_kind" to text("appointment"),
                        "source_id" to text("a1"),
                    ),
                )
            }
        return ReminderData(reminders = listOf(reminder), events = events)
    }

    private fun visitPlan(
        data: ReminderData,
        now: Instant,
    ) = plan(data, "u-ana", now.minus(WINDOW), now.plus(WINDOW), HOME, false)

    @Test
    fun `criterio 4 - consulta remarcada toca no horario novo e o aviso velho sai`() {
        val now = Instant.parse("2027-06-17T12:00:00Z")
        // 15:00 em São Paulo; aviso 1 h antes.
        val first = reconcile(visitPlan(visitData("2027-06-18T18:00:00.000Z"), now), emptyList(), now)
        assertEquals(listOf(Instant.parse("2027-06-18T17:00:00Z")), first.wake)

        // Remarcada para 16:00.
        val moved = reconcile(visitPlan(visitData("2027-06-18T19:00:00.000Z"), now), first.save, now)

        assertEquals(listOf(Instant.parse("2027-06-18T18:00:00Z")), moved.wake)
        assertEquals(first.save.map { it.tag }, moved.remove)
    }

    @Test
    fun `criterio 5 - consulta apagada nao toca mais`() {
        val now = Instant.parse("2027-06-17T12:00:00Z")
        val first = reconcile(visitPlan(visitData("2027-06-18T18:00:00.000Z"), now), emptyList(), now)

        val gone = reconcile(visitPlan(visitData(null), now), first.save, now)

        assertTrue(gone.wake.isEmpty())
        assertEquals(first.save.map { it.tag }, gone.remove)
    }

    @Test
    fun `adiado toca de novo 10 minutos depois`() {
        val rang = reconcile(planned(SWIM), emptyList(), SWIM).save.single { it.fired }
        val later = SWIM.plusSeconds(600)
        val snoozed = rang.copy(fireAt = later.toEpochMilli(), fired = false, snoozed = true)

        val waiting = reconcile(planned(SWIM), listOf(snoozed), SWIM)
        assertTrue(waiting.ring.isEmpty())
        assertTrue(later in waiting.wake)

        assertEquals(1, reconcile(planned(later), listOf(snoozed), later).ring.size)
    }

    @Test
    fun `aniversario avisa na vespera`() {
        val clara = localRow("p-clara", "name" to text("Clara Souza"), "birth_date" to text("2017-07-21"))
        val from = Instant.parse("2027-07-20T00:00:00Z")

        val found = plan(ReminderData(people = listOf(clara)), "u-ana", from, from.plusSeconds(86400), HOME, true)

        assertEquals("Amanhã é aniversário de Clara · 10 anos", found.single().title)
        assertEquals(Instant.parse("2027-07-20T12:00:00Z"), found.single().at)
    }

    private val store = Store()
    private val engine = SyncEngine(store)

    private fun taskData(vararg taskValues: Pair<String, kotlinx.serialization.json.JsonElement>): ReminderData {
        val task = LocalRow("t", mapOf(*taskValues), isNew = false, entity = TASK)
        store.rows["t"] = task
        val reminder = localRow("r", "origin" to text("task"), "linked_id" to text("t"))
        return ReminderData(reminders = listOf(reminder), tasks = listOf(task))
    }

    @Test
    fun `feito num lembrete de tarefa marca a tarefa`() {
        val data = taskData("title" to text("Assinar a agenda escolar"), "due_date" to text("2027-06-11"))
        val key = Instant.parse("2027-06-11T12:00:00Z")

        markDone(engine, data, "r", key, "u-ana", key, HOME)

        assertEquals("u-ana", store.rows.getValue("t").text("done_by"))
        assertEquals(listOf(REMINDER_ACK, TASK), store.queue.map { it.entity })
    }

    @Test
    fun `feito numa tarefa repetida marca so aquela data`() {
        val weekly = kotlinx.serialization.json.JsonObject(mapOf("freq" to text("weekly")))
        val data = taskData("due_date" to text("2027-06-10"), "recurrence" to weekly)
        val key = Instant.parse("2027-06-10T12:00:00Z")

        markDone(engine, data, "r", key, "u-bruno", key, HOME)

        val completion = store.rows.values.single { it.entity == TASK_COMPLETION }
        assertEquals("2027-06-10", completion.text("occurrence_date"))
    }

    @Test
    fun `dispensar nao marca a tarefa`() {
        val key = Instant.parse("2027-06-11T12:00:00Z")

        dismiss(engine, "r", key, "u-ana", key)

        assertEquals(listOf(REMINDER_ACK), store.queue.map { it.entity })
        assertEquals(
            DISMISSED,
            store.queue
                .single()
                .fields
                .getValue("action")
                .let { (it as JsonPrimitive).content },
        )
    }

    @Test
    fun `marca recusada some sem aviso`() =
        runTest {
            dismiss(engine, "r", SWIM, "u-ana", SWIM)

            engine.sync(House("forbidden"))

            assertTrue(store.notices.isEmpty())
            assertTrue(store.rows.isEmpty())
        }

    @Test
    fun `aviso de evento recusado nao some calado`() =
        runTest {
            engine.write(null, mapOf("origin" to text("event"), "linked_id" to text("e")), REMINDER)

            engine.sync(House("invalid"))

            assertEquals(
                listOf("Um aviso não entrou na casa: confira em Lembretes quem vai ser avisado."),
                store.notices,
            )
        }

    @Test
    fun `lembrete manual recusado avisa`() =
        runTest {
            engine.write(null, mapOf("origin" to text("manual"), "title" to text("Regar")), REMINDER)

            engine.sync(House("forbidden"))

            assertEquals(listOf("O lembrete “Regar” não entrou na casa."), store.notices)
        }
}
