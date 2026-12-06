package lar.app.lists

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.longOrNull
import lar.app.sync.LocalRow
import java.text.Normalizer
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

// Regras de docs/modulos/listas.md. As mesmas, com os mesmos exemplos de teste, do servidor e da web.

private val MARKS = Regex("\\p{M}")
private val SPACES = Regex("\\s+")
private val QUANTITY = Regex("^(\\d{1,6})(?:\\s+(.+))?$")
private const val MAX_QUANTITY = 40
const val UNDO_MS = 4_000L

fun textKey(text: String): String =
    Normalizer
        .normalize(text, Normalizer.Form.NFD)
        .replace(MARKS, "")
        .lowercase()
        .trim()
        .replace(SPACES, " ")

fun LocalRow.checked(): Boolean = (values["checked"] as? JsonPrimitive)?.booleanOrNull == true

fun LocalRow.archived(): Boolean = (values["archived"] as? JsonPrimitive)?.booleanOrNull == true

fun LocalRow.position(): Double = (values["position"] as? JsonPrimitive)?.doubleOrNull ?: 0.0

fun findOpenDuplicate(
    items: List<LocalRow>,
    text: String,
): LocalRow? = items.find { !it.checked() && textKey(it.text("text").orEmpty()) == textKey(text) }

fun LocalRow.useCount(): Long = (values["use_count"] as? JsonPrimitive)?.longOrNull ?: 0

/** Marcado esta quantidade de vezes, o app sugere o favorito. */
private const val SUGGEST_AFTER = 3L

/** O favorito de mesmo texto, se houver. */
fun favoriteOf(
    favorites: List<LocalRow>,
    text: String,
): LocalRow? = favorites.find { textKey(it.text("text").orEmpty()) == textKey(text) }

/** "Sempre compramos": os favoritos que não estão abertos na lista, por uso. */
fun missingFavorites(
    favorites: List<LocalRow>,
    items: List<LocalRow>,
): List<LocalRow> =
    favorites
        .filter { findOpenDuplicate(items, it.text("text").orEmpty()) == null }
        .sortedWith(
            compareByDescending<LocalRow> { it.useCount() }
                .thenBy { textKey(it.text("text").orEmpty()) }
                .thenBy { it.id },
        )

/** Só na terceira marcação, para um "Agora não" não ser perguntado de novo. */
fun shouldSuggestFavorite(
    count: Long,
    favorites: List<LocalRow>,
    text: String,
): Boolean = count == SUGGEST_AFTER && favoriteOf(favorites, text) == null

/** O favorito criado a partir de um item. O uso não vai: só a casa soma (ADR 0038). */
fun favoriteFields(item: LocalRow): Map<String, JsonElement> =
    listOf("list_id", "text", "quantity")
        .mapNotNull { field -> item.values[field]?.let { field to it } }
        .toMap()

/** A criança não marca (ADR 0007). Quem garante é a casa; isto só esconde o que ela recusaria. */
fun isChild(role: String?): Boolean = role == "child"

/** O que ainda não foi à casa foi criado neste celular, e o "pedido por" só chega depois. */
fun requestedBy(
    item: LocalRow,
    role: String?,
    myPersonId: String?,
): String? = item.text("requested_by_person_id") ?: myPersonId.takeIf { isChild(role) && item.isNew }

/** Adulto edita tudo; a criança, só os próprios pedidos. */
fun canEditItem(
    item: LocalRow,
    role: String?,
    myPersonId: String?,
): Boolean = !isChild(role) || item.isNew || (myPersonId != null && requestedBy(item, role, myPersonId) == myPersonId)

/** Sem quantidade vale 1. Inteiros da mesma unidade somam; o resto fica junto. */
fun sumQuantity(
    first: String?,
    second: String?,
): String {
    val a = first?.trim().orEmpty().ifEmpty { "1" }
    val b = second?.trim().orEmpty().ifEmpty { "1" }
    val left = QUANTITY.find(a)
    val right = QUANTITY.find(b)
    if (left != null && right != null) {
        val unit = left.groupValues[2]
        if (textKey(unit) == textKey(right.groupValues[2])) {
            val total = left.groupValues[1].toLong() + right.groupValues[1].toLong()
            return if (unit.isEmpty()) "$total" else "$total $unit"
        }
    }
    return "$a + $b".take(MAX_QUANTITY).trim()
}

fun orderLists(lists: List<LocalRow>): List<LocalRow> =
    lists.sortedWith(compareBy({ it.position() }, { it.text("name").orEmpty().lowercase() }, { it.id }))

/** Os abertos pela ordem manual. */
fun orderOpen(items: List<LocalRow>): List<LocalRow> =
    items.filterNot { it.checked() }.sortedWith(compareBy({ it.position() }, { it.id }))

/** Os pegos pela hora de marcação. */
fun orderChecked(items: List<LocalRow>): List<LocalRow> =
    items.filter { it.checked() }.sortedWith(compareBy({ it.text("checked_at").orEmpty() }, { it.id }))

/** A ordem de quem entra no fim. */
fun nextPosition(rows: List<LocalRow>): Double = rows.maxOfOrNull { it.position() + 1 } ?: 0.0

/** A ordem nova de um item levado para o lugar `to` entre os abertos: só ele muda. */
fun positionAt(
    open: List<LocalRow>,
    id: String,
    to: Int,
): Double {
    val others = open.filterNot { it.id == id }
    val before = others.getOrNull(to - 1)?.position()
    val after = others.getOrNull(to)?.position()
    return when {
        before == null -> if (after == null) 0.0 else after - 1
        after == null -> before + 1
        else -> (before + after) / 2
    }
}

private val INSTANT = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC)

/**
 * O que muda ao marcar ou desmarcar. Quem e quando vão com o valor do celular só para a tela: a casa
 * grava os dela.
 */
fun markFields(
    checked: Boolean,
    userId: String?,
    now: Instant = Instant.now(),
): Map<String, JsonElement> =
    mapOf(
        "checked" to JsonPrimitive(checked),
        "checked_by" to (userId?.takeIf { checked }?.let(::JsonPrimitive) ?: JsonNull),
        "checked_at" to if (checked) JsonPrimitive(INSTANT.format(now)) else JsonNull,
    )

/** "Limpar pegos": os itens somem na hora e só são apagados depois dos 4 s do "Desfazer". */
class PendingClear(
    private val scope: CoroutineScope,
    private val delete: suspend (List<String>) -> Unit,
) {
    private val waiting = MutableStateFlow(emptySet<String>())
    val hidden = waiting.asStateFlow()
    private var job: Job? = null

    fun clear(ids: List<String>) {
        waiting.value = waiting.value + ids
        job?.cancel()
        job =
            scope.launch {
                delay(UNDO_MS)
                val gone = waiting.value
                delete(gone.toList())
                waiting.value = waiting.value - gone
            }
    }

    fun undo() {
        job?.cancel()
        waiting.value = emptySet()
    }
}
