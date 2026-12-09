package lar.app.ui.kit

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import lar.app.ui.theme.LarTheme

/** Termo apagado e detalhe embaixo, com a ação (se houver) depois. A ação é um Ghost. */
@Composable
fun DescriptionItem(
    term: String,
    detail: String,
    action: @Composable () -> Unit = {},
) {
    Column(Modifier.fillMaxWidth().padding(horizontal = LarTheme.spacing.md, vertical = LarTheme.spacing.sm)) {
        Text(term, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(detail, style = MaterialTheme.typography.bodyMedium)
        Box(Modifier.ghostEdge()) { action() }
    }
}
