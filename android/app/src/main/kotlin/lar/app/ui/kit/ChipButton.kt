package lar.app.ui.kit

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import lar.app.R
import lar.app.ui.theme.LarIcon
import lar.app.ui.theme.LarTheme

/** Chip de ação ("Sempre compramos"): um toque adiciona. */
@Composable
fun ChipButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        onClick = onClick,
        modifier = modifier,
        shape = CircleShape,
        color = LarTheme.colors.pastelButter,
        contentColor = LarTheme.colors.onPastelButter,
    ) {
        Row(
            Modifier.heightIn(min = 36.dp).padding(horizontal = LarTheme.spacing.md),
            horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.xs),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            // Decorativo: o nome do item é o texto.
            LarIcon(R.drawable.ms_add, null, Modifier.size(16.dp))
            Text(text, style = MaterialTheme.typography.labelMedium)
        }
    }
}
