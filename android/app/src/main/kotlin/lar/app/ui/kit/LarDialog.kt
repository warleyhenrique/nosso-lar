package lar.app.ui.kit

import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable

/** Diálogo sobre o `scrim`, com cartão `xl`. */
@Composable
fun LarDialog(
    title: String,
    onDismiss: () -> Unit,
    confirm: @Composable () -> Unit,
    dismiss: @Composable () -> Unit = {},
    content: @Composable () -> Unit = {},
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        confirmButton = confirm,
        dismissButton = dismiss,
        title = { Text(title, style = MaterialTheme.typography.headlineSmall) },
        text = content,
        shape = MaterialTheme.shapes.extraLarge,
        containerColor = MaterialTheme.colorScheme.surfaceBright,
    )
}

/** Só para o que não tem "Desfazer": a ação que apaga é vermelha, nunca a principal. */
@Composable
fun ConfirmDialog(
    title: String,
    text: String,
    action: String,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
) {
    LarDialog(
        title = title,
        onDismiss = onDismiss,
        confirm = { LarButton(action, onConfirm, variant = LarButtonVariant.Danger) },
        dismiss = { LarButton("Cancelar", onDismiss, variant = LarButtonVariant.Ghost) },
    ) { Text(text) }
}
