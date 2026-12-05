package lar.app.ui

import android.content.Intent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import lar.app.files.PHOTO
import lar.app.people.COLORS
import lar.app.people.PersonForm
import lar.app.people.details
import lar.app.people.freeColor
import lar.app.people.guardianChoices
import lar.app.people.guardiansOf
import lar.app.people.idList
import lar.app.people.ids
import lar.app.people.keptGuardians
import lar.app.people.nameMatches
import lar.app.people.needsGuardian
import lar.app.people.shownName
import lar.app.people.userOf
import lar.app.sync.LocalRow
import lar.app.sync.PHOTO_REFUSED
import java.time.LocalDate

/** O que a tela de uma pessoa pode pedir. */
class PersonActions(
    val back: () -> Unit,
    val edit: () -> Unit,
    val guardians: (List<String>) -> Unit,
    val delete: () -> Unit,
    /** Nulo tira a foto. */
    val photo: (ByteArray?) -> Unit,
)

@Composable
fun PersonScreen(
    person: LocalRow,
    people: List<LocalRow>,
    groups: List<LocalRow>,
    users: List<LocalRow>,
    admin: Boolean,
    actions: PersonActions,
    access: @Composable () -> Unit = {},
) {
    var choosing by remember { mutableStateOf(false) }
    var deleting by remember { mutableStateOf(false) }
    val context = LocalContext.current
    val today = LocalDate.now()
    val guardians = guardiansOf(person, people, users)
    val missing = needsGuardian(person, people, users, today)
    ScreenColumn {
        TextButton(onClick = actions.back) { Text("Voltar") }
        Row(
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            val name = shownName(person)
            Avatar(person.text("color"), name.take(1).uppercase(), person.text(PHOTO))
            Column {
                Text(person.text("name").orEmpty(), style = MaterialTheme.typography.headlineSmall)
                val about = details(person, today)
                if (about.isNotEmpty()) Text(about)
            }
        }
        PhotoButtons(person.text(PHOTO) != null, actions.photo)
        person.rejection?.let { Text(rejectionText(it), color = MaterialTheme.colorScheme.error) }
        if (missing) {
            Text(
                "${shownName(person)} ainda não tem responsável. Os avisos dela não chegam a ninguém.",
                color = MaterialTheme.colorScheme.error,
            )
        }
        Title("Dados")
        person.text("birth_date")?.let { Text("Nascimento: ${it.split('-').reversed().joinToString("/")}") }
        person.text("phone")?.let { phone ->
            Text("Telefone: $phone")
            TextButton(onClick = {
                // Só abre o discador: não precisa de permissão.
                context.startActivity(Intent(Intent.ACTION_DIAL, "tel:$phone".toUri()))
            }) { Text("Ligar") }
        }
        person.text("notes")?.let { Text(it) }
        Title("Responsáveis")
        Text(guardians.joinToString(", ") { shownName(it) }.ifEmpty { "Ninguém" })
        if (admin) {
            TextButton(onClick = { choosing = true }) {
                Text(if (missing) "Escolher" else "Mudar responsáveis")
            }
        }
        Title("Grupos")
        val of = groups.filter { person.id in it.ids("member_person_ids") }
        Text(of.joinToString(", ") { it.text("name").orEmpty() }.ifEmpty { "Nenhum" })
        access()
        Button(onClick = actions.edit) { Text("Editar") }
        if (admin) TextButton(onClick = { deleting = true }) { Text("Apagar") }
    }
    if (choosing) {
        val choices = guardianChoices(person, people, users)
        ChooseDialog(
            title = "Responsáveis por ${shownName(person)}",
            empty = "Só quem tem acesso pode ser responsável.",
            choices = choices.map { (id, who) -> id to shownName(who) },
            initial = person.ids("guardian_user_ids"),
            onCancel = { choosing = false },
        ) { chosen ->
            actions.guardians(keptGuardians(person, users, chosen))
            choosing = false
        }
    }
    if (deleting) {
        if (userOf(person, users) != null) {
            AlertDialog(
                onDismissRequest = { deleting = false },
                text = { Text("Desative o acesso de ${shownName(person)} antes de apagar.") },
                confirmButton = { TextButton(onClick = { deleting = false }) { Text("Entendi") } },
            )
        } else {
            DeleteDialog(person, onCancel = { deleting = false }, onConfirm = actions.delete)
        }
    }
}

@Composable
private fun DeleteDialog(
    person: LocalRow,
    onCancel: () -> Unit,
    onConfirm: () -> Unit,
) {
    var typed by remember { mutableStateOf("") }
    val name = person.text("name").orEmpty()
    AlertDialog(
        onDismissRequest = onCancel,
        title = { Text("Apagar $name?") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Some do servidor e dos celulares. Não dá para desfazer.")
                Input("Digite $name para confirmar", typed, 120) { typed = it }
            }
        },
        confirmButton = {
            TextButton(enabled = nameMatches(typed, person), onClick = onConfirm) { Text("Apagar") }
        },
        dismissButton = { TextButton(onClick = onCancel) { Text("Cancelar") } },
    )
}

/** Marcar itens de uma lista. Só quem está na lista de escolhas volta marcado. */
@Composable
private fun ChooseDialog(
    title: String,
    empty: String,
    choices: List<Pair<String, String>>,
    initial: List<String>,
    onCancel: () -> Unit,
    onSave: (List<String>) -> Unit,
) {
    var chosen by remember { mutableStateOf(initial.filter { id -> choices.any { it.first == id } }) }
    AlertDialog(
        onDismissRequest = onCancel,
        title = { Text(title) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                if (choices.isEmpty()) Text(empty)
                choices.forEach { (id, label) ->
                    Check(label, id in chosen) { chosen = if (it) chosen + id else chosen - id }
                }
            }
        },
        confirmButton = { TextButton(onClick = { onSave(chosen) }) { Text("Salvar") } },
        dismissButton = { TextButton(onClick = onCancel) { Text("Cancelar") } },
    )
}

@Composable
fun GroupEditor(
    group: LocalRow?,
    people: List<LocalRow>,
    groups: List<LocalRow>,
    onCancel: () -> Unit,
    onDelete: () -> Unit,
    onSave: (Map<String, JsonElement>) -> Unit,
) {
    var name by remember { mutableStateOf(group?.text("name").orEmpty()) }
    var color by remember { mutableStateOf(group?.text("color") ?: freeColor(groups)) }
    val before = group?.ids("member_person_ids").orEmpty()
    // Quem foi apagado sai: a casa não aceitaria o grupo com ele.
    val initial = remember { before.filter { id -> people.any { it.id == id } } }
    var members by remember { mutableStateOf(initial) }
    val openedColor = remember { color }
    var error by remember { mutableStateOf("") }
    ScreenColumn {
        Text(if (group == null) "Novo grupo" else "Editar grupo", style = MaterialTheme.typography.headlineSmall)
        group?.rejection?.let { Text(rejectionText(it), color = MaterialTheme.colorScheme.error) }
        Input("Nome do grupo", name, 60) { name = it }
        ColorChips(color) { color = it }
        people.forEach { person ->
            Check(shownName(person), person.id in members) {
                members = if (it) members + person.id else members - person.id
            }
        }
        if (error.isNotEmpty()) Text(error, color = MaterialTheme.colorScheme.error)
        Button(onClick = {
            if (name.isBlank()) {
                error = "Digite o nome."
            } else {
                // Na edição, só o que foi mexido: o resto pode ter mudado em outro lugar.
                val fields = mutableMapOf<String, JsonElement>()
                if (group == null || name.trim() != group.text("name")) fields["name"] = JsonPrimitive(name.trim())
                if (group == null || color != openedColor) fields["color"] = JsonPrimitive(color)
                if (group == null || members.toSet() != initial.toSet()) {
                    fields["member_person_ids"] = idList(members)
                }
                onSave(fields)
            }
        }) { Text("Salvar") }
        TextButton(onClick = onCancel) { Text("Cancelar") }
        if (group != null) {
            Text("Apagar o grupo não apaga ninguém.", style = MaterialTheme.typography.bodySmall)
            TextButton(onClick = onDelete) { Text("Apagar grupo") }
        }
    }
}

@Composable
fun PersonEditor(
    person: LocalRow?,
    onCancel: () -> Unit,
    onSave: (PersonForm) -> Unit,
) {
    // Não vai para o estado salvo do Android: são dados da família.
    var form by remember(person?.id) { mutableStateOf(person?.let(PersonForm::of) ?: PersonForm()) }
    var error by remember { mutableStateOf("") }
    ScreenColumn {
        Text(if (person == null) "Nova pessoa" else "Editar pessoa", style = MaterialTheme.typography.headlineSmall)
        Input("Nome", form.name, 120) { form = form.copy(name = it) }
        Input("Apelido", form.nickname, 60) { form = form.copy(nickname = it) }
        Input("Nascimento (dia/mês/ano)", form.birth, 10, KeyboardType.Text) { form = form.copy(birth = it) }
        Input("Parentesco", form.kinship, 60) { form = form.copy(kinship = it) }
        Input("Telefone", form.phone, 40, KeyboardType.Phone) { form = form.copy(phone = it) }
        ColorChips(form.color) { form = form.copy(color = it) }
        Check("Mora na casa", form.livesHere) { form = form.copy(livesHere = it) }
        Input("Notas", form.notes, 4000, singleLine = false) { form = form.copy(notes = it) }
        if (error.isNotEmpty()) Text(error, color = MaterialTheme.colorScheme.error)
        Button(onClick = {
            val problem = form.problem()
            if (problem == null) onSave(form) else error = problem
        }) { Text("Salvar") }
        TextButton(onClick = onCancel) { Text("Cancelar") }
    }
}

@Composable
private fun ScreenColumn(content: @Composable () -> Unit) {
    Surface {
        Column(
            Modifier
                .fillMaxWidth()
                .safeDrawingPadding()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) { content() }
    }
}

@Composable
private fun Title(text: String) {
    Text(text, style = MaterialTheme.typography.titleMedium)
}

@Composable
private fun ColorChips(
    chosen: String,
    onChoose: (String) -> Unit,
) {
    Text("Cor")
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        COLORS.forEachIndexed { index, color ->
            FilterChip(
                selected = color == chosen,
                onClick = { onChoose(color) },
                label = { Text("${index + 1}") },
            )
        }
    }
}

@Composable
private fun Check(
    label: String,
    checked: Boolean,
    onChange: (Boolean) -> Unit,
) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Checkbox(checked, onChange)
        Text(label)
    }
}

@Composable
private fun Input(
    label: String,
    value: String,
    max: Int,
    keyboard: KeyboardType = KeyboardType.Text,
    singleLine: Boolean = true,
    onChange: (String) -> Unit,
) {
    OutlinedTextField(
        value = value,
        onValueChange = { onChange(it.take(max)) },
        label = { Text(label) },
        singleLine = singleLine,
        keyboardOptions = KeyboardOptions(keyboardType = keyboard),
        modifier = Modifier.fillMaxWidth(),
    )
}

fun rejectionText(reason: String) =
    when (reason) {
        "forbidden" -> "Você não tem permissão para essa mudança."
        PHOTO_REFUSED -> "Essa foto não ficou boa para o perfil. Escolha outra."
        else -> "A casa recusou a última mudança. Confira os dados."
    }
