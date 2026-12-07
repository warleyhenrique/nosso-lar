package lar.app

import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import lar.app.sync.LocalRow
import lar.app.sync.SyncEngine
import lar.app.sync.TASK_COMPLETION
import lar.app.tasks.Freq
import lar.app.tasks.Recurrence
import lar.app.tasks.TaskDraft
import lar.app.tasks.allDoneToday
import lar.app.tasks.completionFields
import lar.app.tasks.currentTasks
import lar.app.tasks.doneEntries
import lar.app.tasks.draftFields
import lar.app.tasks.overdue
import lar.app.tasks.pack
import lar.app.tasks.toJson
import lar.app.tasks.unpackDraft
import lar.app.ui.repeatDetail
import lar.app.ui.repeatText
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Quinta, 10/06/2027, 12:00 na casa. */
private val NOW = Instant.parse("2027-06-10T15:00:00Z")
private val TOMORROW = Instant.parse("2027-06-11T15:00:00Z")
private val TODAY = LocalDate.of(2027, 6, 10)
private val THURSDAYS = Recurrence(Freq.Weekly, byweekday = setOf(DayOfWeek.THURSDAY))
private val DAILY = Recurrence(Freq.Daily)

private fun repeating(
    id: String,
    rule: Recurrence,
    due: LocalDate = TODAY,
) = LocalRow(
    id,
    mapOf<String, JsonElement>(
        "title" to JsonPrimitive(id),
        "due_date" to JsonPrimitive(due.toString()),
        "recurrence" to rule.toJson(),
    ),
)

private fun completion(
    taskId: String,
    date: LocalDate,
    skipped: Boolean = false,
    at: Instant = NOW,
) = LocalRow("c-$taskId-$date", completionFields(taskId, date, skipped, "u-ana", at))

private fun LocalRow.due() = text("due_date")

class TaskRepeatTest {
    private val trash = repeating("Levar o lixo", THURSDAYS)

    @Test
    fun `criterio 1 - aparece hoje e, marcada, a proxima e a de 17`() {
        assertEquals("2027-06-10", currentTasks(listOf(trash), emptyList()).single().due())
        val marked = listOf(completion(trash.id, TODAY))
        assertEquals("2027-06-17", currentTasks(listOf(trash), marked).single().due())
    }

    @Test
    fun `criterio 2 - atrasada no dia seguinte, e pular a tira sem marcar como feita`() {
        assertTrue(overdue(currentTasks(listOf(trash), emptyList()).single(), TOMORROW))
        val skipped = listOf(completion(trash.id, TODAY, skipped = true, at = TOMORROW))
        assertFalse(overdue(currentTasks(listOf(trash), skipped).single(), TOMORROW))
        // Pular não conta como feita.
        assertFalse(allDoneToday(currentTasks(listOf(trash), skipped), TOMORROW, skipped))
    }

    @Test
    fun `varias atrasadas saem uma de cada vez, e marcar adiante nao esconde as anteriores`() {
        val dog = repeating("Cachorro", DAILY, TODAY.minusDays(2))
        val marks = listOf(completion(dog.id, TODAY.minusDays(2)), completion(dog.id, TODAY))
        assertEquals("2027-06-09", currentTasks(listOf(dog), marks).single().due())
    }

    @Test
    fun `sem ocorrencia aberta sai da lista, e as conclusoes ficam em Feitas`() {
        val once = repeating("Uma vez", DAILY.copy(count = 1))
        val marks = listOf(completion(once.id, TODAY))
        assertTrue(currentTasks(listOf(once), marks).isEmpty())
        assertEquals(listOf(once.id), doneEntries(listOf(once), marks, NOW, all = false).map { it.task.id })
    }

    @Test
    fun `mudar a regra salta o prazo, e tirar deixa o da ocorrencia aberta`() {
        val before = TaskDraft(title = "x", date = LocalDate.of(2027, 6, 3), repeat = THURSDAYS)
        val mondays = THURSDAYS.copy(byweekday = setOf(DayOfWeek.MONDAY))
        val changed = draftFields(before, before.copy(repeat = mondays), TODAY)
        assertEquals(JsonPrimitive("2027-06-14"), changed["due_date"])
        assertEquals(mondays.toJson(), changed["recurrence"])

        val removed = draftFields(before, before.copy(repeat = null), TODAY)
        assertEquals(JsonPrimitive("2027-06-03"), removed["due_date"])
        assertEquals(JsonNull, removed["recurrence"])

        // Quem mexe no prazo manda nele, e sem mudar nada, nada vai.
        val moved = draftFields(before, before.copy(date = TODAY, repeat = mondays), TODAY)
        assertEquals(JsonPrimitive("2027-06-10"), moved["due_date"])
        assertTrue(draftFields(before, before, TODAY).isEmpty())
        assertEquals(before, unpackDraft(before.pack()))
    }

    @Test
    fun `os textos da repeticao`() {
        assertEquals("Todo dia", repeatText(DAILY))
        assertEquals("A cada 2 semanas", repeatText(THURSDAYS.copy(interval = 2)))
        val workdays = Recurrence(Freq.Weekly, byweekday = (1..5).map(DayOfWeek::of).toSet())
        assertEquals("Seg a sex", repeatText(workdays))
        assertEquals("Toda semana: qui, 10 vezes", repeatDetail(THURSDAYS.copy(count = 10), TODAY))
        val ends = DAILY.copy(until = LocalDate.of(2027, 12, 18))
        assertEquals("Todo dia, até 18/12/2027", repeatDetail(ends, TODAY))
    }

    @Test
    fun `cenario 15 - a ocorrencia que outro marcou some sem aviso, e outra recusa avisa`() =
        runTest {
            for ((reason, notices) in listOf("invalid" to 0, "forbidden" to 1)) {
                val store = Store()
                val engine = SyncEngine(store)
                val id = engine.write(null, completionFields("t", TODAY, false, "u-ana", NOW), TASK_COMPLETION)

                engine.sync(House(reason = reason))

                assertFalse(id in store.rows)
                assertEquals(notices, store.notices.size, reason)
            }
        }

    @Test
    fun `a conclusao leva a tarefa, a data e quem marcou`() {
        val fields = completionFields("t", TODAY, true, "u-ana", NOW)
        assertEquals(
            setOf("task_id", "occurrence_date", "skipped", "done_at", "done_by"),
            fields.keys,
        )
    }
}
