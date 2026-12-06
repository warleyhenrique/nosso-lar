package lar.app.ui.kit

import androidx.annotation.DrawableRes
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import lar.app.ui.theme.LarIcon

/** Campo com o rótulo sempre visível, canto `lg` e borda `outline`. */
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
    @DrawableRes leadingIcon: Int? = null,
    isError: Boolean = false,
) {
    val scheme = MaterialTheme.colorScheme
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        modifier = modifier,
        label = { Text(label) },
        leadingIcon = leadingIcon?.let { symbol -> { LarIcon(symbol, null) } },
        isError = isError,
        visualTransformation = if (secret) PasswordVisualTransformation() else VisualTransformation.None,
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
