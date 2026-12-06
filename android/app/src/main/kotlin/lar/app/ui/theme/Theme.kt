package lar.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.text.TextStyle

private val LocalLarColors = staticCompositionLocalOf { larColors }

/** O que o `MaterialTheme` não tem: `LarTheme.colors`, `LarTheme.spacing` e `LarTheme.mono`. */
object LarTheme {
    val colors: LarColors
        @Composable
        @ReadOnlyComposable
        get() = LocalLarColors.current

    val spacing: LarSpacing = LarSpacing

    val mono: TextStyle = monoSm
}

@Composable
fun LarTheme(content: @Composable () -> Unit) {
    CompositionLocalProvider(LocalLarColors provides larColors) {
        MaterialTheme(
            colorScheme = lightScheme,
            typography = larTypography,
            shapes = larShapes,
            content = content,
        )
    }
}
