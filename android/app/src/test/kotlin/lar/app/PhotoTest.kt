package lar.app

import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import lar.app.data.withoutPhotoVersion
import lar.app.files.BlobStore
import lar.app.files.BlobTransport
import lar.app.files.Crop
import lar.app.files.EncryptedBlobStore
import lar.app.files.PHOTO
import lar.app.files.PhotoSync
import lar.app.files.cropSquare
import lar.app.files.referencedPhotos
import lar.app.files.sha256
import lar.app.network.HouseException
import lar.app.security.SecretCipher
import lar.app.sync.LocalRow
import lar.app.sync.PendingMutation
import java.io.File
import java.io.IOException
import java.nio.file.Files
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

private val PICTURE = "foto".toByteArray()
private val SHA = sha256(PICTURE)
private val OTHER = sha256("outra".toByteArray())

private class MemoryBlobs : BlobStore {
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

private class FakeBlobHouse : BlobTransport {
    val files = mutableMapOf<String, ByteArray>()
    var uploads = 0
    var failure: HouseException? = null

    override suspend fun exists(sha256: String): Boolean {
        failure?.takeIf { it is HouseException.Offline }?.let { throw it }
        return sha256 in files
    }

    override suspend fun upload(
        sha256: String,
        content: ByteArray,
    ) {
        failure?.let { throw it }
        uploads++
        files[sha256] = content
    }

    override suspend fun download(sha256: String): ByteArray? {
        failure?.let { throw it }
        return files[sha256]
    }
}

private fun change(photo: String): PendingMutation {
    val fields = JsonObject(mapOf(PHOTO to JsonPrimitive(photo)))
    return PendingMutation("c-$photo", "p", "upsert", fields, emptyMap())
}

private fun refused(code: String) = HouseException.Refused(code, null, IOException())

class PhotoTest {
    private val blobs = MemoryBlobs()
    private val house = FakeBlobHouse()
    private val photos = PhotoSync(blobs, house)

    @Test
    fun `envia a foto da mudanca uma vez so`() =
        runTest {
            blobs.write(SHA, PICTURE)

            photos.upload(listOf(change(SHA), change(SHA)))
            photos.upload(listOf(change(SHA)))

            assertEquals(1, house.uploads)
        }

    @Test
    fun `sem rede ou com a casa em erro, o lote nao segue`() =
        runTest {
            blobs.write(SHA, PICTURE)
            house.failure = HouseException.Offline(IOException())
            assertFailsWith<HouseException.Offline> { photos.upload(listOf(change(SHA))) }

            house.failure = refused("internal")
            assertFailsWith<HouseException.Refused> { photos.upload(listOf(change(SHA))) }
        }

    @Test
    fun `imagem recusada nao segura a fila`() =
        runTest {
            blobs.write(SHA, PICTURE)
            house.failure = refused("unsupported_type")

            photos.upload(listOf(change(SHA)))

            assertEquals(0, house.uploads)
        }

    @Test
    fun `baixa o que falta e confere o hash`() =
        runTest {
            house.files[SHA] = PICTURE
            house.files[OTHER] = "trocado".toByteArray()

            photos.download(setOf(SHA, OTHER))

            assertContentEquals(PICTURE, blobs.files[SHA])
            assertFalse(blobs.has(OTHER))
        }

    @Test
    fun `download que falha nao falha o sync, mas celular desconectado sim`() =
        runTest {
            house.failure = HouseException.Offline(IOException())
            photos.download(setOf(SHA))

            house.failure = refused("device_revoked")
            assertFailsWith<HouseException.Refused> { photos.download(setOf(SHA)) }
        }

    @Test
    fun `guarda a de agora, a de antes e a pendente, e apaga o resto`() {
        val person =
            LocalRow(
                "p",
                values = mapOf(PHOTO to JsonPrimitive("agora")),
                confirmed = mapOf(PHOTO to JsonPrimitive("antes")),
            )
        val wanted = referencedPhotos(listOf(person), listOf(change("pendente")))
        assertEquals(setOf("agora", "antes", "pendente"), wanted)
        blobs.write("agora", PICTURE)
        blobs.write("velha", PICTURE)

        photos.clean(wanted)

        assertEquals(setOf("agora"), blobs.files.keys)
    }

    @Test
    fun `no disco o arquivo vai cifrado, e hash torto nao vira caminho`() {
        val directory = Files.createTempDirectory("fotos").toFile()
        val shift =
            object : SecretCipher {
                override fun encrypt(plain: ByteArray) = plain.map { (it + 1).toByte() }.toByteArray()

                override fun decrypt(data: ByteArray) = data.map { (it - 1).toByte() }.toByteArray()
            }
        val store = EncryptedBlobStore(directory, shift)

        store.write(SHA, PICTURE)
        store.write("../fora", PICTURE)

        assertContentEquals(PICTURE, store.read(SHA))
        assertFalse(File(directory, SHA).readBytes().contentEquals(PICTURE))
        assertNull(store.read("../fora"))

        // Uma falha que pode passar não apaga o que talvez seja a única cópia.
        val locked =
            object : SecretCipher by shift {
                override fun decrypt(data: ByteArray): ByteArray = error("cofre indisponível")
            }
        assertNull(EncryptedBlobStore(directory, locked).read(SHA))
        assertTrue(store.has(SHA))
        assertFalse(File(directory.parentFile, "fora").exists())
        // Recém-gravado ainda não entra na limpeza.
        assertEquals(emptyList(), store.settled())
        directory.deleteRecursively()
    }

    @Test
    fun `quadrado desliza pelo lado maior e nao passa de 512`() {
        assertEquals(Crop(200, 0, 800, 512), cropSquare(1200, 800, 0.5f))
        assertEquals(Crop(0, 400, 800, 512), cropSquare(800, 1200, 1f))
        assertEquals(Crop(0, 0, 300, 300), cropSquare(300, 400, -1f))
    }

    @Test
    fun `a migracao tira so a versao da foto`() {
        val after = withoutPhotoVersion("""{"name":3,"photo_sha256":9}""")

        assertEquals(Json.parseToJsonElement("""{"name":3}"""), Json.parseToJsonElement(after))
    }
}
