package lar.app.ui.kit

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import lar.app.ui.theme.LarTheme

/** O recuo das linhas a partir da borda de quem as envolve: md dentro de um cartão, nada fora. */
internal val LocalCardInset = staticCompositionLocalOf { 0.dp }

/** Cartão sem espaço por dentro, para divisória e toque irem até a borda; as linhas recuam md sozinhas. */
@Composable
fun LarCard(
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit,
) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.extraLarge,
        color = MaterialTheme.colorScheme.surfaceBright,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f)),
        shadowElevation = 1.dp,
    ) {
        CompositionLocalProvider(LocalCardInset provides LarTheme.spacing.md) {
            Column(content = content)
        }
    }
}
