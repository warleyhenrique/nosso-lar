package lar.app

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import lar.app.people.idList
import lar.app.sync.LocalRow
import lar.app.tasks.Grouping
import lar.app.tasks.TaskDraft
import lar.app.tasks.allDoneToday
import lar.app.tasks.canUnmark
import lar.app.tasks.doneFields
import lar.app.tasks.doneTasks
import lar.app.tasks.draftFields
import lar.app.tasks.homeNow
import lar.app.tasks.orderTasks
import lar.app.tasks.overdue
import lar.app.tasks.pack
import lar.app.tasks.sections
import lar.app.tasks.unpackDraft
import lar.app.tasks.withTag
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Quinta, 10/06/2027, 12:00 na casa (15:00 em UTC). */
private val NOW = Instant.parse("2027-06-10T15:00:00Z")

private fun row(
    id: String,
    vararg values: Pair<String, String>,
) = LocalRow(id, values.associate { (field, value) -> field to JsonPrimitive(value) })

private fun task(
    title: String,
    vararg values: Pair<String, String>,
    tags: List<String> = emptyList(),
): LocalRow {
    val fields = mutableMapOf<String, JsonElement>("title" to JsonPrimitive(title))
    values.forEach { (field, value) -> fields[field] = JsonPrimitive(value) }
    if (tags.isNotEmpty()) fields["tag_ids"] = idList(tags)
    return LocalRow(title, fields)
}

private val people =
    listOf(
        row("p-ana", "nickname" to "Ana"),
        row("p-bruno", "nickname" to "Bruno"),
    )
private val groups = listOf(row("g-filhos", "name" to "filhos"))
private val tags = listOf(row("t-casa", "name" to "casa"), row("t-escola", "name" to "escola"))

class TaskRulesTest {
    @Test
    fun `hoje e o dia da casa, nao o do UTC`() {
        // 23:30 de 10/06 na casa já é 11/06 em UTC.
        val night = Instant.parse("2027-06-11T02:30:00Z")
        assertEquals(LocalDate.of(2027, 6, 10), homeNow(night).toLocalDate())
        assertFalse(overdue(task("x", "due_date" to "2027-06-10"), night))
        assertTrue(canUnmark(task("x", "done_at" to "2027-06-10T13:00:00Z"), "admin", "u-ana", night))
    }

    @Test
    fun `atrasada e antes de hoje, ou hoje com a hora passada`() {
        assertTrue(overdue(task("x", "due_date" to "2027-06-09"), NOW))
        assertFalse(overdue(task("x", "due_date" to "2027-06-10"), NOW))
        assertTrue(overdue(task("x", "due_date" to "2027-06-10", "due_time" to "11:59"), NOW))
        assertFalse(overdue(task("x", "due_date" to "2027-06-10", "due_time" to "12:00"), NOW))
        assertFalse(overdue(task("x"), NOW))
        assertFalse(overdue(task("x", "due_date" to "2027-06-09", "done_at" to "2027-06-10T12:00:00Z"), NOW))
    }

    @Test
    fun `por data, a semana vai ate domingo`() {
        val open =
            listOf(
                task("sem data"),
                task("depois", "due_date" to "2027-06-14"),
                task("domingo", "due_date" to "2027-06-13"),
                task("amanha", "due_date" to "2027-06-11"),
                task("hoje", "due_date" to "2027-06-10"),
                task("atrasada", "due_date" to "2027-06-09"),
            )
        val blocks = sections(Grouping.Date, open, people, groups, tags, NOW, everyone = false)
        assertEquals(
            listOf("Atrasadas", "Hoje", "Amanhã", "Esta semana", "Depois", "Sem data"),
            blocks.map { it.title },
        )
        assertEquals(
            listOf("atrasada", "hoje", "amanha", "domingo", "depois", "sem data"),
            blocks.flatMap { block -> block.tasks.map { it.id } },
        )
    }

    @Test
    fun `por pessoa, depois os grupos, e o que o celular nao conhece fica sem dono`() {
        val open =
            listOf(
                task("lixo", "assignee_person_id" to "p-bruno"),
                task("cachorro", "assignee_group_id" to "g-filhos"),
                task("conta"),
                task("de quem sumiu", "assignee_person_id" to "p-x"),
            )
        val blocks = sections(Grouping.Person, open, people, groups, tags, NOW, everyone = true)
        assertEquals(listOf("Ana", "Bruno", "filhos", "Sem dono"), blocks.map { it.title })
        assertEquals(emptyList(), blocks[0].tasks)
        assertEquals(listOf("conta", "de quem sumiu"), blocks[3].tasks.map { it.id })

        val few = sections(Grouping.Person, open, people, groups, tags, NOW, everyone = false)
        assertEquals(listOf("Bruno", "filhos", "Sem dono"), few.map { it.title })
    }

    @Test
    fun `criterio 6, por etiqueta junta as da escola`() {
        val open =
            listOf(
                task("Assinar a agenda escolar", tags = listOf("t-escola")),
                task("Arrumar a mochila", tags = listOf("t-escola", "t-casa")),
                task("Pagar a conta", tags = listOf("t-desconhecida")),
            )
        val blocks = sections(Grouping.Tag, open, people, groups, tags, NOW, everyone = false)
        assertEquals(listOf("casa", "escola", "Sem etiqueta"), blocks.map { it.title })
        assertEquals(listOf("Arrumar a mochila", "Assinar a agenda escolar"), blocks[1].tasks.map { it.id })
        assertEquals(listOf("Pagar a conta"), blocks[2].tasks.map { it.id })
        assertEquals(listOf("Arrumar a mochila"), withTag(open, "t-casa").map { it.id })
    }

    @Test
    fun `feita fica 7 dias em Feitas, e depois so no filtro`() {
        val list =
            listOf(
                task("velha", "done_at" to "2027-06-03T15:00:00Z"),
                task("no limite", "done_at" to "2027-06-04T15:00:00Z"),
                task("hoje", "done_at" to "2027-06-10T14:00:00Z"),
                task("aberta"),
            )
        assertEquals(listOf("hoje", "no limite"), doneTasks(list, NOW, all = false).map { it.id })
        assertEquals(listOf("hoje", "no limite", "velha"), doneTasks(list, NOW, all = true).map { it.id })
    }

    @Test
    fun `tudo feito por hoje`() {
        val marked = task("feita", "done_at" to "2027-06-10T14:00:00Z")
        assertTrue(allDoneToday(listOf(marked, task("depois", "due_date" to "2027-06-11")), NOW))
        assertFalse(allDoneToday(listOf(marked, task("de hoje", "due_date" to "2027-06-10")), NOW))
        assertFalse(allDoneToday(listOf(task("depois", "due_date" to "2027-06-11")), NOW))
    }

    @Test
    fun `desmarcar so no mesmo dia, e a crianca so o que ela marcou`() {
        val byClara = task("x", "done_at" to "2027-06-10T13:00:00Z", "done_by" to "u-clara")
        val yesterday = task("x", "done_at" to "2027-06-09T13:00:00Z", "done_by" to "u-clara")
        assertTrue(canUnmark(byClara, "member", "u-ana", NOW))
        assertFalse(canUnmark(yesterday, "admin", "u-ana", NOW))
        assertTrue(canUnmark(byClara, "child", "u-clara", NOW))
        assertFalse(canUnmark(byClara, "child", "u-davi", NOW))
    }

    @Test
    fun `marcar leva quando e quem, desmarcar apaga os dois`() {
        assertEquals(
            mapOf("done_at" to JsonPrimitive("2027-06-10T15:00:00Z"), "done_by" to JsonPrimitive("u-ana")),
            doneFields(true, "u-ana", NOW),
        )
        assertEquals(setOf("done_at"), doneFields(true, null, NOW).keys)
        assertEquals(mapOf("done_at" to JsonNull, "done_by" to JsonNull), doneFields(false, "u-ana", NOW))
    }

    @Test
    fun `tarefa nova leva so o preenchido, e a hora so com data`() {
        val draft = TaskDraft(title = " Levar o lixo ", personId = "p-bruno", time = LocalTime.of(18, 0))
        assertEquals(
            mapOf("title" to JsonPrimitive("Levar o lixo"), "assignee_person_id" to JsonPrimitive("p-bruno")),
            draftFields(null, draft),
        )
    }

    @Test
    fun `na ordem por titulo o acento nao vai para o fim`() {
        val list = listOf(task("Zerar a caixa"), task("Água nas plantas"), task("Banho no cachorro"))
        assertEquals(
            listOf("Água nas plantas", "Banho no cachorro", "Zerar a caixa"),
            orderTasks(list).map { it.id },
        )
    }

    @Test
    fun `o rascunho guardado volta igual`() {
        val full =
            TaskDraft("x", "a, b\nc", null, "g-filhos", LocalDate.of(2027, 6, 11), LocalTime.of(9, 5), listOf("t-casa"))
        assertEquals(full, unpackDraft(full.pack()))
        assertEquals(TaskDraft(), unpackDraft(TaskDraft().pack()))
    }

    @Test
    fun `editar leva so o que mudou, e quem faz em par`() {
        val before = TaskDraft(title = "x", personId = "p-ana", date = LocalDate.of(2027, 6, 11))
        assertEquals(emptyMap(), draftFields(before, before))
        assertEquals(
            mapOf("assignee_person_id" to JsonNull, "assignee_group_id" to JsonPrimitive("g-filhos")),
            draftFields(before, before.copy(personId = null, groupId = "g-filhos")),
        )
        assertEquals(mapOf("due_date" to JsonNull), draftFields(before, before.copy(date = null)))
    }
}
