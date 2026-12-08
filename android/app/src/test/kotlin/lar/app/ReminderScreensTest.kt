package lar.app

import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import lar.app.agenda.NEW_EVENT
import lar.app.agenda.Operation
import lar.app.agenda.perform
import lar.app.reminders.DONE
import lar.app.reminders.FROM_EVENT
import lar.app.reminders.ManualDraft
import lar.app.reminders.PAST_TIME
import lar.app.reminders.ReminderData
import lar.app.reminders.ackFields
import lar.app.reminders.leftBehind
import lar.app.reminders.listing
import lar.app.reminders.manualFields
import lar.app.reminders.manualProblem
import lar.app.reminders.ownReminder
import lar.app.reminders.past
import lar.app.reminders.ringsText
import lar.app.reminders.warnOperation
import lar.app.reminders.warnsText
import lar.app.sync.EVENT
import lar.app.sync.LocalRow
import lar.app.sync.REMINDER
import lar.app.sync.SyncEngine
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

private val HOME: ZoneId = ZoneId.of("America/Sao_Paulo")

/** Quinta, 10/06/2027, 12:00 na casa. */
private val NOW: Instant = Instant.parse("2027-06-10T15:00:00Z")

class ReminderScreensTest {
    private val users = listOf("ana", "bruno").map { localRow("u-$it", "person_id" to text("p-$it")) }
    private val people =
        listOf(localRow("p-ana", "nickname" to text("Ana")), localRow("p-bruno", "nickname" to text("Bruno")))

    private val laundry =
        ManualDraft(
            title = "Tirar a roupa da máquina",
            date = LocalDate.of(2027, 6, 10),
            time = LocalTime.of(20, 0),
            recipients = listOf("u-bruno"),
        )

    @Test
    fun `quem e avisado, em palavras`() {
        assertEquals("avisa você e Bruno", warnsText(listOf("u-bruno", "u-ana"), "u-ana", users, people))
        assertEquals("Toca no seu celular e no de Bruno", ringsText(listOf("u-ana", "u-bruno"), "u-ana", users, people))
        assertEquals("Toca no seu celular", ringsText(listOf("u-ana"), "u-ana", users, people))
        assertEquals("Toca no celular de Bruno", ringsText(listOf("u-bruno"), "u-ana", users, people))
    }

    @Test
    fun `serie dividida - diz de quem e o aviso que nao passou`() {
        val warn = { creator: String ->
            localRow("r-$creator", "linked_id" to text("e"), "created_by" to text(creator))
        }

        assertEquals(
            "O aviso criado por Bruno não passou para a série nova. Se precisar, crie o aviso de novo.",
            leftBehind(listOf(warn("u-ana"), warn("u-bruno")), "e", "u-ana", users, people),
        )
        // O meu passa; o de outro evento não conta.
        assertNull(leftBehind(listOf(warn("u-ana")), "e", "u-ana", users, people))
        assertNull(leftBehind(listOf(warn("u-bruno")), "outro", "u-ana", users, people))
    }

    @Test
    fun `hora que ja passou nao entra`() {
        assertNull(manualProblem(null, laundry, NOW))
        assertEquals(PAST_TIME, manualProblem(null, laundry.copy(time = LocalTime.of(9, 0)), NOW))
        // Mudar só o título de um que já tocou continua possível.
        val old = laundry.copy(time = LocalTime.of(9, 0))
        assertNull(manualProblem(old, old.copy(title = "outro"), NOW))
    }

    @Test
    fun `uma vez e repetido gravam os quatro campos de quando`() {
        val once = manualFields(null, laundry)
        assertEquals(JsonPrimitive("2027-06-10T23:00:00.000Z"), once["fires_at"])
        assertEquals(JsonNull, once["recurrence"])

        val weekly = laundry.copy(repeat = lar.app.tasks.Recurrence(lar.app.tasks.Freq.Weekly))
        val repeated = manualFields(laundry, weekly)
        assertEquals(setOf("fires_at", "time_of_day", "start_date", "recurrence"), repeated.keys)
        assertEquals(JsonPrimitive("20:00"), repeated["time_of_day"])
    }

    @Test
    fun `o aviso do item cria, muda e apaga`() {
        val created = warnOperation(null, FROM_EVENT, "e-1", 30, listOf("u-ana"))!!
        assertNull(created.id)
        assertEquals(JsonPrimitive(30), created.fields!!["lead_minutes"])

        val existing = LocalRow("r-1", created.fields!!)
        assertNull(warnOperation(existing, FROM_EVENT, "e-1", 30, listOf("u-ana")))
        assertEquals(
            setOf("lead_minutes"),
            warnOperation(existing, FROM_EVENT, "e-1", 60, listOf("u-ana"))!!.fields!!.keys,
        )
        assertEquals(Operation(REMINDER, "r-1", null), warnOperation(existing, FROM_EVENT, "e-1", null, emptyList()))
    }

    @Test
    fun `o meu aviso e o que eu criei`() {
        val theirs = localRow("r-1", "linked_id" to text("e-1"), "created_by" to text("u-bruno"))
        val mine = localRow("r-2", "linked_id" to text("e-1"), "created_by" to text("u-ana"))
        val fresh = LocalRow("r-3", mapOf("linked_id" to text("e-2")), isNew = true)

        assertEquals("r-2", ownReminder(listOf(theirs, mine, fresh), "e-1", "u-ana")?.id)
        assertEquals("r-3", ownReminder(listOf(theirs, mine, fresh), "e-2", "u-ana")?.id)
        assertNull(ownReminder(listOf(theirs), "e-1", "u-ana"))
    }

    @Test
    fun `evento novo com aviso liga o lembrete ao evento criado`() {
        val store = Store()
        val operations =
            listOfNotNull(
                Operation(EVENT, null, mapOf("title" to text("Reunião de pais"))),
                warnOperation(null, FROM_EVENT, NEW_EVENT, 30, listOf("u-ana", "u-bruno")),
            )

        perform(store, SyncEngine(store), operations)

        val event = store.rows.values.single { it.entity == EVENT }
        assertEquals(
            event.id,
            store.rows.values
                .single { it.entity == REMINDER }
                .text("linked_id"),
        )
    }

    private fun reminder(
        id: String,
        firesAt: String,
        vararg recipients: String,
    ) = localRow(
        id,
        "origin" to text("manual"),
        "title" to text(id),
        "fires_at" to text(firesAt),
        "recipient_user_ids" to texts(*recipients),
    )

    @Test
    fun `a lista separa hoje, amanha, a semana e o que vem depois`() {
        val data =
            ReminderData(
                reminders =
                    listOf(
                        reminder("hoje", "2027-06-10T23:00:00.000Z", "u-ana"),
                        reminder("amanha", "2027-06-11T23:00:00.000Z", "u-ana"),
                        reminder("semana", "2027-06-15T23:00:00.000Z", "u-ana"),
                        reminder("longe", "2027-08-01T12:00:00.000Z", "u-ana"),
                        reminder("do-bruno", "2027-06-10T23:00:00.000Z", "u-bruno"),
                    ),
            )

        val mine = listing(data, "u-ana", NOW, HOME, onlyMine = true, birthdays = false)

        assertEquals(listOf("hoje"), mine.today.map { it.firing.title })
        assertEquals(listOf("amanha"), mine.tomorrow.map { it.firing.title })
        assertEquals(listOf("semana"), mine.week.map { it.firing.title })
        assertEquals(listOf("longe"), mine.later.map { it.firing.title })
        assertEquals(2, listing(data, "u-ana", NOW, HOME, onlyMine = false, birthdays = false).today.size)
    }

    @Test
    fun `o de ontem fica em Passados, com o que foi feito`() {
        val key = Instant.parse("2027-06-09T23:00:00Z")
        val data =
            ReminderData(
                reminders = listOf(reminder("ontem", "2027-06-09T23:00:00.000Z", "u-ana")),
                acks = listOf(LocalRow("a", ackFields("ontem", key, DONE, "u-bruno", key))),
            )

        assertTrue(listing(data, "u-ana", NOW, HOME, true, false).today.isEmpty())
        assertEquals("feito", past(data, "u-ana", NOW, HOME, true).single().status)
    }

    @Test
    fun `lembrete de item que o celular nao tem nao aparece`() {
        val orphan =
            localRow(
                "r",
                "origin" to text("task"),
                "linked_id" to text("sumiu"),
                "active" to JsonPrimitive(false),
                "recipient_user_ids" to texts("u-ana"),
            )

        val shown = listing(ReminderData(reminders = listOf(orphan)), "u-ana", NOW, HOME, true, false)

        assertTrue(shown.paused.isEmpty() && shown.empty)
    }

    @Test
    fun `a repeticao guardada volta para o formulario`() {
        val weekly = JsonObject(mapOf("freq" to text("weekly"), "byweekday" to texts("we", "fr")))
        val row =
            localRow(
                "r",
                "title" to text("Natação: levar touca"),
                "time_of_day" to text("16:30"),
                "start_date" to text("2027-06-09"),
                "recurrence" to weekly,
            )

        val draft = lar.app.reminders.manualDraftOf(row)!!

        assertEquals(LocalTime.of(16, 30), draft.time)
        assertEquals(2, draft.repeat!!.byweekday.size)
    }
}
