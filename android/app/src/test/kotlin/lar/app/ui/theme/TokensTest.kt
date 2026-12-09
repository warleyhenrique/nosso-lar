package lar.app.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ColorScheme
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** O tema do app tem de bater, valor a valor, com as tabelas de `docs/design/tokens.md`. */
class TokensTest {
    private fun hex(color: Color): String = "#%06X".format(color.value.shr(32).toLong() and 0xFFFFFF)

    /** Alguma linha do arquivo cita o papel entre crases e o valor em hexadecimal. */
    private fun assertDocumented(
        role: String,
        color: Color,
    ) {
        val value = hex(color)
        val found = TokensFile.lines.any { "`$role`" in it && value in it.uppercase() }
        assertTrue(found, "tokens.md não traz `$role` com $value")
    }

    private fun materialRoles(s: ColorScheme) =
        mapOf(
            "primary" to s.primary,
            "on-primary" to s.onPrimary,
            "primary-container" to s.primaryContainer,
            "on-primary-container" to s.onPrimaryContainer,
            "inverse-primary" to s.inversePrimary,
            "secondary" to s.secondary,
            "on-secondary" to s.onSecondary,
            "secondary-container" to s.secondaryContainer,
            "on-secondary-container" to s.onSecondaryContainer,
            "tertiary" to s.tertiary,
            "on-tertiary" to s.onTertiary,
            "tertiary-container" to s.tertiaryContainer,
            "on-tertiary-container" to s.onTertiaryContainer,
            "error" to s.error,
            "on-error" to s.onError,
            "error-container" to s.errorContainer,
            "on-error-container" to s.onErrorContainer,
            "background" to s.background,
            "on-background" to s.onBackground,
            "surface" to s.surface,
            "on-surface" to s.onSurface,
            "surface-variant" to s.surfaceVariant,
            "on-surface-variant" to s.onSurfaceVariant,
            "inverse-surface" to s.inverseSurface,
            "inverse-on-surface" to s.inverseOnSurface,
            "outline" to s.outline,
            "outline-variant" to s.outlineVariant,
            "scrim" to s.scrim,
            "surface-bright" to s.surfaceBright,
            "surface-dim" to s.surfaceDim,
            "surface-container-lowest" to s.surfaceContainerLowest,
            "surface-container-low" to s.surfaceContainerLow,
            "surface-container" to s.surfaceContainer,
            "surface-container-high" to s.surfaceContainerHigh,
            "surface-container-highest" to s.surfaceContainerHighest,
        )

    private fun larRoles(c: LarColors) =
        mapOf(
            "accent" to c.accent,
            "success" to c.success,
            "on-success" to c.onSuccess,
            "success-container" to c.successContainer,
            "on-success-container" to c.onSuccessContainer,
            "warning" to c.warning,
            "on-warning" to c.onWarning,
            "warning-container" to c.warningContainer,
            "on-warning-container" to c.onWarningContainer,
            "pastel-butter" to c.pastelButter,
            "on-pastel-butter" to c.onPastelButter,
            "pastel-sky" to c.pastelSky,
            "on-pastel-sky" to c.onPastelSky,
            "pastel-sage" to c.pastelSage,
            "on-pastel-sage" to c.onPastelSage,
            "pastel-peach" to c.pastelPeach,
            "on-pastel-peach" to c.onPastelPeach,
            "pastel-lavender" to c.pastelLavender,
            "on-pastel-lavender" to c.onPastelLavender,
            "member-ochre" to c.memberOchre,
            "member-river" to c.memberRiver,
            "member-sage" to c.memberSage,
            "member-plum" to c.memberPlum,
            "member-apricot" to c.memberApricot,
        )

    @Test
    fun `cores do Material 3 batem com as tabelas`() {
        materialRoles(lightScheme).forEach { (role, color) -> assertDocumented(role, color) }
    }

    @Test
    fun `estados, pasteis e cores das pessoas batem com as tabelas`() {
        larRoles(larColors).forEach { (role, color) -> assertDocumented(role, color) }
    }

    @Test
    fun `cores escuras batem com a coluna Escuro`() {
        val documented = TokensFile.darkColors()
        materialRoles(darkScheme).forEach { (role, color) -> assertEquals(documented[role], hex(color), role) }
        // Pastéis e pessoas não têm coluna Escuro: são os mesmos do claro.
        val light = larRoles(larColors)
        larRoles(larDarkColors).forEach { (role, color) ->
            assertEquals(documented[role] ?: hex(light.getValue(role)), hex(color), role)
        }
    }

    @Test
    fun `cada pessoa usa o pastel, a inicial e o anel da tabela`() {
        val c = larColors
        val expected =
            mapOf(
                "person.1" to Triple(c.pastelButter, c.onPastelButter, c.memberOchre),
                "person.2" to Triple(c.pastelSky, c.onPastelSky, c.memberRiver),
                "person.3" to Triple(c.pastelSage, c.onPastelSage, c.memberSage),
                "person.4" to Triple(c.pastelLavender, c.onPastelLavender, c.memberPlum),
                "person.5" to Triple(c.pastelPeach, c.onPastelPeach, c.memberApricot),
            )
        val rows = TokensFile.rows("Cores").filter { it.firstOrNull()?.startsWith("`person.") == true }
        assertEquals(5, rows.size, "a tabela de pessoas mudou")
        for (row in rows) {
            val token = row[0].trim('`')
            val (background, initial, ring) = expected.getValue(token)
            val person = c.person(token)
            assertEquals(background, person.background, token)
            assertEquals(initial, person.initial, token)
            assertEquals(ring, person.ring, token)
            assertTrue(row[2].contains(Regex("pastel-\\w+").find(row[2])!!.value))
        }
        assertEquals(c.person("person.1").ring, c.person("desconhecido").ring)
        assertEquals(c.person("person.1").ring, c.person(null).ring)
    }

    @Test
    fun `letras batem com a tabela`() {
        val t = larTypography
        val byRole =
            mapOf(
                "display-lg" to t.displayLarge,
                "headline-lg" to t.headlineLarge,
                "headline-md" to t.headlineMedium,
                "headline-sm" to t.headlineSmall,
                "title-md" to t.titleMedium,
                "body-lg" to t.bodyLarge,
                "body-md" to t.bodyMedium,
                "body-sm" to t.bodySmall,
                "label-lg" to t.labelLarge,
                "label-md" to t.labelMedium,
                "label-sm" to t.labelSmall,
                "mono-sm" to monoSm,
            )
        // No celular dois tamanhos são menores (tokens.md, Letras).
        val mobile = mapOf("display-lg" to (32 to 38), "headline-lg" to (26 to 32))
        val rows = TokensFile.rows("Letras").filter { it.firstOrNull()?.startsWith("`") == true }
        assertEquals(byRole.keys, rows.map { it[0].trim('`') }.toSet())
        for (row in rows) {
            val role = row[0].trim('`')
            val style = byRole.getValue(role)
            val (size, line) = row[2].split("/").map { it.trim().toInt() }
            val expectedSize = mobile[role]?.first ?: size
            val expectedLine = mobile[role]?.second ?: line
            assertEquals(expectedSize.toFloat(), style.fontSize.value, role)
            assertEquals(expectedLine.toFloat(), style.lineHeight.value, role)
            assertEquals(row[3].toInt(), style.fontWeight!!.weight, role)
            assertEquals(row[4].replace(',', '.').toFloat(), style.letterSpacing.value, role)
            val family =
                when (row[1]) {
                    "Nunito" -> Nunito
                    "Figtree" -> Figtree
                    else -> SourceCodePro
                }
            assertEquals(family, style.fontFamily, role)
        }
    }

    @Test
    fun `cantos batem com a tabela`() {
        val byToken =
            mapOf(
                "sm" to larShapes.small,
                "md" to larShapes.medium,
                "lg" to larShapes.large,
                "xl" to larShapes.extraLarge,
            )
        val rows = TokensFile.rows("Cantos").filter { it.firstOrNull()?.startsWith("`") == true }
        for (row in rows) {
            val token = row[0].substringBefore(' ').trim('`')
            if (token == "full") continue
            assertEquals(RoundedCornerShape(row[1].toInt().dp), byToken.getValue(token), token)
        }
        assertEquals(larShapes.small, larShapes.extraSmall)
    }

    @Test
    fun `espacos batem com a tabela`() {
        val text = TokensFile.section("Espaços")

        fun value(name: String) =
            Regex("`$name` (\\d+)")
                .find(text)!!
                .groupValues[1]
                .toInt()
                .dp
        assertEquals(value("gutter-xs"), LarSpacing.xs)
        assertEquals(value("gutter-sm"), LarSpacing.sm)
        assertEquals(value("gutter-md"), LarSpacing.md)
        assertEquals(value("gutter-lg"), LarSpacing.lg)
        assertEquals(value("gutter-xl"), LarSpacing.xl)
        assertEquals(value("section"), LarSpacing.section)
        assertEquals(value("page-margin"), LarSpacing.pageMargin)
    }
}
