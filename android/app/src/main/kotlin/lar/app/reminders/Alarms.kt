package lar.app.reminders

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.util.Log
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import lar.app.MainActivity
import lar.app.R
import lar.app.data.LarDatabase
import lar.app.data.Local
import lar.app.data.MetaKeys
import lar.app.data.RoomSyncStore
import lar.app.data.reminderData
import lar.app.health.FOLLOWUP
import lar.app.health.NO_CONNECTION
import lar.app.health.lockTitle
import lar.app.health.maybeStale
import lar.app.health.personLockTitle
import lar.app.people.shownName
import lar.app.sync.SyncEngine
import lar.app.sync.SyncScheduler
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.concurrent.TimeUnit

// O lado Android dos lembretes: alarmes exatos, notificação e as ações dela. Nada aqui pede o PIN:
// o banco abre pela chave do Keystore, como no sync (docs/06-seguranca.md).

const val REMINDER_CHANNEL = "reminders"
const val NOTICE_CHANNEL = "notices"
const val MEDICATION_CHANNEL = "medications"
const val ACTION_TAKEN = "lar.reminder.TAKEN"
const val ACTION_DONE = "lar.reminder.DONE"
const val ACTION_DISMISS = "lar.reminder.DISMISS"
const val ACTION_SNOOZE = "lar.reminder.SNOOZE"
const val EXTRA_TAG = "tag"
const val EXTRA_TITLE = "title"
const val EXTRA_TEXT = "text"
const val EXTRA_WARNING = "warning"
const val EXTRA_OPEN_REMINDERS = "open_reminders"
const val EXTRA_OPEN_DOCUMENT = "open_document"
private const val NOTIFICATION_ID = 1
private val TIME = DateTimeFormatter.ofPattern("HH:mm")

object Notifications {
    private fun manager(context: Context) = context.getSystemService(NotificationManager::class.java)

    /** Os três canais são criados juntos, para a pessoa poder ajustá-los no Android. */
    fun channel(context: Context): NotificationChannel {
        // Aviso de validade: sem som (docs/07-lembretes.md).
        val notices = NotificationChannel(NOTICE_CHANNEL, "Avisos", NotificationManager.IMPORTANCE_LOW)
        manager(context).createNotificationChannel(notices)
        // O som de alarme é do canal, e não muda depois de criado.
        val doses = NotificationChannel(MEDICATION_CHANNEL, "Remédios", NotificationManager.IMPORTANCE_HIGH)
        doses.setSound(
            RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM),
            AudioAttributes
                .Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build(),
        )
        doses.enableVibration(true)
        manager(context).createNotificationChannel(doses)
        val channel = NotificationChannel(REMINDER_CHANNEL, "Lembretes", NotificationManager.IMPORTANCE_DEFAULT)
        manager(context).createNotificationChannel(channel)
        return manager(context).getNotificationChannel(REMINDER_CHANNEL)
    }

    fun allowed(context: Context): Boolean =
        context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED &&
            manager(context).areNotificationsEnabled()

    fun channelOn(context: Context): Boolean = channel(context).importance != NotificationManager.IMPORTANCE_NONE

    /** O canal "Remédios" com som. Mudo ou desligado, a tela de Ajustes avisa. */
    fun medicationChannelOn(context: Context): Boolean {
        channel(context)
        val doses = manager(context).getNotificationChannel(MEDICATION_CHANNEL)
        return doses.importance >= NotificationManager.IMPORTANCE_DEFAULT && doses.sound != null
    }

    /** Desde o Android 14, a tela cheia do alarme pode ser negada. */
    fun fullScreenAllowed(context: Context): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE || manager(context).canUseFullScreenIntent()

    /** `false`: não apareceu, e fica para a próxima vez que os alarmes forem postos em dia. */
    fun show(
        context: Context,
        firing: Firing,
        subject: String?,
        /** Evento de saúde de adulto: o que a tela de bloqueio mostra no lugar do título (F2.2). */
        lockTitle: String? = null,
    ): Boolean {
        if (!allowed(context)) return false
        channel(context)
        if (firing.origin == FROM_MEDICATION) return showDose(context, firing, subject, lockTitle, null)
        val time = TIME.format(firing.at.atZone(ZoneId.systemDefault()))
        val builder =
            Notification
                .Builder(context, if (firing.origin == FROM_DOCUMENT) NOTICE_CHANNEL else REMINDER_CHANNEL)
                .setSmallIcon(R.drawable.ms_notifications)
                .setContentTitle(firing.title)
                .setContentText(listOfNotNull(subject, time.takeIf { firing.origin != BIRTHDAY }).joinToString(" · "))
                .setCategory(Notification.CATEGORY_REMINDER)
                .setOnlyAlertOnce(true)
                .setAutoCancel(firing.origin == BIRTHDAY)
                .setContentIntent(open(context, firing.itemId.takeIf { firing.origin == FROM_DOCUMENT }))
        if (lockTitle != null) {
            // Travado, só "Lembrete · [nome]": nada de médico, exame ou local (docs/06-seguranca.md).
            builder.setVisibility(Notification.VISIBILITY_PRIVATE)
            builder.setPublicVersion(
                Notification
                    .Builder(context, REMINDER_CHANNEL)
                    .setSmallIcon(R.drawable.ms_notifications)
                    .setContentTitle(lockTitle)
                    // "Tomei" funciona travado (06-seguranca.md).
                    .addAction(action(context, ACTION_TAKEN, "Tomei", firing.tag))
                    .addAction(action(context, ACTION_SNOOZE, "Adiar 10 min", firing.tag))
                    .build(),
            )
        }
        if (firing.origin != BIRTHDAY) {
            builder
                .addAction(action(context, ACTION_DONE, "Feito", firing.tag))
                .addAction(action(context, ACTION_DISMISS, "Dispensar", firing.tag))
                .addAction(action(context, ACTION_SNOOZE, "Adiar 10 min", firing.tag))
        }
        manager(context).notify(firing.tag, NOTIFICATION_ID, builder.build())
        return true
    }

    /** O texto do reforço, com o nome de quem toma e a hora da dose. */
    fun doseText(
        firing: Firing,
        subject: String?,
    ): String {
        val time =
            TIME.format(
                firing.at.minus(if (firing.followup) FOLLOWUP else Duration.ZERO).atZone(ZoneId.systemDefault()),
            )
        return if (firing.followup) {
            "${subject ?: "Alguém"} ainda não tomou o remédio das $time"
        } else {
            listOfNotNull(subject, time).joinToString(" · ")
        }
    }

    /**
     * A dose toca como alarme, até "Tomei" ou "Adiar", e abre em tela cheia com o celular travado
     * (docs/07-lembretes.md). Nada daqui pede o PIN.
     */
    fun showDose(
        context: Context,
        firing: Firing,
        subject: String?,
        lockTitle: String?,
        warning: String?,
    ): Boolean {
        if (!allowed(context)) return false
        channel(context)
        val text = doseText(firing, subject)
        val builder =
            Notification
                .Builder(context, MEDICATION_CHANNEL)
                .setSmallIcon(R.drawable.ms_notifications)
                .setContentTitle(firing.title)
                .setContentText(text)
                .setStyle(Notification.BigTextStyle().bigText(listOfNotNull(text, warning).joinToString("\n")))
                .setCategory(Notification.CATEGORY_ALARM)
                .setOngoing(true)
                .setContentIntent(open(context, null))
                .setFullScreenIntent(alarmScreen(context, firing.tag, lockTitle, text, warning, firing.title), true)
                .addAction(action(context, ACTION_TAKEN, "Tomei", firing.tag))
                .addAction(action(context, ACTION_SNOOZE, "Adiar 10 min", firing.tag))
        // O primeiro toque para quando o reforço assume; o reforço fica até alguém marcar.
        if (!firing.followup) builder.setTimeoutAfter(FOLLOWUP.toMillis())
        if (lockTitle != null) {
            builder.setVisibility(Notification.VISIBILITY_PRIVATE)
            builder.setPublicVersion(
                Notification
                    .Builder(context, MEDICATION_CHANNEL)
                    .setSmallIcon(R.drawable.ms_notifications)
                    .setContentTitle(lockTitle)
                    .build(),
            )
        } else {
            builder.setVisibility(Notification.VISIBILITY_PUBLIC)
        }
        val notification = builder.build()
        notification.flags = notification.flags or Notification.FLAG_INSISTENT
        manager(context).notify(firing.tag, NOTIFICATION_ID, notification)
        return true
    }

    /** Outro marcou: o alarme vira um aviso quieto por 1 hora. */
    fun showTaken(
        context: Context,
        tag: String,
        text: String,
    ) {
        if (!allowed(context)) return
        channel(context)
        val builder =
            Notification
                .Builder(context, REMINDER_CHANNEL)
                .setSmallIcon(R.drawable.ms_notifications)
                .setContentTitle(text)
                .setOnlyAlertOnce(true)
                // Aviso quieto: quem toca é o resumo do grupo, que não existe.
                .setGroup("taken")
                .setGroupAlertBehavior(Notification.GROUP_ALERT_SUMMARY)
                .setAutoCancel(true)
                .setTimeoutAfter(TimeUnit.HOURS.toMillis(1))
                .setContentIntent(open(context, null))
                .setVisibility(Notification.VISIBILITY_PRIVATE)
        manager(context).notify(tag, NOTIFICATION_ID, builder.build())
    }

    private fun alarmScreen(
        context: Context,
        tag: String,
        lockTitle: String?,
        text: String,
        warning: String?,
        title: String,
    ): PendingIntent {
        val intent =
            Intent(context, DoseAlarmActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                .setData(Uri.fromParts("lar", tag, "alarm"))
                .putExtra(EXTRA_TAG, tag)
                // De adulto, a tela cheia sobre o bloqueio mostra só "Lembrete · [nome]".
                .putExtra(EXTRA_TITLE, lockTitle ?: title)
                .putExtra(EXTRA_TEXT, if (lockTitle == null) text else null)
                .putExtra(EXTRA_WARNING, warning)
        return PendingIntent.getActivity(context, 0, intent, FLAGS)
    }

    fun cancel(
        context: Context,
        tag: String,
    ) = manager(context).cancel(tag, NOTIFICATION_ID)

    fun cancelAll(context: Context) = manager(context).cancelAll()

    /** O aviso de validade abre o documento; os outros, a tela de Lembretes. */
    private fun open(
        context: Context,
        documentId: String?,
    ): PendingIntent {
        val intent =
            Intent(context, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        if (documentId == null) {
            intent.putExtra(EXTRA_OPEN_REMINDERS, true)
        } else {
            intent
                // O endereço diferencia o PendingIntent de um documento do de outro.
                .setData(Uri.fromParts("lar", documentId, null))
                .putExtra(EXTRA_OPEN_DOCUMENT, documentId)
        }
        return PendingIntent.getActivity(context, 0, intent, FLAGS)
    }

    private fun action(
        context: Context,
        name: String,
        label: String,
        tag: String,
    ): Notification.Action {
        val intent =
            Intent(context, ReminderActionReceiver::class.java)
                .setAction(name)
                // O endereço diferencia um PendingIntent do outro.
                .setData(Uri.fromParts("lar", tag, name))
                .putExtra(EXTRA_TAG, tag)
        val pending = PendingIntent.getBroadcast(context, 0, intent, FLAGS)
        return Notification.Action.Builder(null, label, pending).build()
    }
}

private const val FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

object AlarmCenter {
    private const val REFILL = "alarm-refill"
    private const val REFILL_NOW = "alarm-refill-now"

    /** Depois do sync: uma falha nos alarmes não é falha do sync. */
    fun after(
        context: Context,
        database: LarDatabase,
    ) = safely { apply(context, database) }

    /** Põe os alarmes e as notificações em dia. Fora da thread principal. */
    fun refresh(context: Context) {
        val (_, database) = Local.store(context).openPaired() ?: return
        apply(context.applicationContext, database)
    }

    @Synchronized
    fun apply(
        context: Context,
        database: LarDatabase,
        now: Instant = Instant.now(),
    ) {
        val dao = database.sync()
        val userId = dao.meta(MetaKeys.USER_ID) ?: return
        val data = database.reminderData()
        val birthdays = dao.meta(MetaKeys.BIRTHDAYS) != "0" && dao.meta(MetaKeys.ROLE) != "child"
        val planned =
            plan(data, userId, now.minus(WINDOW), now.plus(WINDOW), ZoneId.systemDefault(), birthdays)
        val result = reconcile(planned, dao.alarms(), now)
        // Os próximos alarmes primeiro: uma falha ao mostrar não pode deixar o celular sem eles.
        result.wake.forEach { schedule(context, it) }
        val zone = ZoneId.systemDefault()
        result.cancel.forEach { Notifications.cancel(context, it) }
        // Marcado em outro celular: fica "Tomado às 08:12 · Ana" por uma hora, um por dose.
        result.cancel.distinctBy { it.removeSuffix("|followup") }.forEach { tag ->
            takenByOther(data, tag, userId, zone)?.let { text ->
                safely { Notifications.showTaken(context, tag.removeSuffix("|followup"), text) }
            }
        }
        val warning =
            NO_CONNECTION.takeIf {
                maybeStale(dao.meta(MetaKeys.LAST_OK)?.toLong(), dao.meta(MetaKeys.FAILED) != null, now)
            }
        val names = data.people.associate { it.id to shownName(it) }
        val day = now.atZone(ZoneId.systemDefault()).toLocalDate()
        val silent =
            result.ring
                .filterNot { firing ->
                    var shown = false
                    val dose = data.vaccinations.find { it.id == firing.itemId }
                    val locked =
                        when {
                            firing.origin == FROM_MEDICATION ->
                                personLockTitle(
                                    data.medications.find { it.id == firing.itemId }?.text("person_id"),
                                    data.people,
                                    day,
                                )
                            firing.origin == FROM_EVENT ->
                                lockTitle(data.events.find { it.id == firing.itemId }, data.people, day)
                            dose != null -> personLockTitle(dose.text("person_id"), data.people, day)
                            else -> null
                        }
                    safely {
                        shown =
                            if (firing.followup) {
                                // O reforço substitui o primeiro toque na tela.
                                Notifications.cancel(context, firing.tag.removeSuffix("|followup"))
                                Notifications.showDose(context, firing, names[firing.subjectId], locked, warning)
                            } else {
                                Notifications.show(context, firing, names[firing.subjectId], locked)
                            }
                    }
                    shown
                }.map { it.tag }
                .toSet()
        database.runInTransaction {
            result.remove.forEach(dao::deleteAlarm)
            result.save.forEach { dao.save(if (it.tag in silent) it.copy(fired = false) else it) }
        }
    }

    /**
     * Um alarme por instante. O que sobrar de um lembrete apagado acorda o app, que não acha nada
     * para tocar.
     */
    @SuppressLint("ScheduleExactAlarm") // USE_EXACT_ALARM: é um app de lembretes (docs/07-lembretes.md).
    private fun schedule(
        context: Context,
        at: Instant,
    ) {
        val alarms = context.getSystemService(AlarmManager::class.java)
        val intent = Intent(context, AlarmReceiver::class.java).setData(Uri.parse("lar:alarm/${at.toEpochMilli()}"))
        val pending = PendingIntent.getBroadcast(context, 0, intent, FLAGS)
        if (alarms.canScheduleExactAlarms()) {
            alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at.toEpochMilli(), pending)
        } else {
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at.toEpochMilli(), pending)
        }
    }

    /** A ação de uma notificação. */
    fun act(
        context: Context,
        action: String,
        tag: String,
        now: Instant = Instant.now(),
    ) {
        val (_, database) = Local.store(context).openPaired() ?: return
        act(context.applicationContext, database, action, tag, now)
        SyncScheduler.afterWrite(context)
        // O "Feito" tem de parar o do outro em segundos, mesmo com o app fechado.
        if (action != ACTION_SNOOZE) SyncScheduler.now(context)
    }

    @Synchronized
    fun act(
        context: Context,
        database: LarDatabase,
        action: String,
        tag: String,
        now: Instant,
    ) {
        val dao = database.sync()
        val userId = dao.meta(MetaKeys.USER_ID) ?: return
        val parsed = parseTag(tag) ?: return
        val (reminderId, key) = parsed
        val engine = SyncEngine(RoomSyncStore(database))
        when (action) {
            ACTION_DONE ->
                markDone(
                    engine,
                    database.reminderData(),
                    reminderId,
                    key,
                    userId,
                    now,
                    ZoneId.systemDefault(),
                )
            ACTION_DISMISS -> dismiss(engine, reminderId, key, userId, now)
            ACTION_TAKEN ->
                database.runInTransaction {
                    markTaken(engine, database.reminderData(), reminderId, key, userId, now)
                }
            ACTION_SNOOZE ->
                dao.alarm(tag)?.let {
                    dao.save(it.copy(fireAt = now.plus(SNOOZE).toEpochMilli(), fired = false, snoozed = true))
                }
        }
        Notifications.cancel(context, tag)
        // O primeiro toque e o reforço fecham juntos.
        if (action == ACTION_TAKEN) {
            Notifications.cancel(context, tag.removeSuffix("|followup"))
            Notifications.cancel(context, tag.removeSuffix("|followup") + "|followup")
        }
        apply(context, database, now)
    }

    /** A cada 6 h, sem depender de rede, a janela de alarmes é completada. */
    fun periodic(context: Context) {
        val request = PeriodicWorkRequestBuilder<AlarmWorker>(6, TimeUnit.HOURS).build()
        WorkManager
            .getInstance(context)
            .enqueueUniquePeriodicWork(REFILL, ExistingPeriodicWorkPolicy.KEEP, request)
    }

    /** Depois de uma gravação neste celular. */
    fun soon(context: Context) {
        val request = OneTimeWorkRequestBuilder<AlarmWorker>().build()
        WorkManager.getInstance(context).enqueueUniqueWork(REFILL_NOW, ExistingWorkPolicy.APPEND_OR_REPLACE, request)
    }

    @Synchronized
    fun stop(context: Context) {
        WorkManager.getInstance(context).cancelUniqueWork(REFILL)
        WorkManager.getInstance(context).cancelUniqueWork(REFILL_NOW)
        Notifications.cancelAll(context)
    }
}

/** Sem a mensagem do erro: ela pode trazer dado da família. */
private fun safely(block: () -> Unit) {
    try {
        block()
    } catch (error: Exception) {
        Log.e("NossoLar", "lembrete falhou: ${error.javaClass.name}")
    }
}

private fun BroadcastReceiver.inBackground(block: () -> Unit) {
    val pending = goAsync()
    CoroutineScope(Dispatchers.IO).launch {
        try {
            safely(block)
        } finally {
            pending.finish()
        }
    }
}

/** Chegou a hora de um alarme. */
class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(
        context: Context,
        intent: Intent,
    ) = inBackground { AlarmCenter.refresh(context) }
}

/** Reiniciou, trocou a hora, o fuso ou a versão do app: os alarmes são postos de novo. */
class RescheduleReceiver : BroadcastReceiver() {
    private val expected =
        setOf(
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_MY_PACKAGE_REPLACED,
            Intent.ACTION_TIME_CHANGED,
            Intent.ACTION_TIMEZONE_CHANGED,
        )

    override fun onReceive(
        context: Context,
        intent: Intent,
    ) {
        if (intent.action !in expected) return
        inBackground {
            // Sem esperar o app ser aberto.
            AlarmCenter.periodic(context)
            AlarmCenter.refresh(context)
        }
    }
}

class ReminderActionReceiver : BroadcastReceiver() {
    override fun onReceive(
        context: Context,
        intent: Intent,
    ) {
        val action = intent.action ?: return
        val tag = intent.getStringExtra(EXTRA_TAG) ?: return
        inBackground { AlarmCenter.act(context, action, tag) }
    }
}

class AlarmWorker(
    context: Context,
    parameters: WorkerParameters,
) : CoroutineWorker(context, parameters) {
    override suspend fun doWork(): Result {
        safely { AlarmCenter.refresh(applicationContext) }
        return Result.success()
    }
}
