package lar.app.ui.theme

import androidx.compose.material3.Typography
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import lar.app.R

/** As letras vêm empacotadas no app (res/font); nada é baixado (ADR 0039). */
internal val Nunito =
    FontFamily(
        Font(R.font.nunito_700, FontWeight.Bold),
        Font(R.font.nunito_800, FontWeight.ExtraBold),
    )

internal val Figtree =
    FontFamily(
        Font(R.font.figtree_400, FontWeight.Normal),
        Font(R.font.figtree_600, FontWeight.SemiBold),
        Font(R.font.figtree_700, FontWeight.Bold),
    )

internal val SourceCodePro = FontFamily(Font(R.font.source_code_pro_400, FontWeight.Normal))

private fun style(
    family: FontFamily,
    weight: FontWeight,
    size: Int,
    line: Int,
    spacing: Double,
) = TextStyle(
    fontFamily = family,
    fontWeight = weight,
    fontSize = size.sp,
    lineHeight = line.sp,
    letterSpacing = spacing.sp,
)

// docs/design/tokens.md, Letras. No celular: display-lg 32/38 e headline-lg 26/32.
private val displayLg = style(Nunito, FontWeight.ExtraBold, 32, 38, -0.5)
private val headlineLg = style(Nunito, FontWeight.ExtraBold, 26, 32, -0.25)
private val headlineMd = style(Nunito, FontWeight.ExtraBold, 22, 28, -0.2)
private val headlineSm = style(Nunito, FontWeight.ExtraBold, 18, 24, 0.0)
private val titleMd = style(Nunito, FontWeight.Bold, 16, 22, 0.0)
private val bodyLg = style(Figtree, FontWeight.Normal, 16, 24, 0.0)
private val bodyMd = style(Figtree, FontWeight.Normal, 14, 20, 0.0)
private val bodySm = style(Figtree, FontWeight.Normal, 13, 18, 0.0)
private val labelLg = style(Figtree, FontWeight.SemiBold, 14, 20, 0.1)
private val labelMd = style(Figtree, FontWeight.SemiBold, 12, 16, 0.2)
private val labelSm = style(Figtree, FontWeight.SemiBold, 11, 14, 0.3)

/** Endereço do servidor, chave de pareamento (`mono-sm`). */
internal val monoSm = style(SourceCodePro, FontWeight.Normal, 12, 16, 0.0)

internal val larTypography =
    Typography(
        displayLarge = displayLg,
        displayMedium = displayLg,
        displaySmall = displayLg,
        headlineLarge = headlineLg,
        headlineMedium = headlineMd,
        headlineSmall = headlineSm,
        titleLarge = headlineSm,
        titleMedium = titleMd,
        titleSmall = labelLg,
        bodyLarge = bodyLg,
        bodyMedium = bodyMd,
        bodySmall = bodySm,
        labelLarge = labelLg,
        labelMedium = labelMd,
        labelSmall = labelSm,
    )
