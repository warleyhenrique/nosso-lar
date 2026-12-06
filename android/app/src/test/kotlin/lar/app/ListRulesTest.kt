package lar.app

import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import lar.app.lists.PendingClear
import lar.app.lists.UNDO_MS
import lar.app.lists.canEditItem
import lar.app.lists.favoriteFields
import lar.app.lists.findOpenDuplicate
import lar.app.lists.missingFavorites
import lar.app.lists.orderChecked
import lar.app.lists.orderOpen
import lar.app.lists.positionAt
import lar.app.lists.requestedBy
import lar.app.lists.shouldSuggestFavorite
import lar.app.lists.sumQuantity
import lar.app.lists.textKey
import lar.app.sync.LocalRow
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

private fun item(
    id: String,
    position: Int = 0,
    checkedAt: String? = null,
): LocalRow {
    val values = mutableMapOf<String, JsonElement>("text" to JsonPrimitive(id), "position" to JsonPrimitive(position))
    values["checked"] = JsonPrimitive(checkedAt != null)
    if (checkedAt != null) values["checked_at"] = JsonPrimitive(checkedAt)
    return LocalRow(id, values)
}

private fun favorite(
    text: String,
    uses: Int = 0,
) = LocalRow(text, mapOf("text" to JsonPrimitive(text), "use_count" to JsonPrimitive(uses)))

@OptIn(ExperimentalCoroutinesApi::class)
class ListRulesTest {
    @Test
    fun `criterio 3 - sempre compramos mostra os que nao estao abertos, por uso`() {
        // O mesmo exemplo da web.
        val favorites = listOf(favorite("leite", 9), favorite("pão", 5), favorite("ovos", 1), favorite("café", 3))
        val items = listOf(item("Leite"), item("pão"), item("café", checkedAt = "x"))

        assertEquals(listOf("café", "ovos"), missingFavorites(favorites, items).map { it.id })
    }

    @Test
    fun `sugere favorito so na terceira marcacao e sem favorito`() {
        val sizes = (1L..5L).filter { shouldSuggestFavorite(it, emptyList(), "leite") }

        assertEquals(listOf(3L), sizes)
        assertFalse(shouldSuggestFavorite(3, listOf(favorite("Leite")), "leite"))
    }

    @Test
    fun `favorito criado de um item nao leva uso nem marca`() {
        val values =
            mapOf(
                "list_id" to JsonPrimitive("mercado"),
                "text" to JsonPrimitive("leite"),
                "checked" to JsonPrimitive(true),
                "use_count" to JsonPrimitive(7),
            )

        assertEquals(setOf("list_id", "text"), favoriteFields(LocalRow("a", values)).keys)
    }

    @Test
    fun `crianca edita so os proprios pedidos`() {
        val mine = LocalRow("a", mapOf("requested_by_person_id" to JsonPrimitive("clara")))
        val other = item("leite")
        val notSent = LocalRow("b", isNew = true)

        assertTrue(canEditItem(mine, "child", "clara"))
        assertFalse(canEditItem(other, "child", "clara"))
        assertFalse(canEditItem(other, "child", null))
        assertTrue(canEditItem(notSent, "child", "clara"))
        assertEquals("clara", requestedBy(notSent, "child", "clara"))
        assertNull(requestedBy(notSent, "member", "bruno"))
        assertTrue(canEditItem(other, "member", "bruno"))
    }

    @Test
    fun `compara sem acento, caixa e espacos`() {
        // Os mesmos exemplos do servidor e da web.
        listOf(
            "Leite" to "leite",
            " leite " to "leite",
            "LEITE" to "leite",
            "Pão" to "pao",
            "Café  solúvel" to "cafe soluvel",
        ).forEach { (raw, key) -> assertEquals(key, textKey(raw)) }
    }

    @Test
    fun `soma quantidades`() {
        assertEquals("3", sumQuantity("2", ""))
        assertEquals("2", sumQuantity(null, null))
        assertEquals("5", sumQuantity("2", "3"))
        assertEquals("3 kg", sumQuantity("2 kg", "1 KG"))
        assertEquals("1 kg + 2", sumQuantity("1 kg", "2"))
        assertEquals("pacote grande + 1", sumQuantity("pacote grande", ""))
    }

    @Test
    fun `so um item aberto e repetido`() {
        assertEquals("leite", findOpenDuplicate(listOf(item("leite")), "Leite")?.id)
        assertNull(findOpenDuplicate(listOf(item("leite", checkedAt = "x")), "Leite"))
    }

    @Test
    fun `abertos pela ordem manual, pegos pela hora`() {
        val items =
            listOf(
                item("b", 2),
                item("a", 1),
                item("d", checkedAt = "2027-06-10T12:00:02.000Z"),
                item("c", checkedAt = "2027-06-10T12:00:01.000Z"),
            )
        assertEquals(listOf("a", "b"), orderOpen(items).map { it.id })
        assertEquals(listOf("c", "d"), orderChecked(items).map { it.id })
    }

    @Test
    fun `arrastar muda so a ordem do item levado`() {
        val open = listOf(item("a", 0), item("b", 1), item("c", 2))
        assertEquals(-1.0, positionAt(open, "c", 0))
        assertEquals(0.5, positionAt(open, "c", 1))
        assertEquals(3.0, positionAt(open, "a", 2))
    }

    @Test
    fun `criterio 7 - desfazer nao apaga nada`() =
        runTest {
            val deleted = mutableListOf<String>()
            val clearing = PendingClear(this) { deleted.addAll(it) }
            clearing.clear(listOf("a", "b", "c"))
            assertEquals(setOf("a", "b", "c"), clearing.hidden.value)
            advanceTimeBy(UNDO_MS / 2)
            clearing.undo()
            advanceTimeBy(UNDO_MS * 2)
            assertEquals(emptySet(), clearing.hidden.value)
            assertEquals(emptyList(), deleted)
        }

    @Test
    fun `sem desfazer, apaga depois de 4 segundos`() =
        runTest {
            val deleted = mutableListOf<String>()
            val clearing = PendingClear(this) { deleted.addAll(it) }
            clearing.clear(listOf("a"))
            advanceTimeBy(UNDO_MS - 1)
            assertEquals(emptyList(), deleted)
            advanceTimeBy(2)
            runCurrent()
            assertEquals(listOf("a"), deleted)
        }
}
