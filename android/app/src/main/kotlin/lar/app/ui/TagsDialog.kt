package lar.app.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonElement
import lar.app.HomeState
import lar.app.agenda.FIXED_TAGS
import lar.app.agenda.TAG_COLORS
import lar.app.agenda.tagFields
import lar.app.agenda.tagProblem
import lar.app.lists.isChild
import lar.app.sync.LocalRow
import lar.app.sync.TAG
import lar.app.ui.kit.Badge
import lar.app.ui.kit.ColorPicker
import lar.app.ui.kit.ConfirmDialog
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.kit.LarDialog
import lar.app.ui.kit.LarFilterChip
import lar.app.ui.kit.LarTextField
import lar.app.ui.kit.Notice
import lar.app.ui.kit.rememberDiscard
import lar.app.ui.theme.LarTheme
import lar.app.ui.theme.PersonColors

// "Etiquetas": criar, renomear, mudar a cor e apagar (docs/modulos/agenda.md). Serve à Agenda e às
// Tarefas. Não tem tela no Stitch: só componentes que já existem.

/** Os chips de etiqueta de um formulário, com o atalho para criar e mudar. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun TagSelector(
    state: HomeState,
    chosen: List<String>,
    save: (String?, Map<String, JsonElement>, String) -> Unit,
    delete: (String, String) -> Unit,
    /** Na folha, as etiquetas vêm logo embaixo do título, sem o nome. */
    showLabel: Boolean = true,
    choose: (List<String>) -> Unit,
) {
    var editing by rememberSaveable { mutableStateOf(false) }
    if (showLabel) Text("Etiquetas", style = MaterialTheme.typography.labelLarge)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
        state.tags.forEach { tag ->
            val on = tag.id in chosen
            LarFilterChip(
                tag.text("name").orEmpty(),
                on,
                { choose(if (on) chosen - tag.id else chosen + tag.id) },
                role = Role.Checkbox,
            )
        }
        if (!isChild(state.role)) {
            LarButton("Criar ou mudar", { editing = true }, variant = LarButtonVariant.Ghost)
        }
    }
    if (editing) TagsDialog(state.tags, save, delete) { editing = false }
}

@Composable
internal fun TagsDialog(
    tags: List<LocalRow>,
    save: (String?, Map<String, JsonElement>, String) -> Unit,
    delete: (String, String) -> Unit,
    close: () -> Unit,
) {
    // Nulo: a lista. Vazio: etiqueta nova.
    var editing by rememberSaveable { mutableStateOf<String?>(null) }
    val id = editing
    if (id != null) {
        val tag = tags.find { it.id == id }
        // Apagada por outro enquanto era editada: volta à lista, em vez de virar "Nova etiqueta".
        if (id.isNotEmpty() && tag == null) {
            LaunchedEffect(id) { editing = null }
        } else {
            TagForm(tags, tag, save, delete) { editing = null }
        }
        return
    }
    LarDialog(
        title = "Etiquetas",
        onDismiss = close,
        confirm = { LarButton("Nova etiqueta", { editing = "" }) },
        dismiss = { LarButton("Fechar", close, variant = LarButtonVariant.Ghost) },
    ) {
        Column(Modifier.verticalScroll(rememberScrollState())) {
            tags.forEach { tag ->
                Column(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = 48.dp)
                        .clickable(role = Role.Button) { editing = tag.id },
                    verticalArrangement = Arrangement.Center,
                ) {
                    Badge(tag.text("name").orEmpty(), LarTheme.colors.pastel(tag.text("color")))
                }
            }
        }
    }
}

@Composable
private fun TagForm(
    tags: List<LocalRow>,
    tag: LocalRow?,
    save: (String?, Map<String, JsonElement>, String) -> Unit,
    delete: (String, String) -> Unit,
    close: () -> Unit,
) {
    val fixed = tag != null && tag.id in FIXED_TAGS
    var name by rememberSaveable { mutableStateOf(tag?.text("name").orEmpty()) }
    var color by rememberSaveable { mutableStateOf(tag?.text("color") ?: "pastel-sky") }
    var tried by rememberSaveable { mutableStateOf(false) }
    var removing by rememberSaveable { mutableStateOf(false) }
    val discard = rememberDiscard(listOf(name, color), close = close)
    if (discard.asking) return
    if (removing && tag != null) {
        ConfirmDialog(
            title = "Apagar “${tag.text("name").orEmpty()}”?",
            text = "Ela sai dos eventos e das tarefas, que continuam.",
            action = "Apagar",
            onConfirm = {
                delete(TAG, tag.id)
                close()
            },
            onDismiss = { removing = false },
        )
        return
    }
    val problem = tagProblem(tags, tag?.id, name)
    val palette = LarTheme.colors
    LarDialog(
        title = if (tag == null) "Nova etiqueta" else "Mudar etiqueta",
        onDismiss = discard.leave,
        confirm = {
            LarButton("Salvar", {
                if (problem == null) {
                    save(tag?.id, tagFields(name, color), TAG)
                    close()
                } else {
                    tried = true
                }
            })
        },
        dismiss = { LarButton("Cancelar", discard.leave, variant = LarButtonVariant.Ghost) },
        delete =
            if (tag != null && !fixed) {
                { LarButton("Apagar", { removing = true }, variant = LarButtonVariant.Danger) }
            } else {
                null
            },
    ) {
        Column(
            Modifier.verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
        ) {
            if (fixed) {
                Text("“$name” não muda de nome nem se apaga. A cor pode mudar.")
            } else {
                LarTextField(
                    value = name,
                    onValueChange = { name = it.take(30) },
                    label = "Nome",
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            ColorPicker(
                tokens = TAG_COLORS.map { it.first },
                chosen = color,
                name = { token -> TAG_COLORS.first { it.first == token }.second },
                onChoose = { color = it },
                colors = { token ->
                    val (background, content) = palette.pastel(token)
                    PersonColors(background, content, content)
                },
            )
            if (tried && problem != null) Notice(problem)
        }
    }
}
