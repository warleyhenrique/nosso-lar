package lar.app.reminders

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import lar.app.agenda.wire
import lar.app.data.ScheduledAlarm
import lar.app.sync.REMINDER_ACK
import lar.app.sync.SyncEngine
import lar.app.sync.TASK
import lar.app.sync.TASK_COMPLETION
import lar.app.tasks.completionFields
import lar.app.tasks.done
import lar.app.tasks.doneFields
import lar.app.tasks.occurrenceDate
import lar.app.tasks.recurrence
import java.time.Duration
import java.time.Instant
import java.time.ZoneId

// O que agendar, tocar e apagar, e o que cada ação da notificação grava (docs/07-lembretes.md).

/** Celular desligado na hora: ao voltar, toca se não passou mais que isto. */
private val GRACE: Duration = Duration.ofHours(2)

/** Até onde se olha para trás e para a frente. */
val WINDOW: Duration = Duration.ofHours(48)

val SNOOZE: Duration = Duration.ofMinutes(10)

data class Reconciled(
    /** Linhas a gravar. */
    val save: List<ScheduledAlarm>,
    /** Linhas a apagar. */
    val remove: List<String>,
    /** Notificações a tirar da tela. */
    val cancel: List<String>,
    /** O que toca agora. */
    val ring: List<Firing>,
    /** Os instantes para acordar o celular. */
    val wake: List<Instant>,
)

/** Compara o que devia tocar (`planned`, desde 48 h atrás) com o que o celular já agendou. */
fun reconcile(
    planned: List<Firing>,
    scheduled: List<ScheduledAlarm>,
    now: Instant,
): Reconciled {
    val before = scheduled.associateBy { it.tag }
    val oldest = now.minus(GRACE).toEpochMilli()
    val save = mutableListOf<ScheduledAlarm>()
    val ring = mutableListOf<Firing>()
    val wake = sortedSetOf<Long>()
    val kept = mutableSetOf<String>()
    planned.forEach { firing ->
        val old = before[firing.tag]
        val at = firing.at.toEpochMilli()
        if (old == null && at < oldest) return@forEach
        var row = old ?: ScheduledAlarm(firing.tag, firing.reminderId, wire(firing.key), at)
        // Trocou o fuso do celular: o que ainda não tocou muda de hora.
        if (!row.fired && !row.snoozed) row = row.copy(fireAt = at)
        if (!row.fired && row.fireAt <= now.toEpochMilli()) {
            if (row.fireAt >= oldest) ring.add(firing)
            row = row.copy(fired = true)
        }
        if (row != old) save.add(row)
        if (!row.fired) wake.add(row.fireAt)
        kept.add(row.tag)
    }
    val gone = scheduled.filter { it.tag !in kept }
    // A que só envelheceu continua na tela; a encerrada, pausada ou apagada sai.
    val horizon = now.minus(WINDOW).toEpochMilli()
    return Reconciled(
        save = save,
        remove = gone.map { it.tag },
        cancel = gone.filter { it.fired && it.fireAt >= horizon }.map { it.tag },
        ring = ring,
        wake = wake.map(Instant::ofEpochMilli),
    )
}

fun ackFields(
    reminderId: String,
    key: Instant,
    action: String,
    userId: String,
    now: Instant,
): Map<String, JsonElement> =
    mapOf(
        "reminder_id" to JsonPrimitive(reminderId),
        "occurrence_at" to JsonPrimitive(wire(key)),
        "action" to JsonPrimitive(action),
        "user_id" to JsonPrimitive(userId),
        "at" to JsonPrimitive(wire(now)),
    )

/** A ocorrência de um lembrete com esta chave, se ainda existe. */
fun firingAt(
    data: ReminderData,
    reminderId: String,
    key: Instant,
    phoneZone: ZoneId,
): Firing? {
    val reminder = data.reminders.find { it.id == reminderId } ?: return null
    return firingsOf(reminder, data, key.minus(WINDOW), key.plus(WINDOW), phoneZone).find { it.key == key }
}

/** "Feito": encerra a ocorrência para todos e, se veio de uma tarefa, marca a tarefa. */
fun markDone(
    engine: SyncEngine,
    data: ReminderData,
    reminderId: String,
    key: Instant,
    userId: String,
    now: Instant,
    phoneZone: ZoneId,
) {
    // Antes de gravar: com a marca, a ocorrência deixa de ser aberta.
    val firing = firingAt(data, reminderId, key, phoneZone)
    engine.write(null, ackFields(reminderId, key, DONE, userId, now), REMINDER_ACK)
    if (firing?.origin != FROM_TASK) return
    val task = data.tasks.find { it.id == firing.itemId } ?: return
    if (task.recurrence() == null) {
        if (!task.done()) engine.write(task.id, doneFields(true, userId, now), TASK)
        return
    }
    val date = firing.itemDate ?: return
    val marked = data.completions.any { it.text("task_id") == task.id && it.occurrenceDate() == date }
    if (!marked) engine.write(null, completionFields(task.id, date, false, userId, now), TASK_COMPLETION)
}

/** "Dispensar": só para quem dispensou. */
fun dismiss(
    engine: SyncEngine,
    reminderId: String,
    key: Instant,
    userId: String,
    now: Instant,
) {
    engine.write(null, ackFields(reminderId, key, DISMISSED, userId, now), REMINDER_ACK)
}
