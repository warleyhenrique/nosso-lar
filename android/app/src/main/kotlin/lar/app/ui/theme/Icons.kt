package lar.app.ui.theme

import androidx.annotation.DrawableRes
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource

/**
 * Símbolo Material Symbols Outlined, 24 dp, na cor do texto ao redor (tokens.md, Ícones).
 * Os `res/drawable/ms_*` são gerados por `android/tools/fontes.py`.
 * Sem `contentDescription` o ícone é decorativo: o nome fica no texto ao lado.
 */
@Composable
fun LarIcon(
    @DrawableRes symbol: Int,
    contentDescription: String?,
    modifier: Modifier = Modifier,
    tint: Color = LocalContentColor.current,
) {
    Icon(painterResource(symbol), contentDescription, modifier, tint)
}
