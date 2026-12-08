package lar.app.files

import android.content.Context
import android.util.Log
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import lar.app.data.Local
import lar.app.data.MetaKeys
import lar.app.data.RoomSyncStore
import lar.app.network.HouseException
import lar.app.network.HttpHouse
import lar.app.sync.SyncScheduler
import lar.app.sync.appVersion
import lar.app.sync.shouldRetry
import java.util.concurrent.TimeUnit

private const val WORK = "files"

/** Envio e download dos arquivos, à parte do sync dos dados (docs/05-sync.md). */
class FileWorker(
    context: Context,
    parameters: WorkerParameters,
) : CoroutineWorker(context, parameters) {
    override suspend fun doWork(): Result =
        if (transfer(applicationContext) || !shouldRetry(runAttemptCount)) Result.success() else Result.retry()

    private suspend fun transfer(context: Context): Boolean =
        withContext(Dispatchers.IO) {
            try {
                val (vault, database) = Local.store(context).openPaired() ?: return@withContext true
                if (database.sync().meta(MetaKeys.ROLE) == "child") return@withContext true
                val house = HttpHouse(appVersion).attachments(vault.host, vault.token)
                val local = RoomSyncStore(database)
                val files = Attachments.store(context)
                val pending = local.pending(Int.MAX_VALUE)
                var uploaded = true
                // Subiu: o anexo que esperava já pode ir.
                if (AttachmentSync(local, files, house).upload(pending) { uploaded = false }) {
                    SyncScheduler.afterWrite(context)
                }
                val all =
                    downloadKept(Attachments.missing(database), house) { row, content ->
                        val mime = row.text("mime") ?: fileType(content) ?: return@downloadKept
                        database.attachments().put(Attachments.write(context, content, mime, opened = false))
                    }
                Attachments.tidy(context, database)
                Attachments.changed()
                all && uploaded
            } catch (error: CancellationException) {
                throw error
            } catch (error: HouseException.Refused) {
                if (error.code != "device_revoked") return@withContext false
                // Quem apaga o celular desconectado é o sync.
                SyncScheduler.afterWrite(context)
                true
            } catch (error: Exception) {
                // Só o tipo: a mensagem pode trazer dado da família.
                Log.w("NossoLar", "arquivos: ${error.javaClass.simpleName}")
                false
            }
        }

    companion object {
        fun enqueue(context: Context) {
            val connected = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
            val request =
                OneTimeWorkRequestBuilder<FileWorker>()
                    .setConstraints(connected)
                    .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                    .build()
            // Um depois do outro: o que apareceu durante um envio não se perde.
            WorkManager.getInstance(context).enqueueUniqueWork(WORK, ExistingWorkPolicy.APPEND_OR_REPLACE, request)
        }

        fun cancel(context: Context) {
            WorkManager.getInstance(context).cancelUniqueWork(WORK)
        }
    }
}
