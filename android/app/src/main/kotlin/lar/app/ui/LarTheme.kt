package lar.app.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

/** docs/design/tokens.md, modo claro. O modo escuro entra na F1.8. */
private val colors =
    lightColorScheme(
        primary = Color(0xFF6B4226),
        onPrimary = Color(0xFFFFFDF9),
        primaryContainer = Color(0xFFF0E2D3),
        onPrimaryContainer = Color(0xFF6B4226),
        background = Color(0xFFF6F1E9),
        onBackground = Color(0xFF2A241D),
        surface = Color(0xFFF6F1E9),
        onSurface = Color(0xFF2A241D),
        surfaceVariant = Color(0xFFEFE8DC),
        onSurfaceVariant = Color(0xFF6A5F52),
        outline = Color(0xFFE2D8C8),
        error = Color(0xFFA63A2C),
    )

@Composable
fun LarTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = colors, content = content)
}
