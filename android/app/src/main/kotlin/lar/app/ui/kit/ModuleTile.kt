package lar.app.ui.kit

import androidx.annotation.DrawableRes
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import lar.app.ui.theme.LarModule
import lar.app.ui.theme.LarTheme

/**
 * Cartão pequeno da grade "Módulos" do Hoje (ADR 0045): o `IconTile` do módulo, o nome e uma contagem curta.
 * O leitor de tela ouve os dois juntos ("Saúde, 1 consulta"). Sem `module`, o ícone vai no tom `Primary`.
 */
@Composable
fun ModuleTile(
    @DrawableRes icon: Int,
    label: String,
    count: String?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    module: LarModule? = null,
) {
    Surface(
        modifier = modifier,
        shape = MaterialTheme.shapes.extraLarge,
        color = MaterialTheme.colorScheme.surfaceBright,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f)),
        shadowElevation = 1.dp,
    ) {
        Column(
            Modifier
                .fillMaxSize()
                .clickable(role = Role.Button, onClick = onClick)
                .semantics(mergeDescendants = true) {}
                .padding(LarTheme.spacing.md),
            verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.xs),
        ) {
            IconTile(
                icon,
                tone = if (module == null) IconTileTone.Primary else IconTileTone.Module,
                module = module,
                // Encostado no canto do cartão (xl − md): canto `sm` (docs/design/tokens.md).
                inRow = true,
            )
            Text(
                label,
                Modifier.padding(top = LarTheme.spacing.xs),
                style = MaterialTheme.typography.labelLarge,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (count != null) {
                Text(
                    count,
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}
