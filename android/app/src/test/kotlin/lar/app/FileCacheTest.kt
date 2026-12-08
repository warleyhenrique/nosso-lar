package lar.app

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import lar.app.files.LocalCopy
import lar.app.files.cleanName
import lar.app.files.eviction
import lar.app.files.fileLabel
import lar.app.files.fileType
import lar.app.files.keptOverLimit
import lar.app.files.pinnedFiles
import lar.app.files.referencedFiles
import lar.app.files.tooBig
import lar.app.files.wantedOffline
import lar.app.sync.ATTACHMENT
import lar.app.sync.KEEP_OFFLINE
import lar.app.sync.LocalRow
import lar.app.sync.PendingMutation
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

private fun attachment(
    id: String,
    blob: String,
    previous: String? = null,
) = LocalRow(
    id,
    listOfNotNull("blob_id" to blob, previous?.let { "previous_blob_id" to it })
        .associate { it.first to JsonPrimitive(it.second) },
    entity = ATTACHMENT,
)

private fun mark(
    id: String,
    attachmentId: String,
) = LocalRow(id, mapOf("attachment_id" to JsonPrimitive(attachmentId)), entity = KEEP_OFFLINE)

private fun upload(
    id: String,
    blob: String,
) = PendingMutation("c-$id", id, "upsert", JsonObject(mapOf("blob_id" to JsonPrimitive(blob))), emptyMap(), ATTACHMENT)

private fun delete(id: String) =
    PendingMutation("d-$id", id, "delete", JsonObject(emptyMap()), emptyMap(), KEEP_OFFLINE)

private fun copy(
    sha: String,
    openedAt: Long,
) = LocalCopy(sha, 100, 0, openedAt)

class FileCacheTest {
    @Test
    fun `passou do limite saem os abertos ha mais tempo e o mantido offline fica`() {
        // Critério 4: a carteirinha é a mais antiga e continua.
        val copies = listOf(copy("carteirinha", 1), copy("velho", 2), copy("novo", 3))
        val pinned = pinnedFiles(listOf(attachment("a", "carteirinha")), listOf(mark("m", "a")), emptyList())

        assertEquals(listOf("velho"), eviction(copies, pinned, 200))
        assertEquals(listOf("velho", "novo"), eviction(copies, pinned, 50))
        assertTrue(eviction(copies, pinned, 300).isEmpty())
        assertTrue(keptOverLimit(copies, pinned, 50))
        assertFalse(keptOverLimit(copies, pinned, 200))
    }

    @Test
    fun `o que a casa nao aceitou nunca sai`() {
        val pinned = pinnedFiles(listOf(attachment("a", "novo")), emptyList(), listOf(upload("a", "novo")))

        assertTrue(eviction(listOf(copy("novo", 1)), pinned, 0).isEmpty())
    }

    @Test
    fun `marca sendo apagada ja nao prende`() {
        val rows = listOf(attachment("a", "x"))

        assertTrue(pinnedFiles(rows, listOf(mark("m", "a")), listOf(delete("m"))).isEmpty())
        assertTrue(wantedOffline(rows, listOf(mark("m", "a")), listOf(delete("m")), emptySet()).isEmpty())
    }

    @Test
    fun `falta baixar so o marcado que nao esta aqui, um por arquivo`() {
        val rows = listOf(attachment("a", "x"), attachment("b", "x"), attachment("c", "y"), attachment("d", "z"))
        val marks = listOf(mark("1", "a"), mark("2", "b"), mark("3", "c"))

        assertEquals(listOf("a"), wantedOffline(rows, marks, emptyList(), setOf("y")).map { it.id })
    }

    @Test
    fun `o atual, a versao anterior e o pendente continuam no celular`() {
        val replacing = attachment("a", "novo").copy(confirmed = mapOf("blob_id" to JsonPrimitive("antigo")))

        val used = referencedFiles(listOf(replacing, attachment("b", "atual", "anterior")), listOf(upload("c", "fila")))

        assertEquals(setOf("novo", "antigo", "atual", "anterior", "fila"), used)
    }

    @Test
    fun `o tipo sai do conteudo`() {
        assertEquals("application/pdf", fileType("%PDF-1.7".toByteArray()))
        assertEquals("image/jpeg", fileType(byteArrayOf(-1, -40, -1, -32)))
        assertEquals("image/png", fileType(byteArrayOf(-119, 80, 78, 71, 13, 10, 26, 10)))
        assertNull(fileType("PK\u0003\u0004".toByteArray()))
        assertNull(fileType(ByteArray(0)))
    }

    @Test
    fun `os textos do arquivo`() {
        assertEquals(
            "O arquivo tem 34 MB. O limite é 20 MB: tente uma foto ou um PDF menor.",
            tooBig(34L * 1024 * 1024),
        )
        assertEquals("PDF · 1,2 MB", fileLabel("application/pdf", 1_258_291))
        assertEquals("Foto · 340 KB", fileLabel("image/jpeg", 348_160))
        assertEquals("Foto", cleanName("   ", "Foto"))
        assertEquals(120, cleanName("a".repeat(200), "x").length)
    }
}
