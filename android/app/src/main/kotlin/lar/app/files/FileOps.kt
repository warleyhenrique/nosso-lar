package lar.app.files

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.core.content.FileProvider
import androidx.core.graphics.scale
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonPrimitive
import lar.app.data.AccessOutbox
import lar.app.data.LarDatabase
import lar.app.data.Local
import lar.app.data.LocalFile
import lar.app.data.toLocal
import lar.app.documents.PickedFile
import lar.app.documents.nextPosition
import lar.app.documents.notUploaded
import lar.app.network.HouseException
import lar.app.network.HttpHouse
import lar.app.sync.ATTACHMENT
import lar.app.sync.LocalRow
import lar.app.sync.SyncEngine
import lar.app.sync.appVersion
import lar.app.sync.uuidV7
import java.io.File
import java.time.Instant
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.UUID

private const val THUMB_SIDE = 400
private const val SHARED_FOR = 60 * 60_000L
private const val GONE = "O arquivo escolhido não está mais aqui. Escolha de novo."

private val DAY = DateTimeFormatter.ofPattern("dd/MM/yyyy")

/** O que a tela de ver um arquivo recebe. */
sealed interface Loaded {
    class Ready(
        val content: ByteArray,
        val mime: String,
        val name: String,
    ) : Loaded

    /** Não está no celular e não há casa por perto. */
    data object Offline : Loaded

    data object Failed : Loaded
}

/** O que as telas fazem com os arquivos. Chamar o que não é `suspend` fora da thread da tela. */
object FileOps {
    /** Lê, reduz e já guarda cifrado. Lança `FileProblem`. */
    fun pick(
        context: Context,
        uri: Uri,
        photo: Boolean,
    ): PickedFile {
        val fallback = if (photo) "Foto de ${DAY.format(LocalDate.now())}" else "Arquivo"
        val prepared = prepareFile(context, uri, photo, fallback)
        val local = Attachments.write(context, prepared.content, prepared.mime, opened = false)
        return PickedFile(local.sha256, local.mime, local.size, prepared.name)
    }

    private fun keep(
        database: LarDatabase,
        file: PickedFile,
    ) {
        val now = System.currentTimeMillis()
        database.attachments().put(LocalFile(file.sha256, file.mime, file.size, now, null))
    }

    /** A linha do arquivo e o anexo entram juntos, para a limpeza nunca ver um sem o outro. */
    fun attach(
        context: Context,
        database: LarDatabase,
        engine: SyncEngine,
        documentId: String,
        files: List<PickedFile>,
        notify: (String) -> Unit,
        ownerKind: String = "document",
    ) {
        val store = Attachments.store(context)
        files.forEach { file ->
            if (!store.has(file.sha256)) {
                notify(GONE)
                return@forEach
            }
            database.runInTransaction {
                keep(database, file)
                val rows = database.attachments().attachmentsOf(documentId).map { it.toLocal() }
                engine.write(
                    null,
                    mapOf(
                        "owner_kind" to JsonPrimitive(ownerKind),
                        "owner_id" to JsonPrimitive(documentId),
                        "blob_id" to JsonPrimitive(file.sha256),
                        "name" to JsonPrimitive(file.name),
                        "position" to JsonPrimitive(nextPosition(rows, documentId)),
                    ),
                    ATTACHMENT,
                )
            }
        }
        Attachments.changed()
    }

    /** "Trocar arquivo": o nome fica, e a casa guarda o de agora como versão anterior. */
    fun replace(
        context: Context,
        database: LarDatabase,
        engine: SyncEngine,
        attachmentId: String,
        file: PickedFile,
        notify: (String) -> Unit,
    ) {
        if (!Attachments.store(context).has(file.sha256)) {
            notify(GONE)
            return
        }
        database.runInTransaction {
            keep(database, file)
            engine.write(attachmentId, mapOf("blob_id" to JsonPrimitive(file.sha256)), ATTACHMENT)
        }
        Attachments.changed()
    }

    private fun house(
        host: String,
        token: String,
    ) = HttpHouse(appVersion).attachments(host, token)

    private fun hash(
        attachment: LocalRow,
        previous: Boolean,
    ) = attachment.text(if (previous) "previous_blob_id" else "blob_id")

    /**
     * Traz o arquivo para ver. `log`: anota a abertura de um que já estava aqui; o que a casa serve,
     * ela mesma anota, e nada conta duas vezes.
     */
    suspend fun load(
        context: Context,
        attachment: LocalRow,
        previous: Boolean,
        log: Boolean,
    ): Loaded =
        withContext(Dispatchers.IO) {
            try {
                val (vault, database) = Local.store(context).openPaired() ?: return@withContext Loaded.Failed
                val sha = hash(attachment, previous) ?: return@withContext Loaded.Failed
                val dao = database.attachments()
                val store = Attachments.store(context)
                val here = store.read(sha)
                val content =
                    here ?: house(vault.host, vault.token)
                        .file(attachment.id, previous, keepOffline = false)
                        ?.takeIf { sha256(it) == sha }
                        ?.also { store.write(sha, it) }
                        ?: return@withContext Loaded.Failed
                val mime = fileType(content) ?: return@withContext Loaded.Failed
                val now = System.currentTimeMillis()
                val saved = dao.localFile(sha)?.savedAt ?: now
                dao.put(LocalFile(sha, mime, content.size.toLong(), saved, now))
                if (here != null && log) {
                    val version = if (previous) "previous" else "current"
                    val at = Instant.now().truncatedTo(ChronoUnit.MILLIS).toString()
                    dao.put(AccessOutbox(uuidV7().toString(), attachment.id, version, at))
                }
                Attachments.changed()
                Loaded.Ready(content, mime, attachment.text("name").orEmpty())
            } catch (error: HouseException.Offline) {
                Loaded.Offline
            } catch (error: Exception) {
                Loaded.Failed
            }
        }

    private fun small(content: ByteArray): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(content, 0, content.size, bounds)
        val longest = maxOf(bounds.outWidth, bounds.outHeight)
        if (longest <= 0) return null
        val options = BitmapFactory.Options().apply { inSampleSize = maxOf(1, longest / THUMB_SIDE) }
        val bitmap = BitmapFactory.decodeByteArray(content, 0, content.size, options) ?: return null
        val side = maxOf(bitmap.width, bitmap.height)
        if (side <= THUMB_SIDE) return bitmap
        return bitmap.scale(
            maxOf(1, bitmap.width * THUMB_SIDE / side),
            maxOf(1, bitmap.height * THUMB_SIDE / side),
        )
    }

    /** A miniatura: a guardada, a da foto que está aqui, ou a que a casa faz. Não conta como abertura. */
    suspend fun thumb(
        context: Context,
        attachment: LocalRow,
        previous: Boolean,
    ): Bitmap? =
        withContext(Dispatchers.IO) {
            try {
                val sha = hash(attachment, previous) ?: return@withContext null
                val thumbs = Attachments.thumbs(context)
                val kept = thumbs.read(sha)
                if (kept != null) return@withContext BitmapFactory.decodeByteArray(kept, 0, kept.size)
                // Um PDF não vira imagem aqui: a miniatura dele vem da casa.
                val own = Attachments.store(context).read(sha)?.let(::small)
                if (own != null) {
                    thumbs.write(sha, jpegBytes(own))
                    return@withContext own
                }
                // Antes de subir, a casa só tem a miniatura do arquivo de antes.
                if (!previous && notUploaded(attachment)) return@withContext null
                val vault = Local.store(context).openPaired()?.first ?: return@withContext null
                house(vault.host, vault.token).thumb(attachment.id, previous)?.let {
                    thumbs.write(sha, it)
                    BitmapFactory.decodeByteArray(it, 0, it.size)
                }
            } catch (error: Exception) {
                null
            }
        }

    /** "Quem abriu". Nulo: sem a casa. */
    suspend fun accessLog(
        context: Context,
        documentId: String,
    ): List<AccessEntry>? =
        withContext(Dispatchers.IO) {
            try {
                val vault = Local.store(context).openPaired()?.first ?: return@withContext null
                house(vault.host, vault.token).accessLog(documentId)
            } catch (error: HouseException) {
                null
            }
        }

    private fun sharedDirectory(context: Context) = File(context.cacheDir, "shared")

    /**
     * Compartilhar com outro app do celular, por escolha da pessoa: a única hora em que o arquivo
     * vai para o disco sem cifra, numa cópia que se apaga ao fechar.
     */
    suspend fun share(
        context: Context,
        file: Loaded.Ready,
    ): Boolean =
        runCatching {
            dropShared(context, everything = true)
            val extension =
                when (file.mime) {
                    PDF -> "pdf"
                    PNG -> "png"
                    else -> "jpg"
                }
            // Uma pasta nova a cada vez: o endereço de uma cópia anterior não abre a de agora.
            val directory = File(sharedDirectory(context), UUID.randomUUID().toString()).apply { mkdirs() }
            val name = file.name.replace(Regex("[^\\p{L}\\p{N} ._-]"), "_").removeSuffix(".$extension")
            val copy = File(directory, "${name.take(60).ifBlank { "arquivo" }}.$extension")
            withContext(Dispatchers.IO) { copy.writeBytes(file.content) }
            val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", copy)
            val send =
                Intent(Intent.ACTION_SEND)
                    .setType(file.mime)
                    .putExtra(Intent.EXTRA_STREAM, uri)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            send.clipData = ClipData.newRawUri(null, uri)
            context.startActivity(Intent.createChooser(send, null))
        }.isSuccess

    /** `everything`: ao fechar o arquivo. Sem isso, só as esquecidas há mais de uma hora. */
    fun dropShared(
        context: Context,
        everything: Boolean = false,
    ) {
        sharedDirectory(context)
            .listFiles()
            .orEmpty()
            .filter { everything || System.currentTimeMillis() - it.lastModified() >= SHARED_FOR }
            .forEach { it.deleteRecursively() }
    }
}
