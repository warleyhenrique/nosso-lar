package lar.app.ui.kit

import androidx.annotation.DrawableRes
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import lar.app.ui.theme.LarIcon
import lar.app.ui.theme.LarTheme

data class AddOption(
    val key: String,
    @DrawableRes val symbol: Int,
    val label: String,
)

/** A folha que sobe com o que dá para adicionar. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AddSheet(
    options: List<AddOption>,
    choose: (String) -> Unit,
    close: () -> Unit,
) {
    ModalBottomSheet(onDismissRequest = close, containerColor = MaterialTheme.colorScheme.surfaceBright) {
        Column(Modifier.padding(bottom = LarTheme.spacing.lg)) {
            Text(
                "Adicionar",
                Modifier.padding(horizontal = LarTheme.spacing.md),
                style = MaterialTheme.typography.titleMedium,
            )
            // Os ícones alinham com o título, e o toque vai de ponta a ponta.
            CompositionLocalProvider(LocalCardInset provides LarTheme.spacing.md) {
                options.forEach { option ->
                    ListRow(
                        title = option.label,
                        modifier = Modifier.clickable(role = Role.Button) { choose(option.key) },
                        leading = { LarIcon(option.symbol, null) },
                    )
                }
            }
        }
    }
}
