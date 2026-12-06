package lar.app.ui.kit

import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import lar.app.ui.theme.LarTheme

/** Selo curto de papel ("Admin", "Membro"). */
@Composable
fun Badge(text: String) {
    Surface(shape = CircleShape, color = MaterialTheme.colorScheme.surfaceContainer) {
        Text(
            text,
            Modifier.padding(horizontal = LarTheme.spacing.sm, vertical = LarTheme.spacing.xs),
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}
