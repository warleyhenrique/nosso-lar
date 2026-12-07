package lar.app.ui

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
