package lar.app

import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import lar.app.sync.Incoming
import lar.app.sync.SyncEngine
import lar.app.sync.TAG
import lar.app.sync.TASK
import lar.app.tasks.doneFields
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

private val AT = Instant.parse("2027-06-10T15:00:00Z")

class TaskSyncTest {
    private val store = Store()
    private val engine = SyncEngine(store)

    /** Uma tarefa que a casa já aceitou. */
    private suspend fun accepted(vararg values: Pair<String, String>): String {
        val fields = values.associate { (field, value) -> field to JsonPrimitive(value) }
        val id = engine.write(null, fields, TASK)
        engine.sync(House())
        return id
    }

    @Test
    fun `criterio 7 - marcada sem rede e o titulo novo da casa ficam os dois`() =
        runTest {
            val id = accepted("title" to "Assinar a agenda escolar")
            engine.write(id, doneFields(true, "u-bruno", AT), TASK)
            val fields = JsonObject(mapOf("title" to JsonPrimitive("Assinar a agenda")))
            val renamed = Incoming(id, "upsert", fields, mapOf("title" to 2L), TASK)

            engine.sync(House(changes = listOf(renamed)))

            val row = store.rows.getValue(id)
            assertEquals("Assinar a agenda", row.text("title"))
            assertEquals("u-bruno", row.text("done_by"))
            assertEquals(AT.toString(), row.text("done_at"))
        }

    @Test
    fun `quem marcou nunca vai sozinho`() =
        runTest {
            val id = accepted("title" to "x")
            engine.write(id, doneFields(true, "u-bruno", AT), TASK)
            engine.write(id, doneFields(true, "u-ana", AT), TASK)

            assertEquals(1, store.queue.size)
        }

    @Test
    fun `quem faz vai em par numa tarefa que a casa ja tem`() =
        runTest {
            val id = accepted("title" to "x", "assignee_person_id" to "p-ana")

            engine.write(
                id,
                mapOf("assignee_person_id" to JsonPrimitive("p-bruno"), "assignee_group_id" to JsonNull),
                TASK,
            )

            assertEquals(
                setOf("assignee_person_id", "assignee_group_id"),
                store.queue
                    .single()
                    .fields.keys,
            )
        }

    @Test
    fun `a tarefa que deixa de ser da crianca some do celular`() =
        runTest {
            val id = accepted("title" to "Arrumar a mochila")

            engine.sync(House(changes = listOf(Incoming(id, "revoke", JsonObject(emptyMap()), emptyMap(), TASK))))

            assertNull(store.rows[id])
        }

    @Test
    fun `tarefa nova recusada some e avisa`() =
        runTest {
            engine.write(null, mapOf("title" to JsonPrimitive("Lavar o carro")), TASK)

            engine.sync(House(reason = "forbidden"))

            assertTrue(store.rows.isEmpty())
            assertEquals(listOf("A tarefa “Lavar o carro” não entrou na casa."), store.notices)
        }

    @Test
    fun `etiqueta chega pelo pull e nunca e gravada pelo celular`() =
        runTest {
            val fields = JsonObject(mapOf("name" to JsonPrimitive("escola")))

            engine.sync(House(changes = listOf(Incoming("t", "upsert", fields, mapOf("name" to 1L), TAG))))

            assertEquals("escola", store.rows["t"]?.text("name"))
            assertFailsWith<IllegalArgumentException> { engine.write("t", mapOf("name" to JsonNull), TAG) }
        }
}
