package lar.app.ui

import lar.app.R
import lar.app.ui.theme.TokensFile
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ListsTextTest {
    @Test
    fun `a contagem diz para pegar e pegos, nunca faltando`() {
        assertEquals("4 para pegar, 2 pegos.", listSummary(4, 2))
        assertEquals("1 para pegar, 1 pego.", listSummary(1, 1))
        assertEquals("0 para pegar, 3 pegos.", listSummary(0, 3))
        assertFalse("faltando" in listSummary(5, 0))
    }

    @Test
    fun `a linha de apoio junta quem marcou e quem pediu`() {
        assertEquals("pedido por Clara", itemSupport(null, "Clara"))
        assertEquals("Bruno · pedido por Clara", itemSupport("Bruno", "Clara"))
        assertEquals("Bruno", itemSupport("Bruno", null))
        assertNull(itemSupport(null, null))
    }

    @Test
    fun `a barra do alto mostra a parte ja pega`() {
        assertEquals(0f, listProgress(0, 0))
        assertEquals(0.25f, listProgress(3, 1))
        assertEquals(1f, listProgress(0, 2))
    }

    @Test
    fun `o titulo dos pegos leva a contagem`() = assertEquals("Pegos · 2", pickedTitle(2))

    @Test
    fun `cada icone de lista e o da tabela de tokens`() {
        val rows = TokensFile.rows("Ícones").filter { it.firstOrNull()?.startsWith("`") == true }
        assertEquals(6, rows.size, "a tabela de ícones das listas mudou")
        for (row in rows) {
            val data = row[0].substringAfter('`').substringBefore('`')
            val symbol = row[1].trim('`')
            assertEquals(drawable(symbol), listSymbol(data), data)
            assertTrue(File("src/main/res/drawable/ms_$symbol.xml").exists(), symbol)
        }
        assertEquals(drawable("list"), listSymbol("desconhecido"))
        assertEquals(drawable("list"), listSymbol(null))
    }

    private fun drawable(symbol: String): Int = R.drawable::class.java.getField("ms_$symbol").getInt(null)
}
