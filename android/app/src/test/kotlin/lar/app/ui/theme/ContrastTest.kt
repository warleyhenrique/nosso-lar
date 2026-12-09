package lar.app.ui.theme

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import kotlin.test.Test
import kotlin.test.assertTrue

/** Texto 4,5:1; borda de campo e ícone 3:1 (tokens.md, Acessibilidade). */
class ContrastTest {
    private fun ratio(
        a: Color,
        b: Color,
    ): Double {
        val x = a.luminance().toDouble()
        val y = b.luminance().toDouble()
        return (maxOf(x, y) + 0.05) / (minOf(x, y) + 0.05)
    }

    private fun assertText(
        name: String,
        text: Color,
        background: Color,
        minimum: Double = 4.5,
    ) {
        val value = ratio(text, background)
        assertTrue(value >= minimum, "$name: contraste $value, o mínimo é $minimum")
    }

    private val modes = listOf(Triple("claro", lightScheme, larColors), Triple("escuro", darkScheme, larDarkColors))

    @Test
    fun `texto do Material 3 sobre seus fundos`() {
        for ((mode, s, c) in modes) {
            fun check(
                name: String,
                text: Color,
                background: Color,
            ) = assertText("$name ($mode)", text, background)
            check("on-background", s.onBackground, s.background)
            check("on-surface em cartão", s.onSurface, s.surfaceBright)
            check("on-surface-variant", s.onSurfaceVariant, s.surface)
            check("on-surface-variant em cartão", s.onSurfaceVariant, s.surfaceBright)
            check("on-primary", s.onPrimary, s.primary)
            check("on-primary-container", s.onPrimaryContainer, s.primaryContainer)
            check("on-secondary", s.onSecondary, s.secondary)
            check("on-secondary-container", s.onSecondaryContainer, s.secondaryContainer)
            check("on-tertiary", s.onTertiary, s.tertiary)
            check("on-tertiary-container", s.onTertiaryContainer, s.tertiaryContainer)
            check("on-error", s.onError, s.error)
            check("on-error-container", s.onErrorContainer, s.errorContainer)
            check("inverse-on-surface", s.inverseOnSurface, s.inverseSurface)
            check("inverse-primary no aviso", s.inversePrimary, s.inverseSurface)
            check("primary como link", s.primary, s.surface)
            check("rótulo escolhido da barra de baixo", s.primary, s.surfaceBright)
            check("ação no aviso de atenção", s.primary, c.warningContainer)
            check("ação no aviso de erro", s.primary, s.errorContainer)
        }
    }

    @Test
    fun `borda de campo e icone passam de 3 para 1`() {
        for ((mode, s, c) in modes) {
            assertText("outline sobre cartão ($mode)", s.outline, s.surfaceBright, 3.0)
            assertText("outline sobre a página ($mode)", s.outline, s.surface, 3.0)
            assertText("ponto de sucesso ($mode)", c.success, s.surfaceBright, 3.0)
            assertText("ponto de atenção ($mode)", c.warning, s.surfaceBright, 3.0)
        }
    }

    @Test
    fun `estados e pasteis`() {
        for ((mode, _, c) in modes) {
            assertText("success ($mode)", c.onSuccess, c.success)
            assertText("success-container ($mode)", c.onSuccessContainer, c.successContainer)
            assertText("warning ($mode)", c.onWarning, c.warning)
            assertText("warning-container ($mode)", c.onWarningContainer, c.warningContainer)
            // O ícone escolhido da barra de baixo é este par.
            assertText("butter ($mode)", c.onPastelButter, c.pastelButter)
            assertText("sky ($mode)", c.onPastelSky, c.pastelSky)
            assertText("sage ($mode)", c.onPastelSage, c.pastelSage)
            assertText("peach ($mode)", c.onPastelPeach, c.pastelPeach)
            assertText("lavender ($mode)", c.onPastelLavender, c.pastelLavender)
            for (token in listOf("person.1", "person.2", "person.3", "person.4", "person.5")) {
                val person = c.person(token)
                assertText("inicial de $token ($mode)", person.initial, person.background, 8.0)
            }
        }
    }

    @Test
    fun `estrela de favorito cheia usa secondary e passa de 3 para 1 no cartao`() {
        for ((mode, s, _) in modes) assertText("secondary no cartão ($mode)", s.secondary, s.surfaceBright, 3.0)
    }
}
