package lar.app.tasks

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.temporal.TemporalAdjusters

// A regra de repetição de docs/03-modelo-de-dados.md, de tarefas e eventos. Contas só com datas.
// Os mesmos casos testam a web: contract/fixtures/recurrence.json.

enum class Freq(
    val value: String,
) {
    Daily("daily"),
    Weekly("weekly"),
    Monthly("monthly"),
    Yearly("yearly"),
}

/** Os dias da semana como o contrato os escreve, de segunda a domingo. */
private val WEEKDAY_CODES = listOf("mo", "tu", "we", "th", "fr", "sa", "su")

/** Nenhuma conta passa daqui, para uma regra estranha não rodar sem fim. */
private const val LAST_YEAR = 3000

data class Recurrence(
    val freq: Freq,
    val interval: Int = 1,
    /** Só na semanal. Vazio vale o dia da semana da data base. */
    val byweekday: Set<DayOfWeek> = emptySet(),
    val until: LocalDate? = null,
    val count: Int? = null,
)

/** Como a casa guarda: sem chaves vazias, e os dias na ordem da semana. */
fun Recurrence.toJson(): JsonObject {
    val fields = mutableMapOf<String, JsonElement>()
    fields["freq"] = JsonPrimitive(freq.value)
    fields["interval"] = JsonPrimitive(interval)
    if (byweekday.isNotEmpty()) {
        fields["byweekday"] = JsonArray(byweekday.sorted().map { JsonPrimitive(WEEKDAY_CODES[it.ordinal]) })
    }
    until?.let { fields["until"] = JsonPrimitive(it.toString()) }
    count?.let { fields["count"] = JsonPrimitive(it) }
    return JsonObject(fields)
}

/** Nulo se não há regra, ou se é de um tipo que este app não conhece. */
fun parseRecurrence(json: JsonElement?): Recurrence? {
    val fields = json as? JsonObject ?: return null

    fun text(field: String) = (fields[field] as? JsonPrimitive)?.contentOrNull

    fun number(field: String) = (fields[field] as? JsonPrimitive)?.intOrNull

    val freq = Freq.entries.find { it.value == text("freq") } ?: return null
    val days =
        (fields["byweekday"] as? JsonArray)
            .orEmpty()
            .map { WEEKDAY_CODES.indexOf((it as? JsonPrimitive)?.contentOrNull) }
            .filter { it >= 0 }
            .map { DayOfWeek.of(it + 1) }
            .toSet()
    return Recurrence(
        freq = freq,
        interval = (number("interval") ?: 1).coerceAtLeast(1),
        byweekday = days,
        until = text("until")?.let { runCatching { LocalDate.parse(it) }.getOrNull() },
        count = number("count"),
    )
}

private fun steps() = generateSequence(0L) { it + 1 }

/** As datas da regra a partir da data base, em ordem. */
fun occurrences(
    rule: Recurrence,
    base: LocalDate,
): Sequence<LocalDate> {
    val every = rule.interval.toLong()
    // Cada data sai da base, nunca da anterior: assim o dia 31 não vira 28 para sempre.
    val all =
        when (rule.freq) {
            Freq.Daily -> steps().map { base.plusDays(it * every) }
            Freq.Monthly -> steps().map { base.plusMonths(it * every) }
            Freq.Yearly -> steps().map { base.plusYears(it * every) }
            Freq.Weekly -> {
                val monday = base.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))
                val days = rule.byweekday.ifEmpty { setOf(base.dayOfWeek) }.sorted()
                steps()
                    .flatMap { week ->
                        val start = monday.plusWeeks(week * every)
                        days.asSequence().map { start.plusDays(it.ordinal.toLong()) }
                    }.filter { it >= base }
            }
        }
    val until = rule.until
    val bounded = all.takeWhile { it.year < LAST_YEAR && (until == null || it <= until) }
    return rule.count?.let { bounded.take(it) } ?: bounded
}

/** A data do aniversário no ano. Nulo no ano do nascimento e antes: o primeiro é o de 1 ano. */
fun birthdayIn(
    birthDate: LocalDate,
    year: Int,
): LocalDate? {
    if (year <= birthDate.year) return null
    return occurrences(Recurrence(Freq.Yearly), birthDate).firstOrNull { it.year >= year }
}

/** Os aniversários dentro do intervalo (datas inclusivas), com a idade que a pessoa faz. */
fun birthdaysBetween(
    birthDate: LocalDate,
    from: LocalDate,
    to: LocalDate,
): List<Pair<LocalDate, Int>> =
    (from.year..to.year).mapNotNull { year ->
        val date = birthdayIn(birthDate, year)?.takeIf { it >= from && it <= to }
        date?.let { it to year - birthDate.year }
    }

/** O resultado de "Este e os próximos" numa data. */
sealed interface Split {
    /** Na primeira ocorrência, é o mesmo que "Todos". */
    data object All : Split

    /** No fim de um mês curto, a série nova perderia o dia 31 (ou o 29/02). */
    data object Blocked : Split

    data class Two(
        val before: Recurrence,
        val after: Recurrence,
    ) : Split
}

/** A regra encurtada até a véspera de `date` e a da série nova, que começa nela. */
fun splitRule(
    rule: Recurrence,
    base: LocalDate,
    date: LocalDate,
): Split {
    val earlier = occurrences(rule, base).takeWhile { it < date }.count()
    if (earlier == 0) return Split.All
    val sameDay = rule.freq == Freq.Monthly || rule.freq == Freq.Yearly
    if (sameDay && date.dayOfMonth != base.dayOfMonth) return Split.Blocked
    return Split.Two(
        before = rule.copy(count = null, until = date.minusDays(1)),
        after = rule.copy(count = rule.count?.let { it - earlier }),
    )
}

/** A primeira ocorrência, desde a base, que ninguém marcou nem pulou. */
fun openOccurrence(
    rule: Recurrence,
    base: LocalDate,
    marked: Set<LocalDate>,
): LocalDate? = occurrences(rule, base).firstOrNull { it !in marked }

/**
 * Para onde vai o prazo quando a repetição muda: a primeira data da regra nova de hoje em diante.
 * No mensal e no anual, com o mesmo dia do mês. A contagem de vezes recomeça nela.
 */
fun jumpDate(
    rule: Recurrence,
    from: LocalDate,
    today: LocalDate,
): LocalDate? {
    val sameDay = rule.freq == Freq.Monthly || rule.freq == Freq.Yearly
    return occurrences(rule.copy(count = null), from)
        .firstOrNull { it >= today && (!sameDay || it.dayOfMonth == from.dayOfMonth) }
}
