package lar.app.ui.kit

import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import lar.app.ui.theme.LarTheme

/** Selo curto de papel ("Admin", "Membro") ou de etiqueta, com o par de cores dela. */
@Composable
fun Badge(
    text: String,
    colors: Pair<Color, Color>? = null,
) {
    val scheme = MaterialTheme.colorScheme
    val (background, content) = colors ?: (scheme.surfaceContainer to scheme.onSurfaceVariant)
    Surface(shape = CircleShape, color = background) {
        Text(
            text,
            Modifier.padding(horizontal = LarTheme.spacing.sm, vertical = LarTheme.spacing.xs),
            style = MaterialTheme.typography.labelSmall,
            color = content,
        )
    }
}
