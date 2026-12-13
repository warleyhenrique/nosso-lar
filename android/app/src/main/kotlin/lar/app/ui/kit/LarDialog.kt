package lar.app.ui.kit

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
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
    dismissLabel: String = "Cancelar",
) {
    LarDialog(
        title = title,
        onDismiss = onDismiss,
        confirm = { LarButton(action, onConfirm, variant = LarButtonVariant.Danger) },
        dismiss = { LarButton(dismissLabel, onDismiss, variant = LarButtonVariant.Ghost) },
    ) { Text(text) }
}

class Discard(
    /** Vai no lugar do fechar: no "Cancelar", no voltar e no toque fora. */
    val leave: () -> Unit,
    /** A pergunta está na tela: a janela do formulário sai de cena enquanto isso. */
    val asking: Boolean,
    /** Algo mudou desde que o formulário abriu: fechar pergunta antes. */
    val changed: Boolean = false,
)

/**
 * Pergunta antes de jogar fora o que foi mudado num formulário. `values` são os campos como estão; os de
 * quando ele abriu ficam guardados. `back` é para a tela cheia: na janela, o voltar já chega pelo `onDismiss`.
 */
@Composable
fun rememberDiscard(
    values: List<Any?>,
    back: Boolean = false,
    close: () -> Unit,
): Discard {
    val now = values.toString()
    val opened = rememberSaveable { now }
    var asking by rememberSaveable { mutableStateOf(false) }
    val leave: () -> Unit = {
        if (now == opened) {
            close()
        } else {
            asking = true
        }
    }
    if (back) BackHandler(onBack = leave)
    if (asking) {
        ConfirmDialog(
            title = "Descartar as mudanças?",
            text = "O que você mudou aqui não será salvo.",
            action = "Descartar",
            onConfirm = {
                asking = false
                close()
            },
            onDismiss = { asking = false },
            dismissLabel = "Continuar editando",
        )
    }
    return Discard(leave, asking, now != opened)
}
