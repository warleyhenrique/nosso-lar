package lar.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardType
import lar.app.R
import lar.app.tasks.Freq
import lar.app.tasks.Recurrence
import lar.app.tasks.TaskDraft
import lar.app.tasks.jumpDate
import lar.app.tasks.occurrences
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.kit.LarFilterChip
import lar.app.ui.kit.LarTextField
import lar.app.ui.theme.LarTheme
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

// O seletor de repetição do formulário. Não tem tela no Stitch: só componentes que já existem.

private val CHOICES =
    listOf(
        Freq.Daily to "Todo dia",
        Freq.Weekly to "Toda semana",
        Freq.Monthly to "Todo mês",
        Freq.Yearly to "Todo ano",
    )
private val UNITS =
    listOf(
        Freq.Daily to "Dias",
        Freq.Weekly to "Semanas",
        Freq.Monthly to "Meses",
        Freq.Yearly to "Anos",
    )
private val DAYS = listOf("seg", "ter", "qua", "qui", "sex", "sáb", "dom")

private enum class End { Never, Until, Count }

/** O que está escolhido no formulário, guardado quando a tela é recriada. */
internal class RepeatState(
    freq: MutableState<Freq?>,
    custom: MutableState<Boolean>,
    interval: MutableState<String>,
    days: MutableState<String>,
    end: MutableState<String>,
    until: MutableState<String?>,
    count: MutableState<String>,
) {
    var freq by freq

    /** "Personalizar": a cada N, e o fim. */
    var custom by custom
    var interval by interval

    /** Dias da semana (1 a 7), separados por vírgula. */
    var days by days
    var end by end
    var until by until
    var count by count

    val chosenDays: Set<DayOfWeek>
        get() =
            days
                .split(",")
                .mapNotNull { it.toIntOrNull() }
                .map(DayOfWeek::of)
                .toSet()

    /** O que está no seletor, para saber se a pessoa mexeu. */
    fun snapshot(): List<Any?> = listOf(freq, custom, interval, days, end, until, count)

    fun clear() {
        freq = null
        custom = false
    }

    fun rule(): Recurrence? {
        val chosen = freq ?: return null
        return Recurrence(
            freq = chosen,
            interval = if (custom) interval.toIntOrNull()?.coerceAtLeast(1) ?: 1 else 1,
            byweekday = if (chosen == Freq.Weekly) chosenDays else emptySet(),
            until = until?.takeIf { custom && end == End.Until.name }?.let(LocalDate::parse),
            count = if (custom && end == End.Count.name) count.toIntOrNull()?.coerceAtLeast(1) ?: 1 else null,
        )
    }
}

@Composable
internal fun rememberRepeatState(start: Recurrence?): RepeatState {
    val custom = start != null && (start.interval > 1 || start.until != null || start.count != null)
    val end =
        when {
            start?.until != null -> End.Until
            start?.count != null -> End.Count
            else -> End.Never
        }
    return RepeatState(
        freq = rememberSaveable { mutableStateOf(start?.freq) },
        custom = rememberSaveable { mutableStateOf(custom) },
        interval = rememberSaveable { mutableStateOf((start?.interval ?: 1).toString()) },
        days =
            rememberSaveable {
                mutableStateOf(
                    start?.byweekday.orEmpty().joinToString(",") { it.value.toString() },
                )
            },
        end = rememberSaveable { mutableStateOf(end.name) },
        until = rememberSaveable { mutableStateOf(start?.until?.toString()) },
        count = rememberSaveable { mutableStateOf((start?.count ?: 10).toString()) },
    )
}

/** Por que a regra não pode ser salva, ou nulo. */
internal fun repeatProblem(
    rule: Recurrence?,
    date: LocalDate?,
    before: TaskDraft?,
    today: LocalDate,
): String? {
    if (rule == null || date == null) return null
    if (occurrences(rule, date).firstOrNull() == null) return "Essa repetição não tem nenhuma data."
    // Mudando a regra sem mexer no prazo, ele salta para hoje ou depois.
    val jumps = before != null && rule != before.repeat && date == before.date
    if (jumps && jumpDate(rule, date, today) == null) return "Essa repetição não tem nenhuma data de hoje em diante."
    return null
}

/** `base` é o prazo, para mostrar o dia da semana que vale sem escolha. */
@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
internal fun RepeatPicker(
    state: RepeatState,
    base: LocalDate,
    /** Na folha, o nome já está na linha que abre o seletor. */
    showLabel: Boolean = true,
    chosen: () -> Unit,
) {
    var picking by rememberSaveable { mutableStateOf(false) }

    fun choose(
        freq: Freq,
        custom: Boolean,
    ) {
        state.freq = freq
        state.custom = custom
        chosen()
    }

    if (showLabel) Text("Repetição", style = MaterialTheme.typography.labelLarge)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
        LarFilterChip("Não repete", state.freq == null, { state.clear() })
        CHOICES.forEach { (freq, label) ->
            LarFilterChip(label, state.freq == freq && !state.custom, { choose(freq, false) })
        }
        LarFilterChip("Personalizar", state.freq != null && state.custom, { choose(state.freq ?: Freq.Weekly, true) })
    }
    if (state.freq == null) return
    if (state.custom) {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            UNITS.forEach { (freq, label) -> LarFilterChip(label, state.freq == freq, { state.freq = freq }) }
        }
        NumberField("A cada quantos", state.interval) { state.interval = it.take(2) }
    }
    if (state.freq == Freq.Weekly) {
        val days = state.chosenDays
        val shown = days.ifEmpty { setOf(base.dayOfWeek) }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            DayOfWeek.entries.forEach { day ->
                LarFilterChip(
                    DAYS[day.ordinal],
                    day in shown,
                    {
                        val next = if (day in shown) shown - day else shown + day
                        state.days = next.joinToString(",") { it.value.toString() }
                    },
                    role = Role.Checkbox,
                )
            }
        }
    }
    if (!state.custom) return
    Text("Termina", style = MaterialTheme.typography.labelLarge)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
        LarFilterChip("Nunca", state.end == End.Never.name, { state.end = End.Never.name })
        LarFilterChip("Numa data", state.end == End.Until.name, {
            state.end = End.Until.name
            // Já com o prazo: fechar o calendário sem escolher não salva a regra sem fim.
            if (state.until == null) {
                state.until = base.toString()
                picking = true
            }
        })
        LarFilterChip("Depois de N vezes", state.end == End.Count.name, { state.end = End.Count.name })
    }
    if (state.end == End.Until.name) {
        LarButton(
            state.until?.let { dueText(LocalDate.parse(it), null, base) } ?: "Escolher a data final",
            { picking = true },
            variant = LarButtonVariant.Secondary,
            icon = R.drawable.ms_calendar_month,
        )
    }
    if (state.end == End.Count.name) NumberField("Quantas vezes", state.count) { state.count = it.take(3) }

    if (picking) {
        // O calendário do Material conta os dias em UTC.
        val start = state.until?.let(LocalDate::parse) ?: base
        val picker =
            rememberDatePickerState(
                initialSelectedDateMillis = start.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli(),
            )
        DatePickerDialog(
            onDismissRequest = { picking = false },
            confirmButton = {
                LarButton("Escolher", {
                    picker.selectedDateMillis?.let {
                        state.until =
                            Instant
                                .ofEpochMilli(it)
                                .atZone(ZoneOffset.UTC)
                                .toLocalDate()
                                .toString()
                    }
                    picking = false
                })
            },
            dismissButton = { LarButton("Cancelar", { picking = false }, variant = LarButtonVariant.Ghost) },
        ) { DatePicker(picker) }
    }
}

@Composable
private fun NumberField(
    label: String,
    value: String,
    change: (String) -> Unit,
) {
    LarTextField(
        value = value,
        onValueChange = { typed -> change(typed.filter { it.isDigit() }) },
        label = label,
        modifier = Modifier.fillMaxWidth(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
    )
}
