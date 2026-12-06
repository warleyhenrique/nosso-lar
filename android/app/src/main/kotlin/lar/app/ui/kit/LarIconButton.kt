package lar.app.ui.kit

import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.size
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import lar.app.ui.theme.LarIcon

enum class LarIconTone { Default, Highlight, Danger }

/** Botão só com ícone: o nome é obrigatório, para o leitor de tela. */
@Composable
fun LarIconButton(
    @DrawableRes symbol: Int,
    contentDescription: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    tone: LarIconTone = LarIconTone.Default,
) {
    val tint =
        when (tone) {
            LarIconTone.Default -> MaterialTheme.colorScheme.onSurface
            LarIconTone.Highlight -> MaterialTheme.colorScheme.secondary
            LarIconTone.Danger -> MaterialTheme.colorScheme.error
        }
    IconButton(onClick = onClick, modifier = modifier.size(48.dp)) {
        LarIcon(symbol, contentDescription, tint = tint)
    }
}
