package lar.app.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import lar.app.HomeState
import lar.app.R
import lar.app.agenda.fullDate
import lar.app.documents.DEFAULT_NOTICE_DAYS
import lar.app.documents.DocumentDraft
import lar.app.documents.PickedFile
import lar.app.documents.builtinType
import lar.app.documents.documentDraftOf
import lar.app.documents.documentFields
import lar.app.documents.documentProblem
import lar.app.documents.noticeDays
import lar.app.documents.typeFields
import lar.app.documents.typeProblem
import lar.app.files.fileLabel
import lar.app.people.livesHere
import lar.app.people.shownName
import lar.app.sync.DOCUMENT
import lar.app.sync.DOCUMENT_TYPE
import lar.app.sync.LocalRow
import lar.app.sync.uuidV7
import lar.app.ui.kit.ConfirmDialog
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.kit.LarDialog
import lar.app.ui.kit.LarFilterChip
import lar.app.ui.kit.LarTextField
import lar.app.ui.kit.ListRow
import lar.app.ui.kit.Notice
import lar.app.ui.kit.heading
import lar.app.ui.kit.rememberDiscard
import lar.app.ui.theme.LarTheme
import java.time.LocalDate

/** "Novo documento" e "Editar documento". `row` nulo é o novo; `person` vem do filtro. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun DocumentForm(
    state: HomeState,
    row: LocalRow?,
    person: String?,
    today: LocalDate,
    actions: DocumentActions,
    close: () -> Unit,
) {
    // Como estava ao abrir: salvar não desfaz o que outro mudou e ninguém aqui tocou.
    val before = remember(row?.id) { row?.let(::documentDraftOf) }
    val start = before ?: DocumentDraft(personIds = listOfNotNull(person))
    var owners by rememberSaveable { mutableStateOf(start.personIds) }
    var type by rememberSaveable { mutableStateOf(start.typeId) }
    var title by rememberSaveable { mutableStateOf(start.title) }
    var number by rememberSaveable { mutableStateOf(start.number) }
    var issued by rememberSaveable { mutableStateOf(start.issuedOn?.toString()) }
    var expires by rememberSaveable { mutableStateOf(start.expiresOn?.toString()) }
    var notice by rememberSaveable { mutableStateOf(start.notice) }
    var notes by rememberSaveable { mutableStateOf(start.notes) }
    var tried by rememberSaveable { mutableStateOf(false) }
    var types by rememberSaveable { mutableStateOf(false) }
    // Os arquivos de um documento novo; os de um que já existe se mexem no detalhe dele.
    var files by rememberSaveable { mutableStateOf(listOf<String>()) }
    var preparing by remember { mutableStateOf(false) }
    val draft =
        DocumentDraft(
            owners,
            type,
            title,
            number,
            issued?.let(LocalDate::parse),
            expires?.let(LocalDate::parse),
            notice,
            notes,
        )
    val problem = documentProblem(draft)
    val discard =
        rememberDiscard(
            listOf(owners, type, title, number, issued, expires, notice, notes, files),
            back = true,
            close = close,
        )

    DocumentColumn {
        Text(
            if (row == null) "Novo documento" else "Editar documento",
            modifier = Modifier.heading(),
            style = MaterialTheme.typography.headlineLarge,
        )
        Text("De quem", style = MaterialTheme.typography.labelLarge)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            val everyone = state.people.map { it.id }
            state.people.sortedBy { !livesHere(it) }.forEach {
                val on = it.id in owners
                LarFilterChip(shownName(it), on, { owners = if (on) owners - it.id else owners + it.id })
            }
            // Uma cópia das pessoas de agora: quem for cadastrado depois não entra.
            val all = everyone.isNotEmpty() && owners.containsAll(everyone)
            LarFilterChip("Toda a família", all, { owners = if (all) emptyList() else everyone })
        }
        Text("Tipo", style = MaterialTheme.typography.labelLarge)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            state.documentTypes.forEach {
                LarFilterChip(it.text("name").orEmpty(), type == it.id, { type = it.id })
            }
            LarButton("Criar ou mudar", { types = true }, variant = LarButtonVariant.Ghost)
        }
        if (row == null) {
            Text("Arquivo", style = MaterialTheme.typography.labelLarge)
            files.forEach { encoded ->
                val file = PickedFile.decode(encoded)
                ListRow(
                    file.name,
                    support = fileLabel(file.mime, file.size),
                    trailing = {
                        LarButton("Tirar", { files = files - encoded }, variant = LarButtonVariant.Ghost)
                    },
                )
            }
            FilePicker(actions, { preparing = it }) { files = files + it.encode() }
        }
        LarTextField(
            value = title,
            onValueChange = { title = it.take(80) },
            label = "Título (se quiser)",
            modifier = Modifier.fillMaxWidth(),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        )
        LarTextField(
            value = number,
            onValueChange = { number = it.take(60) },
            label = "Número",
            modifier = Modifier.fillMaxWidth(),
        )
        DateField("Emissão", issued, today) { issued = it }
        DateField("Validade", expires, today) { expires = it }
        val usual = state.documentTypes.find { it.id == type }?.noticeDays() ?: DEFAULT_NOTICE_DAYS
        LarTextField(
            value = notice,
            onValueChange = { notice = it.filter(Char::isDigit).take(3) },
            label = "Avisar quantos dias antes (vazio: $usual)",
            modifier = Modifier.fillMaxWidth(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
        )
        LarTextField(
            value = notes,
            onValueChange = { notes = it.take(2000) },
            label = "Notas",
            modifier = Modifier.fillMaxWidth(),
            singleLine = false,
            minLines = 3,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        )
        if (tried && problem != null) Notice(problem)
        Row(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            LarButton("Salvar", enabled = !preparing, onClick = {
                if (problem == null) {
                    val fields = documentFields(before, draft)
                    if (row == null) {
                        actions.create(uuidV7().toString(), fields, files.map { PickedFile.decode(it) })
                    } else if (fields.isNotEmpty()) {
                        actions.save(row.id, fields, DOCUMENT)
                    }
                    close()
                } else {
                    tried = true
                }
            })
            LarButton("Cancelar", discard.leave, variant = LarButtonVariant.Ghost)
        }
    }
    if (types) DocumentTypesDialog(state, actions) { types = false }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun DateField(
    label: String,
    value: String?,
    today: LocalDate,
    change: (String?) -> Unit,
) {
    var picking by rememberSaveable { mutableStateOf(false) }
    val day = value?.let(LocalDate::parse)
    Text(label, style = MaterialTheme.typography.labelLarge)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
        LarButton(
            day?.let(::fullDate) ?: "Escolher data",
            { picking = true },
            variant = LarButtonVariant.Secondary,
            icon = R.drawable.ms_calendar_month,
        )
        if (day != null) LarButton("Tirar", { change(null) }, variant = LarButtonVariant.Ghost)
    }
    if (picking) PickDate(day ?: today, { picking = false }) { change(it.toString()) }
}

/** "Tipos de documento": admin e membro criam e mudam o aviso; só o admin apaga. */
@Composable
internal fun DocumentTypesDialog(
    state: HomeState,
    actions: DocumentActions,
    close: () -> Unit,
) {
    // Nulo: a lista. Vazio: tipo novo.
    var editing by rememberSaveable { mutableStateOf<String?>(null) }
    val id = editing
    if (id != null) {
        val type = state.documentTypes.find { it.id == id }
        // Apagado por outro enquanto era editado: volta à lista, em vez de virar "Novo tipo".
        if (id.isNotEmpty() && type == null) {
            LaunchedEffect(id) { editing = null }
        } else {
            TypeForm(state, type, actions) { editing = null }
        }
        return
    }
    LarDialog(
        title = "Tipos de documento",
        onDismiss = close,
        confirm = { LarButton("Novo tipo", { editing = "" }) },
        dismiss = { LarButton("Fechar", close, variant = LarButtonVariant.Ghost) },
    ) {
        Column(Modifier.verticalScroll(rememberScrollState())) {
            state.documentTypes.forEach { type ->
                ListRow(
                    type.text("name").orEmpty(),
                    Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(role = Role.Button) { editing = type.id },
                    support = "Avisa ${type.noticeDays() ?: DEFAULT_NOTICE_DAYS} dias antes",
                )
            }
        }
    }
}

@Composable
private fun TypeForm(
    state: HomeState,
    type: LocalRow?,
    actions: DocumentActions,
    close: () -> Unit,
) {
    var name by rememberSaveable { mutableStateOf(type?.text("name").orEmpty()) }
    var notice by rememberSaveable { mutableStateOf((type?.noticeDays() ?: DEFAULT_NOTICE_DAYS).toString()) }
    var tried by rememberSaveable { mutableStateOf(false) }
    var removing by rememberSaveable { mutableStateOf(false) }
    val fixed = type?.builtinType() == true
    val used = type != null && state.documents.any { it.text("type_id") == type.id }
    val discard = rememberDiscard(listOf(name, notice), close = close)
    if (discard.asking) return
    if (removing && type != null) {
        ConfirmDialog(
            title = "Apagar “${type.text("name").orEmpty()}”?",
            text = "Nenhum documento usa este tipo.",
            action = "Apagar",
            onConfirm = {
                actions.delete(DOCUMENT_TYPE, type.id)
                close()
            },
            onDismiss = { removing = false },
        )
        return
    }
    val problem = typeProblem(state.documentTypes, type?.id, name, notice)
    val removable = type != null && !fixed && state.role == "admin"
    LarDialog(
        title = if (type == null) "Novo tipo" else "Mudar tipo",
        onDismiss = discard.leave,
        confirm = {
            LarButton("Salvar", {
                if (problem == null) {
                    actions.save(type?.id, typeFields(type, name, notice), DOCUMENT_TYPE)
                    close()
                } else {
                    tried = true
                }
            })
        },
        dismiss = { LarButton("Cancelar", discard.leave, variant = LarButtonVariant.Ghost) },
        delete =
            if (removable && !used) {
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
                Text("“$name” não muda de nome nem se apaga. O aviso pode mudar.")
            } else {
                LarTextField(
                    value = name,
                    onValueChange = { name = it.take(40) },
                    label = "Nome",
                    modifier = Modifier.fillMaxWidth(),
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                )
            }
            LarTextField(
                value = notice,
                onValueChange = { notice = it.filter(Char::isDigit).take(3) },
                label = "Avisar quantos dias antes",
                modifier = Modifier.fillMaxWidth(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
            )
            if (tried && problem != null) Notice(problem)
            if (removable && used) Muted("Há documentos deste tipo: ele não pode ser apagado.")
        }
    }
}
