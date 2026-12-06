package lar.app.ui

import lar.app.people.COLORS
import lar.app.ui.theme.TokensFile
import java.time.OffsetDateTime
import java.time.ZoneOffset
import kotlin.test.Test
import kotlin.test.assertEquals

class FamilyTextTest {
    @Test
    fun `os nomes das cores sao os da tabela de tokens`() {
        val names =
            TokensFile
                .rows("Cores")
                .filter { it.first().startsWith("`person.") }
                .associate { it[0].trim('`') to it[1] }
        assertEquals(COLORS.size, names.size)
        for (token in COLORS) assertEquals(names.getValue(token), colorName(token), token)
    }

    @Test
    fun `o acesso junta login, papel e situacao`() {
        assertEquals("ana · Admin", accessAbout("ana", "admin", true))
        assertEquals("bruno · Membro · Desativado", accessAbout("bruno", "member", false))
        assertEquals("bruno", accessAbout("bruno", null, true))
    }

    @Test
    fun `o celular diz quando foi visto, a versao e o aviso na hora`() {
        val seen = OffsetDateTime.of(2027, 6, 10, 12, 5, 0, 0, ZoneOffset.UTC)
        assertEquals(
            "Último acesso: 10/06 12:05 · versão 0.9 · Avisos na hora",
            deviceAbout(seen, "0.9", true, ZoneOffset.UTC),
        )
        assertEquals("Último acesso: 10/06 12:05", deviceAbout(seen, null, false, ZoneOffset.UTC))
    }
}
