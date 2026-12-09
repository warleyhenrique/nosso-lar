package lar.app.ui.kit

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import lar.app.ui.theme.LarTheme

/**
 * A moldura das telas de entrada: a marca e o conteúdo num cartão, no meio da tela.
 * `homeName` entra embaixo da marca quando a casa já respondeu.
 */
@Composable
fun EntryFrame(
    homeName: String = "",
    content: @Composable ColumnScope.() -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val type = MaterialTheme.typography
    Surface(Modifier.fillMaxSize(), color = scheme.background) {
        Column(
            Modifier
                .fillMaxSize()
                .safeDrawingPadding()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(LarTheme.spacing.md),
            verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.md, Alignment.CenterVertically),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            LarCard(Modifier.widthIn(max = 420.dp)) {
                // O cartão já tem o espaço dele: as linhas de dentro não recuam de novo.
                CompositionLocalProvider(LocalCardInset provides 0.dp) {
                    Column(
                        Modifier.padding(LarTheme.spacing.lg),
                        verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.md),
                    ) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            BrandMark()
                            Column {
                                Text("Nosso Lar", style = type.titleMedium)
                                Text(
                                    homeName.ifEmpty { "Servidor da casa" },
                                    style = type.bodySmall,
                                    color = scheme.onSurfaceVariant,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                        content()
                    }
                }
            }
            Text(
                "Acesso exclusivo da família, guardado no servidor de casa.",
                style = type.bodySmall,
                color = scheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
        }
    }
}
