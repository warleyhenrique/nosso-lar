package lar.app.ui.kit

import androidx.annotation.DrawableRes
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import lar.app.ui.theme.LarIcon
import lar.app.ui.theme.LarModule
import lar.app.ui.theme.LarTheme

/** `Module` usa o par pastel do módulo (ADR 0045); sem módulo, cai no `Primary`. */
enum class IconTileTone { Primary, Neutral, Module }

/**
 * Placa de ícone (docs/design/componentes.md): 40 dp com canto `lg` ou 48 dp com canto `xl`; dentro de uma
 * linha, canto `sm`, concêntrico com o dela. É enfeite: o nome está sempre ao lado.
 */
@Composable
fun IconTile(
    @DrawableRes icon: Int,
    modifier: Modifier = Modifier,
    size: Dp = 40.dp,
    tone: IconTileTone = IconTileTone.Primary,
    module: LarModule? = null,
    inRow: Boolean = false,
) {
    val scheme = MaterialTheme.colorScheme
    val (background, tint) =
        when {
            tone == IconTileTone.Module && module != null -> LarTheme.colors.module(module)
            tone == IconTileTone.Neutral -> scheme.surfaceContainer to scheme.onSurfaceVariant
            else -> scheme.primary.copy(alpha = 0.1f) to scheme.primary
        }
    val shape =
        when {
            inRow -> MaterialTheme.shapes.small
            size >= 48.dp -> MaterialTheme.shapes.extraLarge
            else -> MaterialTheme.shapes.large
        }
    Box(
        modifier
            .clearAndSetSemantics {}
            .size(size)
            .background(background, shape),
        contentAlignment = Alignment.Center,
    ) {
        LarIcon(icon, null, Modifier.size(if (size >= 48.dp) 24.dp else 22.dp), tint)
    }
}
