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

    @Test
    fun `texto do Material 3 sobre seus fundos`() {
        val s = lightScheme
        assertText("on-background", s.onBackground, s.background)
        assertText("on-surface em cartão", s.onSurface, s.surfaceBright)
        assertText("on-surface-variant", s.onSurfaceVariant, s.surface)
        assertText("on-surface-variant em cartão", s.onSurfaceVariant, s.surfaceBright)
        assertText("on-primary", s.onPrimary, s.primary)
        assertText("on-primary-container", s.onPrimaryContainer, s.primaryContainer)
        assertText("on-secondary", s.onSecondary, s.secondary)
        assertText("on-secondary-container", s.onSecondaryContainer, s.secondaryContainer)
        assertText("on-tertiary", s.onTertiary, s.tertiary)
        assertText("on-tertiary-container", s.onTertiaryContainer, s.tertiaryContainer)
        assertText("on-error", s.onError, s.error)
        assertText("on-error-container", s.onErrorContainer, s.errorContainer)
        assertText("inverse-on-surface", s.inverseOnSurface, s.inverseSurface)
        assertText("inverse-primary no aviso", s.inversePrimary, s.inverseSurface)
        assertText("primary como link", s.primary, s.surface)
    }

    @Test
    fun `borda de campo e icone passam de 3 para 1`() {
        assertText("outline sobre cartão", lightScheme.outline, lightScheme.surfaceBright, 3.0)
        assertText("outline sobre a página", lightScheme.outline, lightScheme.surface, 3.0)
    }

    @Test
    fun `estados e pasteis`() {
        val c = larColors
        assertText("success", c.onSuccess, c.success)
        assertText("success-container", c.onSuccessContainer, c.successContainer)
        assertText("warning", c.onWarning, c.warning)
        assertText("warning-container", c.onWarningContainer, c.warningContainer)
        assertText("butter", c.onPastelButter, c.pastelButter)
        assertText("sky", c.onPastelSky, c.pastelSky)
        assertText("sage", c.onPastelSage, c.pastelSage)
        assertText("peach", c.onPastelPeach, c.pastelPeach)
        assertText("lavender", c.onPastelLavender, c.pastelLavender)
        for (token in listOf("person.1", "person.2", "person.3", "person.4", "person.5")) {
            val person = c.person(token)
            assertText("inicial de $token", person.initial, person.background, 8.0)
        }
    }

    @Test
    fun `estrela de favorito cheia usa secondary e passa de 3 para 1 no cartao`() {
        assertText("secondary no cartão", lightScheme.secondary, lightScheme.surfaceBright, 3.0)
    }
}
