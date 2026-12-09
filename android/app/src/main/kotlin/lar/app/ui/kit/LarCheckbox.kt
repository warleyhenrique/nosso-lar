package lar.app.ui.kit

import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier

@Composable
fun LarCheckbox(
    checked: Boolean,
    /** `null` quando a linha inteira já é marcável: o TalkBack acha uma parada só. */
    onCheckedChange: ((Boolean) -> Unit)?,
    enabled: Boolean = true,
    modifier: Modifier = Modifier,
) {
    Checkbox(
        checked = checked,
        onCheckedChange = onCheckedChange,
        enabled = enabled,
        // Sem callback o M3 não reserva os 48 dp: a caixa guarda o tamanho para o texto não andar.
        modifier = if (onCheckedChange == null) modifier.minimumInteractiveComponentSize() else modifier,
        colors =
            CheckboxDefaults.colors(
                checkedColor = MaterialTheme.colorScheme.primary,
                uncheckedColor = MaterialTheme.colorScheme.outline,
                checkmarkColor = MaterialTheme.colorScheme.onPrimary,
            ),
    )
}
