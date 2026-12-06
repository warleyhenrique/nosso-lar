package lar.app.ui.kit

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import lar.app.ui.theme.LarTheme

/** Linha de lista, de 56 dp: o pego fica riscado e apagado. O toque vem no `modifier`. */
@Composable
fun ListRow(
    title: String,
    modifier: Modifier = Modifier,
    support: String? = null,
    done: Boolean = false,
    leading: @Composable () -> Unit = {},
    extra: @Composable ColumnScope.() -> Unit = {},
    trailing: @Composable RowScope.() -> Unit = {},
) {
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    Row(
        modifier.fillMaxWidth().heightIn(min = 56.dp).padding(start = LarTheme.spacing.xs, end = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.xs),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        leading()
        Column(Modifier.weight(1f).padding(vertical = LarTheme.spacing.sm)) {
            Text(
                title,
                style = MaterialTheme.typography.bodyLarge,
                color = if (done) muted else MaterialTheme.colorScheme.onSurface,
                textDecoration = if (done) TextDecoration.LineThrough else null,
            )
            if (support != null) Text(support, style = MaterialTheme.typography.bodySmall, color = muted)
            extra()
        }
        trailing()
    }
}
