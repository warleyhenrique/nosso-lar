package lar.app.ui.kit

import androidx.annotation.DrawableRes
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.error
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import lar.app.ui.theme.LarIcon

/**
 * Campo com o rótulo sempre visível, canto `lg` e borda `outline`.
 * `revealable` (só com `secret`) põe "Mostrar" e "Esconder" dentro do campo.
 */
@Composable
fun LarTextField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
    singleLine: Boolean = true,
    minLines: Int = 1,
    secret: Boolean = false,
    revealable: Boolean = false,
    @DrawableRes leadingIcon: Int? = null,
    isError: Boolean = false,
) {
    val scheme = MaterialTheme.colorScheme
    // Mostrar a senha não fica guardado: a tela volta escondida.
    var shown by remember { mutableStateOf(false) }
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        modifier = if (isError) modifier.semantics { error("Confira este campo") } else modifier,
        label = { Text(label) },
        leadingIcon = leadingIcon?.let { symbol -> { LarIcon(symbol, null) } },
        trailingIcon =
            if (secret && revealable) {
                { TextButton(onClick = { shown = !shown }) { Text(if (shown) "Esconder" else "Mostrar") } }
            } else {
                null
            },
        isError = isError,
        visualTransformation = if (secret && !shown) PasswordVisualTransformation() else VisualTransformation.None,
        singleLine = singleLine,
        minLines = minLines,
        keyboardOptions = keyboardOptions,
        keyboardActions = keyboardActions,
        shape = MaterialTheme.shapes.large,
        colors =
            OutlinedTextFieldDefaults.colors(
                focusedContainerColor = scheme.surfaceBright,
                unfocusedContainerColor = scheme.surfaceBright,
                focusedBorderColor = scheme.primary,
                unfocusedBorderColor = scheme.outline,
                errorContainerColor = scheme.surfaceBright,
            ),
    )
}
