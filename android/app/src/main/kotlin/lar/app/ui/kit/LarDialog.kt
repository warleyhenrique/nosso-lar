package lar.app.ui.kit

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import lar.app.ui.theme.LarTheme

/**
 * Diálogo sobre o `scrim`, com cartão `xl`. O que apaga vem em `delete`: fica na linha dos botões, à
 * esquerda, longe da ação principal.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun LarDialog(
    title: String,
    onDismiss: () -> Unit,
    confirm: @Composable () -> Unit,
    dismiss: @Composable () -> Unit = {},
    delete: (@Composable () -> Unit)? = null,
    content: @Composable () -> Unit = {},
) {
    val buttons: @Composable () -> Unit =
        if (delete == null) {
            confirm
        } else {
            {
                // Com a letra grande, os botões descem de linha em vez de se espremer.
                FlowRow(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm, Alignment.End),
                ) {
                    delete()
                    Spacer(Modifier.weight(1f))
                    dismiss()
                    confirm()
                }
            }
        }
    AlertDialog(
        onDismissRequest = onDismiss,
        confirmButton = buttons,
        dismissButton = if (delete == null) dismiss else null,
        title = { Text(title, Modifier.heading(), style = MaterialTheme.typography.headlineSmall) },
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
