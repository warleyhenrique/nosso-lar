package lar.app.ui.kit

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import lar.app.ui.theme.LarTheme

/** Um bloco apagado no lugar do que ainda está chegando. */
@Composable
private fun SkeletonBlock(
    modifier: Modifier,
    alpha: Float,
) {
    Box(
        modifier
            .alpha(alpha)
            .background(MaterialTheme.colorScheme.surfaceVariant, MaterialTheme.shapes.medium),
    )
}

/**
 * A forma da tela principal enquanto o banco abre: título, cartões e a barra de baixo.
 * Só ocupa o lugar; some quando o Hoje chega.
 */
@Composable
fun HomeSkeleton() {
    val pulse = rememberInfiniteTransition(label = "skeleton")
    val alpha by pulse.animateFloat(
        initialValue = 0.5f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(durationMillis = 900), RepeatMode.Reverse),
        label = "skeleton-alpha",
    )
    Surface(Modifier.fillMaxSize().semantics { contentDescription = "Carregando" }) {
        Column(
            Modifier.fillMaxSize().safeDrawingPadding().padding(horizontal = LarTheme.spacing.md),
            verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.md),
        ) {
            SkeletonBlock(Modifier.padding(top = LarTheme.spacing.md).fillMaxWidth(0.5f).height(32.dp), alpha)
            repeat(3) { SkeletonBlock(Modifier.fillMaxWidth().height(96.dp), alpha) }
            Box(Modifier.weight(1f))
            Row(
                Modifier.fillMaxWidth().padding(bottom = LarTheme.spacing.sm),
                horizontalArrangement = Arrangement.SpaceEvenly,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                repeat(5) { SkeletonBlock(Modifier.size(width = 48.dp, height = 40.dp), alpha) }
            }
        }
    }
}
