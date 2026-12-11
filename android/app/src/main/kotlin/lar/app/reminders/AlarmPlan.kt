package lar.app.reminders

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import lar.app.agenda.wire
import lar.app.data.ScheduledAlarm
import lar.app.health.SKIPPED
import lar.app.health.TAKEN
import lar.app.health.clock
import lar.app.health.doseFields
import lar.app.health.dosesAt
import lar.app.health.takenAt
import lar.app.people.shownName
import lar.app.sync.DOSE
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

/** `fireAt` da linha de uma dose fechada depois da hora. */
private const val CLOSED = -1L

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

/** A etiqueta de um toque: lembrete, chave e, no reforço da dose, o sufixo. */
data class AlarmTag(
    val reminderId: String,
    val key: Instant,
    val followup: Boolean,
)

fun parseTag(tag: String): AlarmTag? {
    val parts = tag.split('|')
    val key = parts.getOrNull(1)?.let { runCatching { Instant.parse(it) }.getOrNull() } ?: return null
    return AlarmTag(parts[0], key, parts.getOrNull(2) == "followup")
}

/** "Tomei": a dose e, em seguida, a marca que para o alarme dos outros. */
fun markTaken(
    engine: SyncEngine,
    data: ReminderData,
    reminderId: String,
    key: Instant,
    userId: String,
    now: Instant,
) {
    val medicationId = data.reminders.find { it.id == reminderId }?.text("linked_id") ?: return
    engine.write(null, doseFields(medicationId, key, TAKEN, now), DOSE)
    engine.write(null, ackFields(reminderId, key, DONE, userId, now), REMINDER_ACK)
}

/** "Não tomou" grava só a dose: uma marca faria o outro celular dizer "Tomado". */
fun markSkipped(
    engine: SyncEngine,
    data: ReminderData,
    reminderId: String,
    key: Instant,
    now: Instant,
) {
    val medicationId = data.reminders.find { it.id == reminderId }?.text("linked_id") ?: return
    engine.write(null, doseFields(medicationId, key, SKIPPED, now), DOSE)
}

/**
 * "Tomado às 15:12 · Ana", para o aviso que sai da tela quando outro marcou. Nulo se não há dose
 * tomada por outro naquela chave.
 */
fun takenByOther(
    data: ReminderData,
    tag: String,
    userId: String,
    phoneZone: ZoneId,
): String? {
    val parsed = parseTag(tag) ?: return null
    val medicationId = data.reminders.find { it.id == parsed.reminderId }?.text("linked_id") ?: return null
    val dose =
        dosesAt(data.doses, medicationId, parsed.key).firstOrNull { it.text("status") == TAKEN } ?: return null
    val by = dose.text("by_user_id") ?: return null
    if (by == userId) return null
    val personId = data.users.find { it.id == by }?.text("person_id")
    val name = data.people.find { it.id == personId }?.let(::shownName) ?: "outra pessoa"
    val at = dose.takenAt() ?: return null
    return "Tomado às ${clock(at, phoneZone)} · $name"
}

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
    val silenced = mutableListOf<String>()
    planned.forEach { firing ->
        val old = before[firing.tag]
        val at = firing.at.toEpochMilli()
        if (firing.closed) {
            // Antes da hora não se guarda nada: se o registro for apagado, toca normalmente.
            if (at > now.toEpochMilli()) return@forEach
            val row = old ?: ScheduledAlarm(firing.tag, firing.reminderId, wire(firing.key), at)
            if (row.fireAt != CLOSED) {
                if (old?.fired == true) silenced.add(row.tag)
                save.add(row.copy(fireAt = CLOSED, fired = true))
            }
            kept.add(row.tag)
            return@forEach
        }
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
    // Sem a linha não há mais como tirar a notificação depois: ela sai junto, mesmo a que só envelheceu.
    return Reconciled(
        save = save,
        remove = gone.map { it.tag },
        cancel = silenced + gone.filter { it.fired && it.fireAt != CLOSED }.map { it.tag },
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
