package lar.app.ui.kit

import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.size
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import lar.app.ui.theme.LarIcon

/** `Primary` é o botão redondo cheio (o "Adicionar"). */
enum class LarIconTone { Default, Highlight, Danger, Primary }

/** Botão só com ícone: o nome é obrigatório, para o leitor de tela. */
@Composable
fun LarIconButton(
    @DrawableRes symbol: Int,
    contentDescription: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    tone: LarIconTone = LarIconTone.Default,
) {
    val scheme = MaterialTheme.colorScheme
    if (tone == LarIconTone.Primary) {
        FilledIconButton(
            onClick = onClick,
            modifier = modifier.size(48.dp),
            colors =
                IconButtonDefaults.filledIconButtonColors(
                    containerColor = scheme.primary,
                    contentColor = scheme.onPrimary,
                ),
        ) {
            LarIcon(symbol, contentDescription)
        }
        return
    }
    val tint =
        when (tone) {
            LarIconTone.Highlight -> scheme.secondary
            LarIconTone.Danger -> scheme.error
            LarIconTone.Default, LarIconTone.Primary -> scheme.onSurface
        }
    IconButton(onClick = onClick, modifier = modifier.size(48.dp)) {
        LarIcon(symbol, contentDescription, tint = tint)
    }
}
