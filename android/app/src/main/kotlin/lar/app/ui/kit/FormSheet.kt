package lar.app.ui.kit

import androidx.activity.compose.BackHandler
import androidx.annotation.DrawableRes
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.ModalBottomSheetProperties
import androidx.compose.material3.SheetValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import lar.app.R
import lar.app.ui.theme.LarModule
import lar.app.ui.theme.LarTheme

/**
 * Formulário de criar que abre numa folha que sobe (ADR 0045, docs/design/componentes.md): a alça, o
 * `header` em destaque com o fechar à direita, os campos e, preso embaixo, o botão principal na largura toda.
 * `title` é o que o leitor de tela anuncia. Puxar para baixo, tocar fora, o voltar e o fechar passam pelo
 * `discard`: com mudança, perguntam antes; sem mudança, fecham direto. O voltar não fecha a folha sozinho
 * (`shouldDismissOnBackPress = false`): quem trata é o `BackHandler` de dentro, que chama o `discard`.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FormSheet(
    title: String,
    discard: Discard,
    close: () -> Unit,
    save: String,
    onSave: () -> Unit,
    header: @Composable RowScope.() -> Unit,
    footer: @Composable ColumnScope.() -> Unit = {},
    content: @Composable ColumnScope.() -> Unit,
) {
    val current by rememberUpdatedState(discard)
    val confirm: (SheetValue) -> Boolean =
        remember {
            { value ->
                if (value == SheetValue.Hidden && current.changed) {
                    current.leave()
                    false
                } else {
                    true
                }
            }
        }
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true, confirmValueChange = confirm)
    ModalBottomSheet(
        onDismissRequest = close,
        modifier = Modifier.testTag(FORM_SHEET).semantics { paneTitle = title },
        sheetState = sheet,
        containerColor = MaterialTheme.colorScheme.surfaceBright,
        properties = ModalBottomSheetProperties(shouldDismissOnBackPress = false),
    ) {
        BackHandler { current.leave() }
        Column(Modifier.fillMaxWidth()) {
            Row(
                Modifier.fillMaxWidth().padding(start = LarTheme.spacing.md, end = LarTheme.spacing.xs),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
            ) {
                header()
                LarIconButton(R.drawable.ms_close, "Fechar", discard.leave)
            }
            Column(
                Modifier
                    .weight(1f, fill = false)
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = LarTheme.spacing.md)
                    .padding(top = LarTheme.spacing.md),
                verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.md),
                content = content,
            )
            Column(
                Modifier.fillMaxWidth().padding(LarTheme.spacing.md),
                verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
            ) {
                footer()
                LarButton(save, onSave, Modifier.fillMaxWidth(), size = LarButtonSize.Lg)
            }
        }
    }
}

/** A marca da folha nos testes. */
const val FORM_SHEET = "FormSheet"

/**
 * Uma linha de 48 dp de um cartão da folha: o ícone no quadrado pastel do módulo, o nome e o valor à direita.
 * Com `onClick`, a linha toda é o toque.
 */
@Composable
fun FormSheetRow(
    @DrawableRes icon: Int,
    label: String,
    modifier: Modifier = Modifier,
    module: LarModule? = null,
    onClick: (() -> Unit)? = null,
    value: @Composable RowScope.() -> Unit = {},
) {
    val touch = if (onClick == null) Modifier else Modifier.clickable(role = Role.Button, onClick = onClick)
    Row(
        modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .then(touch)
            .padding(horizontal = LarTheme.spacing.md, vertical = LarTheme.spacing.xs),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.md),
    ) {
        IconTile(
            icon,
            tone = if (module == null) IconTileTone.Neutral else IconTileTone.Module,
            module = module,
            inRow = true,
        )
        Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
        value()
    }
}
