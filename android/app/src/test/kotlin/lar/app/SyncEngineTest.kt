package lar.app

import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import lar.app.network.HouseException
import lar.app.sync.Incoming
import lar.app.sync.LocalRow
import lar.app.sync.Outcome
import lar.app.sync.Page
import lar.app.sync.PendingMutation
import lar.app.sync.SyncEngine
import lar.app.sync.SyncStore
import lar.app.sync.SyncTransport
import lar.app.sync.shouldRetry
import lar.app.sync.uuidV7
import java.io.IOException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFails
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

private class FakeSyncStore : SyncStore {
    val people = mutableMapOf<String, LocalRow>()
    val queue = mutableListOf<PendingMutation>()
    val notices = mutableListOf<String>()
    override var cursor = 0L

    override fun <T> transaction(block: () -> T): T = block()

    override fun row(
        entity: String,
        id: String,
    ) = people[id]?.takeIf { it.entity == entity }

    override fun save(row: LocalRow) {
        people[row.id] = row
    }

    override fun drop(
        entity: String,
        id: String,
    ) {
        people.remove(id)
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

/** A casa em memória, com as mesmas regras do servidor (docs/05-sync.md). */
private class FakeServer {
    private class Entry(
        val seq: Long,
        val id: String,
        val fields: Set<String>,
    )

    val people = mutableMapOf<String, MutableMap<String, JsonElement>>()
    private val versions = mutableMapOf<String, MutableMap<String, Long>>()
    private val log = mutableListOf<Entry>()
    private val applied = mutableMapOf<String, Outcome>()
    private val deleted = mutableSetOf<String>()
    val size get() = log.size

    /** Recusa a mudança com este motivo. */
    var refuse: (PendingMutation) -> String? = { null }

    fun delete(id: String) {
        deleted.add(id)
        log.add(Entry(log.size + 1L, id, emptySet()))
    }

    fun write(change: PendingMutation): Outcome {
        applied[change.changeId]?.let { return it }
        val reason = refuse(change) ?: if (change.entityId in deleted) "deleted" else null
        if (reason != null) return Outcome(change.changeId, accepted = false, reason = reason)
        if (change.op == "delete") {
            delete(change.entityId)
            return Outcome(change.changeId, accepted = true)
        }
        val seq = log.size + 1L
        log.add(Entry(seq, change.entityId, change.fields.keys))
        people.getOrPut(change.entityId) { mutableMapOf() }.putAll(change.fields)
        val of = versions.getOrPut(change.entityId) { mutableMapOf() }
        change.fields.keys.forEach { of[it] = seq }
        val outcome = Outcome(change.changeId, accepted = true, versions = change.fields.keys.associateWith { seq })
        applied[change.changeId] = outcome
        return outcome
    }

    fun page(after: Long): Page {
        val changes =
            log.filter { it.seq > after }.map { entry ->
                if (entry.id in deleted) {
                    Incoming(entry.id, "delete", JsonObject(emptyMap()), emptyMap())
                } else {
                    Incoming(
                        entry.id,
                        "upsert",
                        JsonObject(entry.fields.associateWith { people.getValue(entry.id).getValue(it) }),
                        entry.fields.associateWith { versions.getValue(entry.id).getValue(it) },
                    )
                }
            }
        return Page(changes, log.size.toLong(), hasMore = false)
    }
}

private class FakePhone(
    private val server: FakeServer,
    newId: () -> String = { uuidV7().toString() },
) : SyncTransport {
    val store = FakeSyncStore()
    val engine = SyncEngine(store, newId)
    var online = true

    /** A casa grava, mas a resposta não chega. */
    var loseAnswer = false
    var maxBatch = 200
    val sent = mutableListOf<List<PendingMutation>>()

    override suspend fun push(changes: List<PendingMutation>): List<Outcome> {
        if (!online) throw HouseException.Offline(IOException())
        if (changes.size > maxBatch) throw HouseException.Refused("too_large", null, IOException())
        sent.add(changes)
        val outcomes = changes.map(server::write)
        if (loseAnswer) {
            loseAnswer = false
            throw HouseException.Offline(IOException())
        }
        return outcomes
    }

    override suspend fun pull(after: Long): Page {
        if (!online) throw HouseException.Offline(IOException())
        return server.page(after)
    }

    suspend fun sync() = engine.sync(this)

    fun create(name: String) = engine.write(null, text("name" to name))

    fun field(
        id: String,
        name: String,
    ) = store.people[id]?.text(name)
}

private fun text(vararg fields: Pair<String, String?>): Map<String, JsonElement> =
    fields.associate { (key, value) -> key to (value?.let(::JsonPrimitive) ?: JsonNull) }

class SyncEngineTest {
    private val server = FakeServer()
    private val a = FakePhone(server)
    private val b = FakePhone(server)

    @Test
    fun `se a foto nao subiu, a mudanca nao vai`() =
        runTest {
            a.create("Bruno Souza")

            assertFails { a.engine.sync(a) { throw HouseException.Offline(IOException()) } }

            assertTrue(a.sent.isEmpty())
            assertEquals(1, a.store.queue.size)
        }

    @Test
    fun `foto recusada volta a anterior e avisa`() =
        runTest {
            val bruno = a.create("Bruno Souza")
            a.sync()
            server.refuse = { "invalid" }

            a.engine.write(bruno, text("photo_sha256" to "abc"))
            a.sync()

            assertNull(a.field(bruno, "photo_sha256"))
            assertEquals("photo", a.store.people[bruno]?.rejection)
        }

    @Test
    fun `cenario 1, offline e volta`() =
        runTest {
            val bruno = a.create("Bruno Souza")
            a.sync()
            b.sync()

            a.online = false
            val created = listOf("Helena Prado", "Davi Souza", "Clara Souza").map { a.create(it) }
            a.engine.write(bruno, text("nickname" to "Bru"))
            a.engine.write(bruno, text("phone" to "11 90000-0000"))
            assertFails { a.sync() }
            assertEquals(5, a.store.queue.size)
            assertEquals("Davi Souza", a.field(created[1], "name"))

            a.online = true
            a.sync()
            b.sync()

            assertEquals(0, a.store.queue.size)
            (created + bruno).forEach { assertEquals(a.store.people[it]?.values, b.store.people[it]?.values) }
            assertEquals("Bru", b.field(bruno, "nickname"))
        }

    @Test
    fun `cenario 3, no mesmo campo fica quem sincronizou por ultimo`() =
        runTest {
            val davi = a.create("Davi Souza")
            a.sync()
            b.sync()

            a.engine.write(davi, text("nickname" to "Davizinho"))
            b.engine.write(davi, text("nickname" to "Dadá"))
            a.sync()
            b.sync()
            a.sync()

            assertEquals("Dadá", a.field(davi, "nickname"))
            assertEquals("Dadá", b.field(davi, "nickname"))
        }

    @Test
    fun `cenario 5, o reenvio usa o mesmo change_id e nada duplica`() =
        runTest {
            val helena = a.create("Helena Prado")
            a.loseAnswer = true
            assertFails { a.sync() }
            assertEquals(1, a.store.queue.size)

            a.sync()

            assertEquals(a.sent[0].single().changeId, a.sent[1].single().changeId)
            assertEquals(1, server.size)
            assertEquals(0, a.store.queue.size)
            assertEquals("Helena Prado", a.field(helena, "name"))
        }

    @Test
    fun `cenario 13, o relogio errado nao muda a ordem`() =
        runTest {
            // Ids de 2 h no futuro e depois do presente: a fila sai na ordem em que foi feita.
            var calls = 0
            val skewed =
                FakePhone(server) {
                    val ahead = if (calls++ < 2) 7_200_000 else 0
                    uuidV7(System.currentTimeMillis() + ahead).toString()
                }
            val davi = skewed.create("Primeiro nome")
            skewed.engine.write(davi, text("name" to "Segundo nome"))

            skewed.sync()

            assertEquals(JsonPrimitive("Segundo nome"), server.people.getValue(davi)["name"])
            assertEquals("Segundo nome", skewed.field(davi, "name"))
        }

    @Test
    fun `campo apagado vai como null e some dos dois`() =
        runTest {
            val davi = a.engine.write(null, text("name" to "Davi Souza", "phone" to "11 90000-0000"))
            a.sync()
            b.sync()

            a.engine.write(davi, text("phone" to null))
            a.sync()
            b.sync()

            val sent = a.sent.last().single()
            assertEquals(JsonNull, sent.fields["phone"])
            assertNull(b.field(davi, "phone"))
        }

    @Test
    fun `rejeitada volta ao valor confirmado e avisa no item`() =
        runTest {
            val davi = a.create("Davi Souza")
            a.sync()
            server.refuse = { "forbidden" }

            a.engine.write(davi, text("name" to "Outro nome"))
            a.engine.write(davi, text("name" to "Mais outro"))
            a.sync()

            assertEquals("Davi Souza", a.field(davi, "name"))
            assertEquals("forbidden", a.store.people[davi]?.rejection)
            assertEquals(0, a.store.queue.size)
        }

    @Test
    fun `pessoa nova rejeitada some e deixa um aviso`() =
        runTest {
            server.refuse = { "invalid" }
            val id = a.create("Davi Souza")

            a.sync()

            assertFalse(id in a.store.people)
            assertEquals(1, a.store.notices.size)
        }

    @Test
    fun `campo que a casa nunca teve some quando e rejeitado`() =
        runTest {
            val davi = a.create("Davi Souza")
            a.engine.write(davi, text("phone" to "11 90000-0000"))
            server.refuse = { if ("phone" in it.fields) "invalid" else null }

            a.sync()

            assertNull(a.field(davi, "phone"))
            assertEquals("Davi Souza", a.field(davi, "name"))
        }

    @Test
    fun `apagada na casa some do celular, mesmo com mudanca pendente`() =
        runTest {
            val davi = a.create("Davi Souza")
            a.sync()
            server.delete(davi)

            a.engine.write(davi, text("nickname" to "Dadá"))
            a.sync()

            assertFalse(davi in a.store.people)
            assertEquals(0, a.store.queue.size)
        }

    @Test
    fun `o que chega da casa nao passa por cima do que ainda esta na fila`() =
        runTest {
            val davi = a.create("Davi Souza")
            a.sync()
            b.sync()
            b.engine.write(davi, text("nickname" to "Dadá", "kinship" to "filho"))
            b.sync()

            // Uma edição feita depois do push e antes do pull.
            val transport =
                object : SyncTransport {
                    override suspend fun push(changes: List<PendingMutation>) = a.push(changes)

                    override suspend fun pull(after: Long): Page {
                        a.engine.write(davi, text("nickname" to "Davizinho"))
                        return a.pull(after)
                    }
                }
            a.engine.sync(transport)

            assertEquals("Davizinho", a.field(davi, "nickname"))
            assertEquals("filho", a.field(davi, "kinship"))
        }

    // Cenário 43 de docs/05-sync.md.
    @Test
    fun `app recusado por ser antigo nao perde o que estava para ir`() =
        runTest {
            a.create("Davi Souza")
            val before = a.store.queue.toList()
            val refused = HouseException.Refused("app_outdated", null, IOException())
            val transport =
                object : SyncTransport {
                    override suspend fun push(changes: List<PendingMutation>): List<Outcome> = throw refused

                    override suspend fun pull(after: Long): Page = throw refused
                }

            assertFails { a.engine.sync(transport) }

            assertEquals(before, a.store.queue)
        }

    @Test
    fun `apagar offline fica na fila e some da casa depois`() =
        runTest {
            val davi = a.create("Davi Souza")
            a.sync()
            b.sync()

            a.engine.delete("person", davi)
            a.engine.delete("person", davi)

            assertEquals(1, a.store.queue.size)
            a.sync()
            b.sync()
            assertFalse(davi in a.store.people)
            assertFalse(davi in b.store.people)
        }

    @Test
    fun `apagar recusado mantem o item e avisa`() =
        runTest {
            val davi = a.create("Davi Souza")
            a.sync()
            server.refuse = { "forbidden" }

            a.engine.delete("person", davi)
            a.sync()

            assertEquals("forbidden", a.store.people[davi]?.rejection)
            assertEquals(0, a.store.queue.size)
        }

    @Test
    fun `grupo vai com a entidade dele`() =
        runTest {
            a.engine.write(null, text("name" to "filhos"), "group")

            a.sync()

            val batch = a.sent.single()
            assertEquals("group", batch.single().entity)
        }

    @Test
    fun `grupo e usuario que chegam da casa ficam cada um com a sua entidade`() =
        runTest {
            val incoming =
                listOf(
                    Incoming("g", "upsert", JsonObject(text("name" to "filhos")), mapOf("name" to 1L), "group"),
                    Incoming("u", "upsert", JsonObject(text("person_id" to "p")), mapOf("person_id" to 2L), "user"),
                )
            val transport =
                object : SyncTransport {
                    override suspend fun push(changes: List<PendingMutation>) = emptyList<Outcome>()

                    override suspend fun pull(after: Long) = Page(incoming, 2, hasMore = false)
                }

            a.engine.sync(transport)

            assertEquals("group", a.store.people["g"]?.entity)
            assertEquals("user", a.store.people["u"]?.entity)
        }

    @Test
    fun `documento da casa so com person_ids e o person_id do app antigo e ignorado`() =
        runTest {
            val incoming =
                listOf(
                    Incoming(
                        "d",
                        "upsert",
                        JsonObject(
                            mapOf(
                                "person_ids" to JsonArray(listOf(JsonPrimitive("p-ana"), JsonPrimitive("p-bruno"))),
                                "person_id" to JsonPrimitive("p-ana"),
                            ),
                        ),
                        mapOf("person_ids" to 3L, "person_id" to 3L),
                        "document",
                    ),
                )
            val transport =
                object : SyncTransport {
                    override suspend fun push(changes: List<PendingMutation>) = emptyList<Outcome>()

                    override suspend fun pull(after: Long) = Page(incoming, 1, hasMore = false)
                }

            a.engine.sync(transport)

            val row = a.store.people["d"]!!
            assertEquals(setOf("person_ids"), row.values.keys)
            assertEquals(setOf("person_ids"), row.versions.keys)
        }

    @Test
    fun `lista vazia num item sem lista nao vira mudanca`() =
        runTest {
            val id = a.engine.write(null, text("name" to "filhos"), "group")
            a.sync()

            a.engine.write(id, mapOf("member_person_ids" to JsonArray(emptyList())), "group")

            assertEquals(0, a.store.queue.size)
        }

    @Test
    fun `usuario nao se grava pelo celular`() {
        assertFails { a.engine.write(null, text("login" to "bruno"), "user") }
        assertEquals(0, a.store.queue.size)
    }

    @Test
    fun `lote grande demais e dividido`() =
        runTest {
            repeat(5) { a.create("Pessoa $it") }
            a.maxBatch = 2

            a.sync()

            assertEquals(0, a.store.queue.size)
            assertEquals(5, server.people.size)
            assertTrue(a.sent.all { it.size <= 2 })
        }

    @Test
    fun `a retentativa para quando a espera passaria de uma hora`() {
        assertTrue(shouldRetry(0))
        assertTrue(shouldRetry(6))
        assertFalse(shouldRetry(7))
    }

    @Test
    fun `o id e um UUID v7`() {
        val id = uuidV7(1_000)
        assertEquals(7, id.version())
        assertEquals(2, id.variant())
        assertEquals(1_000, id.mostSignificantBits ushr 16)
    }
}
