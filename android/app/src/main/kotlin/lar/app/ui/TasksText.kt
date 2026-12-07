package lar.app.ui

import lar.app.tasks.Freq
import lar.app.tasks.Recurrence
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.LocalTime
import java.time.format.DateTimeFormatter

// Os textos da tela de Tarefas que dá para testar sem desenhar.

private val WEEKDAYS = listOf("seg", "ter", "qua", "qui", "sex", "sáb", "dom")
private val DAY_MONTH = DateTimeFormatter.ofPattern("dd/MM")
private val DAY_MONTH_YEAR = DateTimeFormatter.ofPattern("dd/MM/yyyy")
private val HOUR = DateTimeFormatter.ofPattern("HH:mm")

/** "hoje", "amanhã", "ontem" ou "qui, 17/06"; com hora, " às 18:00". */
internal fun dueText(
    date: LocalDate,
    time: LocalTime?,
    today: LocalDate,
): String {
    val day =
        when (date) {
            today -> "hoje"
            today.plusDays(1) -> "amanhã"
            today.minusDays(1) -> "ontem"
            else -> {
                val format = if (date.year == today.year) DAY_MONTH else DAY_MONTH_YEAR
                "${WEEKDAYS[date.dayOfWeek.ordinal]}, ${date.format(format)}"
            }
        }
    return if (time == null) day else "$day às ${time.format(HOUR)}"
}

internal fun openSummary(open: Int): String =
    when (open) {
        0 -> "Nenhuma aberta"
        1 -> "1 aberta"
        else -> "$open abertas"
    }

internal fun doneTitle(count: Int): String = "Feitas ($count)"

/** Sem artigo: o cadastro não diz se é "o" ou "a". */
internal fun nothingWith(name: String): String = "Nada com $name."

internal fun doneByText(name: String?): String = if (name == null) "feita" else "feito por $name"

internal fun markedText(
    name: String?,
    skipped: Boolean,
): String =
    when {
        !skipped -> doneByText(name)
        name == null -> "pulada"
        else -> "pulada por $name"
    }

private val WORKDAYS = (1..5).map(DayOfWeek::of).toSet()

/** "seg, qua e sex". */
private fun dayList(days: Collection<DayOfWeek>): String {
    val names = days.sorted().map { WEEKDAYS[it.ordinal] }
    return if (names.size < 2) names.joinToString("") else names.dropLast(1).joinToString(", ") + " e " + names.last()
}

/** O texto curto, na linha da tarefa. */
internal fun repeatText(rule: Recurrence): String {
    val every = rule.interval
    if (every > 1) {
        val unit =
            when (rule.freq) {
                Freq.Daily -> "dias"
                Freq.Weekly -> "semanas"
                Freq.Monthly -> "meses"
                Freq.Yearly -> "anos"
            }
        return "A cada $every $unit"
    }
    return when (rule.freq) {
        Freq.Daily -> "Todo dia"
        Freq.Monthly -> "Todo mês"
        Freq.Yearly -> "Todo ano"
        Freq.Weekly ->
            when {
                rule.byweekday == WORKDAYS -> "Seg a sex"
                rule.byweekday.size > 1 -> dayList(rule.byweekday).replaceFirstChar { it.uppercase() }
                else -> "Toda semana"
            }
    }
}

/** No detalhe vão também os dias da semana e o fim. `base` diz o dia quando a regra não diz. */
internal fun repeatDetail(
    rule: Recurrence,
    base: LocalDate?,
): String {
    val short = repeatText(rule)
    val days = rule.byweekday.ifEmpty { listOfNotNull(base?.dayOfWeek).toSet() }
    // "Seg a sex" e a lista de dias já os dizem.
    val named = rule.freq == Freq.Weekly && (rule.interval > 1 || days.size == 1)
    val withDays = if (named) "$short: ${dayList(days)}" else short
    val end =
        when {
            rule.until != null -> ", até ${rule.until.format(DAY_MONTH_YEAR)}"
            rule.count == 1 -> ", 1 vez"
            rule.count != null -> ", ${rule.count} vezes"
            else -> ""
        }
    return withDays + end
}
