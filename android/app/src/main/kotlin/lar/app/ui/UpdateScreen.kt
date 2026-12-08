package lar.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import lar.app.R
import lar.app.ui.kit.EmptyState
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.theme.LarTheme
import lar.app.update.UpdateStatus

/** A casa recusou esta versão (426): só dá para atualizar. O que está pendente fica guardado. */
@Composable
internal fun UpdateRequired(
    status: UpdateStatus,
    update: () -> Unit,
    retry: () -> Unit,
) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(LarTheme.spacing.md),
        verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.md, Alignment.CenterVertically),
    ) {
        EmptyState(
            R.drawable.ms_download,
            "Atualize o app",
            "A casa não aceita mais esta versão. O que você mudou aqui fica guardado e vai depois.",
        )
        LarButton(
            "Atualizar",
            update,
            Modifier.fillMaxWidth(),
            enabled = status != UpdateStatus.Downloading,
            icon = R.drawable.ms_download,
        )
        LarButton("Tentar de novo", retry, Modifier.fillMaxWidth(), variant = LarButtonVariant.Ghost)
        updateText(status)?.let {
            Text(
                it,
                Modifier.fillMaxWidth(),
                style = MaterialTheme.typography.bodySmall,
                textAlign = TextAlign.Center,
            )
        }
    }
}

internal fun updateText(status: UpdateStatus): String? =
    when (status) {
        UpdateStatus.Idle -> null
        UpdateStatus.Downloading -> "Baixando a versão nova…"
        is UpdateStatus.Ready -> "Toque em Atualizar para instalar."
        is UpdateStatus.Failed -> status.message
    }
