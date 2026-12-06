package lar.app.ui.kit

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import lar.app.R
import lar.app.ui.theme.LarIcon
import lar.app.ui.theme.LarTheme

enum class NoticeTone { Info, Attention, Error, Offline }

/** Faixa de aviso: sempre ícone e texto, nunca só a cor. Sem conexão é neutra. */
@Composable
fun Notice(
    text: String,
    modifier: Modifier = Modifier,
    tone: NoticeTone = NoticeTone.Info,
    action: @Composable () -> Unit = {},
) {
    val scheme = MaterialTheme.colorScheme
    val colors = LarTheme.colors
    val (container, content) =
        when (tone) {
            NoticeTone.Info, NoticeTone.Offline -> scheme.surfaceContainerLow to scheme.onSurface
            NoticeTone.Attention -> colors.warningContainer to colors.onWarningContainer
            NoticeTone.Error -> scheme.errorContainer to scheme.onErrorContainer
        }
    val symbol =
        when (tone) {
            NoticeTone.Info -> R.drawable.ms_info
            NoticeTone.Offline -> R.drawable.ms_cloud_off
            NoticeTone.Attention, NoticeTone.Error -> R.drawable.ms_warning
        }
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.large,
        color = container,
        contentColor = content,
    ) {
        Row(
            Modifier.padding(horizontal = LarTheme.spacing.md, vertical = LarTheme.spacing.sm),
            horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            LarIcon(symbol, null)
            Text(text, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
            action()
        }
    }
}
