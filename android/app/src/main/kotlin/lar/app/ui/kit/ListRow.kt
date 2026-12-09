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

/**
 * Linha de lista, de 56 dp: o pego fica riscado e apagado. O toque vem no `modifier`. Com `control`, o
 * que vai à esquerda é uma caixa de 48 dp, e o alvo de toque dela já dá o recuo.
 */
@Composable
fun ListRow(
    title: String,
    modifier: Modifier = Modifier,
    support: String? = null,
    done: Boolean = false,
    control: Boolean = false,
    leading: (@Composable () -> Unit)? = null,
    extra: @Composable ColumnScope.() -> Unit = {},
    trailing: @Composable RowScope.() -> Unit = {},
) {
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    val edge = LocalCardInset.current
    val start = if (control) LarTheme.spacing.xs else edge
    // Com o `spacedBy`, dá md entre o ícone e o texto.
    val gap = if (leading != null && !control) LarTheme.spacing.md - LarTheme.spacing.xs else 0.dp
    Row(
        modifier.fillMaxWidth().heightIn(min = 56.dp).padding(start = start, end = edge),
        horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.xs),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        leading?.invoke()
        Column(Modifier.weight(1f).padding(start = gap).padding(vertical = LarTheme.spacing.sm)) {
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
