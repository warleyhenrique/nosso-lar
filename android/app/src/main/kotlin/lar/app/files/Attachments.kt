package lar.app.files

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import lar.app.data.LarDatabase
import lar.app.data.LocalFile
import lar.app.data.MetaKeys
import lar.app.data.RoomSyncStore
import lar.app.data.toLocal
import lar.app.security.FILES_ALIAS
import lar.app.security.KeystoreCipher
import lar.app.sync.LocalRow
import lar.app.sync.PendingMutation
import java.io.File

/** O padrão do limite de espaço (docs/05-sync.md). */
const val DEFAULT_LIMIT = 1L shl 30

private const val THUMBS_LIMIT = 50L * 1024 * 1024

/**
 * Os arquivos dos documentos neste celular, cifrados. Pastas próprias: a limpeza das fotos de perfil
 * apaga tudo o que não é foto na pasta dela.
 */
object Attachments {
    /** Sobe quando chega ou sai um arquivo, para a tela tentar de novo. */
    val changes = MutableStateFlow(0)

    private fun directory(context: Context) = File(context.filesDir, "attachments")

    private fun thumbsDirectory(context: Context) = File(context.filesDir, "thumbs")

    fun store(context: Context): BlobStore = EncryptedBlobStore(directory(context), KeystoreCipher(FILES_ALIAS))

    /** As miniaturas, pelo hash do arquivo de que são. */
    fun thumbs(context: Context): BlobStore = EncryptedBlobStore(thumbsDirectory(context), KeystoreCipher(FILES_ALIAS))

    /** Cifra e grava. A linha em `local_file` é de quem chama, junto com o que usa o arquivo. */
    fun write(
        context: Context,
        content: ByteArray,
        mime: String,
        opened: Boolean,
    ): LocalFile {
        val hash = sha256(content)
        store(context).write(hash, content)
        val now = System.currentTimeMillis()
        return LocalFile(hash, mime, content.size.toLong(), now, now.takeIf { opened })
    }

    private class Rows(
        val attachments: List<LocalRow>,
        val marks: List<LocalRow>,
        val pending: List<PendingMutation>,
    )

    private fun rows(database: LarDatabase) =
        Rows(
            database.attachments().attachments().map { it.toLocal() },
            database.attachments().marks().map { it.toLocal() },
            RoomSyncStore(database).pending(Int.MAX_VALUE),
        )

    fun limit(database: LarDatabase): Long = database.sync().meta(MetaKeys.FILE_LIMIT)?.toLongOrNull() ?: DEFAULT_LIMIT

    /** Tira o que ninguém usa mais e o que passa do limite. */
    fun tidy(
        context: Context,
        database: LarDatabase,
    ) {
        val files = store(context)
        val dao = database.attachments()
        var used = emptySet<String>()
        database.runInTransaction {
            val rows = rows(database)
            used = referencedFiles(rows.attachments, rows.pending)
            dao
                .localFiles()
                .filter { it.sha256 !in used || !files.has(it.sha256) }
                .forEach {
                    files.remove(it.sha256)
                    dao.deleteLocalFile(it.sha256)
                }
            val copies = dao.localFiles().map { LocalCopy(it.sha256, it.size, it.savedAt, it.openedAt) }
            val pinned = pinnedFiles(rows.attachments, rows.marks, rows.pending)
            eviction(copies, pinned, limit(database)).forEach {
                files.remove(it)
                dao.deleteLocalFile(it)
            }
        }
        // Gravado e nunca anotado, porque o app fechou no meio.
        files.settled().filter { dao.localFile(it) == null }.forEach(files::remove)
        tidyThumbs(context, used)
    }

    private fun tidyThumbs(
        context: Context,
        used: Set<String>,
    ) {
        val kept = thumbsDirectory(context).listFiles().orEmpty().sortedByDescending { it.lastModified() }
        var total = 0L
        kept.forEach {
            total += it.length()
            if (it.name !in used || total > THUMBS_LIMIT) it.delete()
        }
    }

    /** Os anexos que faltam baixar para ficar offline. */
    fun missing(database: LarDatabase): List<LocalRow> {
        val rows = rows(database)
        val here =
            database
                .attachments()
                .localFiles()
                .map { it.sha256 }
                .toSet()
        return wantedOffline(rows.attachments, rows.marks, rows.pending, here)
    }

    /** Há arquivo para enviar ou baixar. */
    fun hasWork(database: LarDatabase): Boolean {
        val rows = rows(database)
        return referencedFiles(emptyList(), rows.pending).isNotEmpty() || missing(database).isNotEmpty()
    }

    /** Quem vira criança não fica com nenhum arquivo. As linhas saem no `keepRole`. */
    fun clear(context: Context) {
        directory(context).deleteRecursively()
        thumbsDirectory(context).deleteRecursively()
    }

    fun changed() = changes.update { it + 1 }
}
