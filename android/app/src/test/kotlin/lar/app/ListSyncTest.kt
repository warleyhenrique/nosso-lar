package lar.app

import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import lar.app.lists.checked
import lar.app.lists.markFields
import lar.app.sync.Incoming
import lar.app.sync.LIST_FAVORITE
import lar.app.sync.LIST_ITEM
import lar.app.sync.LocalRow
import lar.app.sync.Outcome
import lar.app.sync.Page
import lar.app.sync.PendingMutation
import lar.app.sync.SyncEngine
import lar.app.sync.SyncStore
import lar.app.sync.SyncTransport
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

internal class Store : SyncStore {
    val rows = mutableMapOf<String, LocalRow>()
    val queue = mutableListOf<PendingMutation>()
    val notices = mutableListOf<String>()
    override var cursor = 0L

    override fun <T> transaction(block: () -> T): T = block()

    override fun row(
        entity: String,
        id: String,
    ) = rows[id]?.takeIf { it.entity == entity }

    override fun save(row: LocalRow) {
        rows[row.id] = row
    }

    override fun drop(
        entity: String,
        id: String,
    ) {
        rows.remove(id)
        queue.removeAll { it.entityId == id }
    }

    override fun pending(limit: Int) = queue.take(limit)

    override fun pendingFor(entityId: String) = queue.filter { it.entityId == entityId }

    override fun add(change: PendingMutation) {
        queue.add(change)
    }

    override fun remove(changeId: String) {
        queue.removeAll { it.changeId == changeId }
    }

    override fun notify(message: String) {
        notices.add(message)
    }
}

/** Uma casa que recusa com o motivo dado, ou aceita sem dar versão a quem e quando marcou (item ou tarefa). */
internal class House(
    private val reason: String? = null,
    private val changes: List<Incoming> = emptyList(),
) : SyncTransport {
    override suspend fun push(changes: List<PendingMutation>) =
        changes.map { change ->
            val versions =
                change.fields.keys
                    .filterNot { it.startsWith("checked_") || it.startsWith("done_") }
                    .associateWith { 1L }
            Outcome(change.changeId, accepted = reason == null, versions = versions, reason = reason)
        }

    override suspend fun pull(after: Long) = Page(changes, after, hasMore = false)
}

class ListSyncTest {
    private val store = Store()
    private val engine = SyncEngine(store)

    private fun add(
        text: String,
        entity: String = LIST_ITEM,
    ) = engine.write(null, mapOf("list_id" to JsonPrimitive("mercado"), "text" to JsonPrimitive(text)), entity)

    @Test
    fun `criterio 1 - o item marcado sem sinal ja aparece como pego e espera na fila`() {
        val milk = add("leite")
        engine.write(milk, markFields(true, "bruno"), LIST_ITEM)

        val row = store.rows.getValue(milk)
        assertTrue(row.checked())
        assertEquals("bruno", row.text("checked_by"))
        assertEquals(2, store.queue.size)
    }

    @Test
    fun `marcar o que ja esta marcado nao entra na fila`() {
        val milk = add("leite")
        engine.write(milk, markFields(true, "bruno"), LIST_ITEM)
        engine.write(milk, markFields(true, "bruno", java.time.Instant.EPOCH), LIST_ITEM)

        assertEquals(2, store.queue.size)
    }

    @Test
    fun `quem marcou passa a ser o que a casa disser`() =
        runTest {
            val milk = add("leite")
            engine.write(milk, markFields(true, "bruno"), LIST_ITEM)
            val fromHouse = JsonObject(mapOf("checked_by" to JsonPrimitive("ana")))
            val change = Incoming(milk, "upsert", fromHouse, mapOf("checked_by" to 2L), LIST_ITEM)

            engine.sync(House(changes = listOf(change)))

            assertEquals("ana", store.rows.getValue(milk).text("checked_by"))
        }

    @Test
    fun `item de outro celular entra pelo texto, sem nome`() =
        runTest {
            val fields = JsonObject(mapOf("list_id" to JsonPrimitive("mercado"), "text" to JsonPrimitive("pão")))
            val change = Incoming("p", "upsert", fields, mapOf("list_id" to 1L, "text" to 1L), LIST_ITEM)

            engine.sync(House(changes = listOf(change)))

            assertEquals("pão", store.rows["p"]?.text("text"))
        }

    @Test
    fun `o uso que chega pelo pull substitui o do celular`() =
        runTest {
            val milk = add("leite", LIST_FAVORITE)
            engine.sync(House())
            val change =
                Incoming(
                    milk,
                    "upsert",
                    JsonObject(mapOf("use_count" to JsonPrimitive(4))),
                    mapOf("use_count" to 9L),
                    LIST_FAVORITE,
                )

            engine.sync(House(changes = listOf(change)))

            assertEquals("4", store.rows.getValue(milk).text("use_count"))
        }

    @Test
    fun `item novo recusado some e avisa, favorito repetido some calado`() =
        runTest {
            add("leite")
            add("café", LIST_FAVORITE)

            engine.sync(House(reason = "invalid"))

            assertTrue(store.rows.isEmpty())
            assertEquals(listOf("O item “leite” não entrou na lista."), store.notices)
        }
}
