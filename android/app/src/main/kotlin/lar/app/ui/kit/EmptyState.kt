package lar.app.ui.kit

import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import lar.app.ui.theme.LarIcon
import lar.app.ui.theme.LarTheme

/** Diz o que falta e o próximo passo. */
@Composable
fun EmptyState(
    @DrawableRes symbol: Int,
    title: String,
    text: String,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier.fillMaxWidth().padding(LarTheme.spacing.lg),
        verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        val muted = MaterialTheme.colorScheme.onSurfaceVariant
        LarIcon(symbol, null, Modifier.size(48.dp), muted)
        Text(title, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
        Text(text, style = MaterialTheme.typography.bodyMedium, color = muted, textAlign = TextAlign.Center)
    }
}
