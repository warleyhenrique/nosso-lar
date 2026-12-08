package lar.app.sync

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import lar.app.files.FileWorker
import lar.app.reminders.AlarmCenter
import java.util.concurrent.TimeUnit

private const val BACKOFF_SECONDS = 30L
private const val PUSH_TAG = "push"

/**
 * A espera dobra a partir de 30 s. Na 7ª falha a próxima passaria de 1 h (docs/05-sync.md), e
 * o WorkManager não aceita esse teto: o trabalho termina e o periódico assume.
 */
fun shouldRetry(attempt: Int): Boolean = BACKOFF_SECONDS shl attempt <= 3600

class SyncWorker(
    context: Context,
    parameters: WorkerParameters,
) : CoroutineWorker(context, parameters) {
    override suspend fun doWork(): Result =
        when (Syncer.sync(applicationContext)) {
            // O sync de um push não espera para tentar de novo: seguraria os push seguintes.
            SyncOutcome.Failed -> if (PUSH_TAG !in tags && shouldRetry(runAttemptCount)) retry() else done()
            else -> done()
        }

    private fun retry() = Result.retry()

    private fun done() = Result.success()
}

object SyncScheduler {
    private const val ONCE = "sync-once"
    private const val PERIODIC = "sync-periodic"
    private const val PUSH = "sync-push"
    private val connected = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    /** Depois de uma gravação. Os 2 s juntam gravações seguidas. */
    fun afterWrite(context: Context) {
        // Os alarmes não esperam a rede.
        AlarmCenter.soon(context)
        val request =
            OneTimeWorkRequestBuilder<SyncWorker>()
                .setInitialDelay(2, TimeUnit.SECONDS)
                .setConstraints(connected)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, BACKOFF_SECONDS, TimeUnit.SECONDS)
                .build()
        WorkManager.getInstance(context).enqueueUniqueWork(ONCE, ExistingWorkPolicy.REPLACE, request)
    }

    /**
     * Chegou um push. Vai para o fim da fila, para haver um pull que comece depois dele,
     * mesmo que outro sync esteja no meio.
     */
    fun now(context: Context) {
        val request =
            OneTimeWorkRequestBuilder<SyncWorker>()
                .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
                .setConstraints(connected)
                .addTag(PUSH_TAG)
                .build()
        WorkManager.getInstance(context).enqueueUniqueWork(PUSH, ExistingWorkPolicy.APPEND_OR_REPLACE, request)
    }

    fun periodic(context: Context) {
        AlarmCenter.periodic(context)
        val request =
            PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES)
                .setConstraints(connected)
                .build()
        WorkManager
            .getInstance(context)
            .enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.KEEP, request)
    }

    fun cancel(context: Context) {
        val manager = WorkManager.getInstance(context)
        manager.cancelUniqueWork(ONCE)
        manager.cancelUniqueWork(PERIODIC)
        manager.cancelUniqueWork(PUSH)
        FileWorker.cancel(context)
    }
}
