package lar.app

import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import lar.app.files.AccessEntry
import lar.app.files.AttachmentSync
import lar.app.files.AttachmentTransport
import lar.app.files.BlobStore
import lar.app.files.Opening
import lar.app.files.downloadKept
import lar.app.files.sendOpenings
import lar.app.files.sha256
import lar.app.network.HouseException
import lar.app.sync.ATTACHMENT
import lar.app.sync.DELETE
import lar.app.sync.DOCUMENT
import lar.app.sync.Incoming
import lar.app.sync.KEEP_OFFLINE
import lar.app.sync.LocalRow
import lar.app.sync.Outcome
import lar.app.sync.Page
import lar.app.sync.PendingMutation
import lar.app.sync.SyncEngine
import lar.app.sync.SyncStore
import lar.app.sync.SyncTransport
import java.io.IOException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

private val PAGE = "pagina".toByteArray()
private val SHA = sha256(PAGE)

private class MemoryStore : SyncStore {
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

private class MemoryFiles : BlobStore {
    val files = mutableMapOf<String, ByteArray>()

    override fun has(sha256: String) = sha256 in files

    override fun read(sha256: String) = files[sha256]

    override fun write(
        sha256: String,
        content: ByteArray,
    ) {
        files[sha256] = content
    }

    override fun settled() = files.keys.toList()

    override fun remove(sha256: String) {
        files.remove(sha256)
    }
}

/** A casa em memória: só aceita o anexo de um arquivo que tem. */
private class FileHouse :
    AttachmentTransport,
    SyncTransport {
    val blobs = mutableMapOf<String, ByteArray>()
    val sent = mutableListOf<List<String>>()
    val openings = mutableListOf<List<Opening>>()
    var reason: (PendingMutation) -> String? = { null }
    var refuseUpload: String? = null
    var offline = false
    var broken: String? = null
    private val known = mutableSetOf<String>()

    override suspend fun exists(sha256: String): Boolean {
        if (offline) throw HouseException.Offline(IOException())
        return sha256 in blobs
    }

    override suspend fun upload(
        sha256: String,
        content: ByteArray,
    ) {
        refuseUpload?.let { throw HouseException.Refused(it, null, IOException()) }
        if (sha256 == broken) throw HouseException.Offline(IOException())
        blobs[sha256] = content
    }

    override suspend fun download(sha256: String): ByteArray? = null

    override suspend fun file(
        attachmentId: String,
        previous: Boolean,
        keepOffline: Boolean,
    ): ByteArray? = blobs[SHA]

    override suspend fun thumb(
        attachmentId: String,
        previous: Boolean,
    ): ByteArray? = null

    override suspend fun send(openings: List<Opening>): List<String> {
        this.openings.add(openings)
        return openings.map { it.id }
    }

    override suspend fun accessLog(documentId: String): List<AccessEntry> = emptyList()

    override suspend fun push(changes: List<PendingMutation>): List<Outcome> {
        sent.add(changes.map { it.entityId })
        return changes.map { change ->
            val blob = (change.fields["blob_id"] as? JsonPrimitive)?.content
            // `reason` primeiro: um teste usa a chamada para tirar o arquivo da casa.
            // Como a de verdade, não apaga o que nunca teve.
            val why =
                reason(change)
                    ?: "invalid".takeIf {
                        (blob != null && blob !in blobs) || (change.op == DELETE && change.entityId !in known)
                    }
            if (why == null) known.add(change.entityId)
            Outcome(change.changeId, accepted = why == null, reason = why)
        }
    }

    override suspend fun pull(after: Long) = Page(emptyList(), after, false)
}

class AttachmentSyncTest {
    private val store = MemoryStore()
    private val files = MemoryFiles()
    private val house = FileHouse()
    private var ids = 0
    private val engine = SyncEngine(store) { "id-${++ids}" }
    private val gate = AttachmentSync(store, files, house)

    private fun text(vararg fields: Pair<String, String>) = fields.associate { it.first to JsonPrimitive(it.second) }

    private fun attach(): String {
        files.write(SHA, PAGE)
        return engine.write(null, text("owner_id" to "d", "blob_id" to SHA, "name" to "Frente"), ATTACHMENT)
    }

    private suspend fun sync() = engine.sync(house, gate)

    @Test
    fun `o documento vai e o anexo espera o arquivo, com a marca dele`() =
        runTest {
            val document = engine.write(null, mapOf("person_ids" to JsonArray(listOf(JsonPrimitive("p")))), DOCUMENT)
            val attachment = attach()
            val mark = engine.write(null, text("attachment_id" to attachment), KEEP_OFFLINE)
            engine.write(attachment, text("name" to "Verso"), ATTACHMENT)

            sync()

            assertEquals(listOf(listOf(document)), house.sent)
            assertEquals(listOf(attachment, mark, attachment), store.queue.map { it.entityId })
            assertTrue(store.notices.isEmpty())

            assertTrue(gate.upload(store.queue))
            sync()

            assertTrue(store.queue.isEmpty())
            assertEquals(listOf(attachment, mark, attachment), house.sent.last())
        }

    @Test
    fun `um lote so com o que espera nao manda nada`() =
        runTest {
            attach()

            sync()

            assertTrue(house.sent.isEmpty())
            assertEquals(1, store.queue.size)
        }

    @Test
    fun `o que vem depois de um lote inteiro esperando tambem vai`() =
        runTest {
            repeat(201) { attach() }
            val document = engine.write(null, mapOf("person_ids" to JsonArray(listOf(JsonPrimitive("p")))), DOCUMENT)

            sync()

            assertEquals(listOf(listOf(document)), house.sent)
            assertEquals(201, store.queue.size)
        }

    @Test
    fun `sem rede nada vai e nada se perde`() =
        runTest {
            attach()
            house.offline = true

            assertFailsWith<HouseException.Offline> { sync() }

            assertEquals(1, store.queue.size)
        }

    @Test
    fun `o arquivo que saiu da casa no meio vai de novo com a mesma mudanca`() =
        runTest {
            house.blobs[SHA] = PAGE
            val attachment = attach()
            var freed = false
            house.reason = {
                // Uma exclusão anterior no lote soltou o arquivo depois da pergunta.
                if (!freed) {
                    freed = true
                    house.blobs.clear()
                }
                null
            }

            sync()

            assertEquals(listOf(listOf(attachment), listOf(attachment)), house.sent)
            assertTrue(store.queue.isEmpty())
            assertFalse(store.rows.getValue(attachment).isNew)
            assertTrue(store.notices.isEmpty())
        }

    @Test
    fun `recusa com o arquivo na casa avisa e nao repete`() =
        runTest {
            house.blobs[SHA] = PAGE
            val attachment = attach()
            house.reason = { "invalid" }

            sync()

            assertEquals(1, house.sent.size)
            assertEquals(listOf("Um arquivo não entrou na casa."), store.notices)
            assertFalse(attachment in store.rows)
        }

    @Test
    fun `tirado antes de subir some sem aviso`() =
        runTest {
            val attachment = attach()
            engine.delete(ATTACHMENT, attachment)

            assertFalse(gate.upload(store.queue))
            sync()

            assertTrue(house.blobs.isEmpty())
            assertTrue(store.queue.isEmpty())
            assertFalse(attachment in store.rows)
            assertTrue(store.notices.isEmpty())
        }

    @Test
    fun `a casa nao quer o arquivo e o anexo continua esperando`() =
        runTest {
            attach()
            house.refuseUpload = "unsupported_type"

            assertFalse(gate.upload(store.queue))
            sync()

            assertEquals(1, store.queue.size)
            assertTrue(SHA in files.files)
        }

    @Test
    fun `um arquivo que falha nao segura os outros`() =
        runTest {
            attach()
            val other = "verso".toByteArray()
            files.write(sha256(other), other)
            engine.write(null, text("owner_id" to "d", "blob_id" to sha256(other), "name" to "Verso"), ATTACHMENT)
            house.broken = SHA
            var failed = false

            assertTrue(gate.upload(store.queue) { failed = true })

            assertTrue(failed)
            assertEquals(setOf(sha256(other)), house.blobs.keys)
        }

    @Test
    fun `a segunda marca de manter offline some sem aviso`() =
        runTest {
            val mark = engine.write(null, text("attachment_id" to "a"), KEEP_OFFLINE)
            house.reason = { "invalid" }

            sync()

            assertFalse(mark in store.rows)
            assertTrue(store.notices.isEmpty())
        }

    @Test
    fun `anexo e marca vindos da casa entram`() =
        runTest {
            val changes =
                listOf(
                    Incoming(
                        "a",
                        "upsert",
                        JsonObject(text("blob_id" to SHA, "name" to "Frente") + ("previous_blob_id" to JsonNull)),
                        mapOf("blob_id" to 1L, "name" to 1L, "previous_blob_id" to 1L),
                        ATTACHMENT,
                    ),
                    Incoming(
                        "m",
                        "upsert",
                        JsonObject(text("attachment_id" to "a")),
                        mapOf("attachment_id" to 2L),
                        KEEP_OFFLINE,
                    ),
                )
            val transport =
                object : SyncTransport {
                    override suspend fun push(changes: List<PendingMutation>) = emptyList<Outcome>()

                    override suspend fun pull(after: Long) = Page(changes, 2, false)
                }

            engine.sync(transport)

            assertEquals(SHA, store.rows.getValue("a").text("blob_id"))
            assertEquals("a", store.rows.getValue("m").text("attachment_id"))
        }

    @Test
    fun `manter offline confere o hash antes de guardar`() =
        runTest {
            val saved = mutableListOf<String>()
            val row = LocalRow("a", text("blob_id" to SHA), entity = ATTACHMENT)
            house.blobs[SHA] = "outra coisa".toByteArray()

            assertFalse(downloadKept(listOf(row), house) { it, _ -> saved.add(it.id) })

            house.blobs[SHA] = PAGE
            assertTrue(downloadKept(listOf(row), house) { it, _ -> saved.add(it.id) })
            assertEquals(listOf("a"), saved)
        }

    @Test
    fun `o historico vai em lotes e o de anexo nao aceito espera`() =
        runTest {
            val openings = (1..201).map { Opening("o$it", "a", "current", "2027-06-10T10:00:00Z") }
            val waiting = Opening("novo", "b", "current", "2027-06-10T10:00:00Z")
            val done = mutableListOf<String>()

            sendOpenings(openings + waiting, setOf("b"), house, done::add)

            assertEquals(listOf(200, 1), house.openings.map { it.size })
            assertEquals(201, done.size)
            assertFalse("novo" in done)
        }
}
