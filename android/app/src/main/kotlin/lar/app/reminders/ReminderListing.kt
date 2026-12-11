package lar.app.reminders

import lar.app.sync.LocalRow
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

// O que a tela de Lembretes lista (docs/modulos/lembretes.md).

/** Uma linha: a ocorrência, o lembrete dela (nulo no aniversário) e o que já se fez. */
data class ReminderLine(
    val firing: Firing,
    val reminder: LocalRow?,
    /** "feito", "dispensado" ou nulo. */
    val status: String? = null,
)

data class ReminderListing(
    val today: List<ReminderLine> = emptyList(),
    val tomorrow: List<ReminderLine> = emptyList(),
    val week: List<ReminderLine> = emptyList(),
    /** Os manuais que só tocam depois dos 7 dias, para não sumirem da tela. */
    val later: List<ReminderLine> = emptyList(),
    val paused: List<LocalRow> = emptyList(),
) {
    val empty: Boolean get() = today.isEmpty() && tomorrow.isEmpty() && week.isEmpty()
}

private const val PAST_DAYS = 30L

private fun status(
    firing: Firing,
    acks: List<LocalRow>,
    userId: String?,
): String? {
    val mine = acks.filter { closed(firing, listOf(it), userId) }
    return when {
        mine.any { it.text("action") == DONE } -> "feito"
        mine.isNotEmpty() -> "dispensado"
        else -> null
    }
}

private fun shown(
    data: ReminderData,
    userId: String,
    onlyMine: Boolean,
) = data.reminders.filter { !onlyMine || userId in it.recipients() }

private fun lines(
    data: ReminderData,
    userId: String,
    onlyMine: Boolean,
    birthdays: Boolean,
    from: Instant,
    to: Instant,
    zone: ZoneId,
): List<ReminderLine> {
    val mine =
        shown(data, userId, onlyMine).filter { it.active() }.flatMap { reminder ->
            firingsOf(reminder, data, from, to, zone).map {
                ReminderLine(it, reminder, status(it, data.acks, userId))
            }
        }
    val parties =
        if (birthdays) {
            plan(data.copy(reminders = emptyList()), userId, from, to, zone, true).map { ReminderLine(it, null) }
        } else {
            emptyList()
        }
    return (mine + parties).sortedBy { it.firing.at }
}

private fun startOf(
    date: LocalDate,
    zone: ZoneId,
): Instant = date.atStartOfDay(zone).toInstant()

fun listing(
    data: ReminderData,
    userId: String,
    now: Instant,
    zone: ZoneId,
    onlyMine: Boolean,
    birthdays: Boolean,
): ReminderListing {
    val today = now.atZone(zone).toLocalDate()
    val from = startOf(today, zone)
    val to = startOf(today.plusDays(8), zone).minusMillis(1)
    val all = lines(data, userId, onlyMine, birthdays, from, to, zone)
    val byDay =
        all.groupBy {
            it.firing.at
                .atZone(zone)
                .toLocalDate()
        }
    val here = all.mapNotNull { it.reminder?.id }.toSet()
    val far = to.plus(Duration.ofDays(400))
    val later =
        shown(data, userId, onlyMine)
            .filter { it.active() && it.origin() == MANUAL && it.id !in here }
            .mapNotNull { reminder ->
                firingsOf(reminder, data, to, far, zone).firstOrNull()?.let { ReminderLine(it, reminder) }
            }.sortedBy { it.firing.at }
    val items = (data.events + data.tasks + data.documents + data.vaccinations).map { it.id }.toSet()
    return ReminderListing(
        today = byDay[today].orEmpty(),
        tomorrow = byDay[today.plusDays(1)].orEmpty(),
        week =
            all.filter {
                it.firing.at
                    .atZone(zone)
                    .toLocalDate() > today.plusDays(1)
            },
        later = later,
        // O de um item que este celular não tem não aparece.
        paused =
            shown(data, userId, onlyMine)
                .filter { !it.active() && (it.origin() == MANUAL || it.text("linked_id") in items) },
    )
}

/** Os últimos 30 dias, do mais novo para o mais antigo. */
fun past(
    data: ReminderData,
    userId: String,
    now: Instant,
    zone: ZoneId,
    onlyMine: Boolean,
): List<ReminderLine> {
    val today = now.atZone(zone).toLocalDate()
    val from = startOf(today.minusDays(PAST_DAYS), zone)
    return lines(data, userId, onlyMine, false, from, startOf(today, zone).minusMillis(1), zone).reversed()
}
