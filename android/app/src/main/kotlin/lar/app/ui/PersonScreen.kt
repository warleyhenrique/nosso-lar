package lar.app.ui

import android.content.Intent
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import lar.app.R
import lar.app.agenda.Upcoming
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
import lar.app.ui.kit.ColorPicker
import lar.app.ui.kit.DescriptionItem
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonSize
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.kit.LarCard
import lar.app.ui.kit.LarCheckbox
import lar.app.ui.kit.LarDialog
import lar.app.ui.kit.LarIconButton
import lar.app.ui.kit.LarTextField
import lar.app.ui.kit.ListRow
import lar.app.ui.kit.Notice
import lar.app.ui.kit.NoticeTone
import lar.app.ui.kit.heading
import lar.app.ui.theme.LarTheme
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
    today: LocalDate = LocalDate.now(),
    upcoming: List<Upcoming> = emptyList(),
    openDay: (LocalDate) -> Unit = {},
    access: @Composable () -> Unit = {},
) {
    var choosing by remember { mutableStateOf(false) }
    var deleting by remember { mutableStateOf(false) }
    val context = LocalContext.current
    val guardians = guardiansOf(person, people, users)
    val missing = needsGuardian(person, people, users, today)
    ScreenColumn {
        LarIconButton(R.drawable.ms_arrow_back, "Voltar", actions.back)
        Row(
            horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.md),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            val name = shownName(person)
            Avatar(person.text("color"), name.take(1).uppercase(), person.text(PHOTO), 96.dp)
            Column {
                Text(person.text("name").orEmpty(), Modifier.heading(), style = MaterialTheme.typography.headlineMedium)
                val about = details(person, today)
                if (about.isNotEmpty()) {
                    Text(
                        about,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
        PhotoButtons(person.text(PHOTO) != null, actions.photo)
        person.rejection?.let { Notice(rejectionText(it), tone = NoticeTone.Error) }
        if (missing) {
            Notice(
                "${shownName(person)} ainda não tem responsável. Os avisos dela não chegam a ninguém.",
                tone = NoticeTone.Attention,
            )
        }
        Title("Dados")
        val birth =
            person
                .text("birth_date")
                ?.split('-')
                ?.reversed()
                ?.joinToString("/")
        val phone = person.text("phone")
        val notes = person.text("notes")
        if (birth != null || phone != null || notes != null) {
            LarCard {
                if (birth != null) DescriptionItem("Nascimento", birth)
                if (phone != null) {
                    if (birth != null) Divider()
                    DescriptionItem("Telefone", phone) {
                        LarButton(
                            "Ligar",
                            {
                                // Só abre o discador: não precisa de permissão.
                                context.startActivity(Intent(Intent.ACTION_DIAL, "tel:$phone".toUri()))
                            },
                            variant = LarButtonVariant.Ghost,
                            size = LarButtonSize.Sm,
                        )
                    }
                }
                if (notes != null) {
                    if (birth != null || phone != null) Divider()
                    DescriptionItem("Notas", notes)
                }
            }
        }
        Section("Responsáveis") {
            DescriptionItem("Quem responde", guardians.joinToString(", ") { shownName(it) }.ifEmpty { "Ninguém" }) {
                if (admin) {
                    LarButton(
                        if (missing) "Escolher" else "Mudar responsáveis",
                        { choosing = true },
                        variant = LarButtonVariant.Ghost,
                        size = LarButtonSize.Sm,
                    )
                }
            }
        }
        Section("Grupos") {
            val of = groups.filter { person.id in it.ids("member_person_ids") }
            DescriptionItem("Faz parte de", of.joinToString(", ") { it.text("name").orEmpty() }.ifEmpty { "Nenhum" })
        }
        Section("Próximos eventos") {
            if (upcoming.isEmpty()) {
                Text(
                    "Nada marcado.",
                    Modifier.padding(LarTheme.spacing.md),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            upcoming.forEachIndexed { index, next ->
                if (index > 0) Divider()
                ListRow(
                    title = next.title,
                    modifier =
                        Modifier.clickable(role = Role.Button) { openDay(next.date) },
                    support = next.support,
                    leading = {
                        Icon(
                            painterResource(if (next.birthday) R.drawable.ms_cake else R.drawable.ms_calendar_month),
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    },
                )
            }
        }
        access()
        LarButton(
            "Editar pessoa",
            actions.edit,
            variant = LarButtonVariant.Secondary,
            icon = R.drawable.ms_edit,
        )
        if (admin) LarButton("Apagar", { deleting = true }, variant = LarButtonVariant.Danger)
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
            LarDialog(
                title = "Apagar ${shownName(person)}",
                onDismiss = { deleting = false },
                confirm = { LarButton("Entendi", { deleting = false }) },
            ) { Text("Desative o acesso de ${shownName(person)} antes de apagar.") }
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
    LarDialog(
        title = "Apagar $name?",
        onDismiss = onCancel,
        confirm = {
            LarButton("Apagar", onConfirm, variant = LarButtonVariant.Danger, enabled = nameMatches(typed, person))
        },
        dismiss = { LarButton("Cancelar", onCancel, variant = LarButtonVariant.Ghost) },
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            Text("Some do servidor e dos celulares, com as tarefas dessa pessoa. Não dá para desfazer.")
            Input("Digite $name para confirmar", typed, 120) { typed = it }
        }
    }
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
    LarDialog(
        title = title,
        onDismiss = onCancel,
        confirm = { LarButton("Salvar", { onSave(chosen) }) },
        dismiss = { LarButton("Cancelar", onCancel, variant = LarButtonVariant.Ghost) },
    ) {
        Column(Modifier.verticalScroll(rememberScrollState())) {
            if (choices.isEmpty()) Text(empty)
            choices.forEach { (id, label) ->
                Check(label, id in chosen) { chosen = if (it) chosen + id else chosen - id }
            }
        }
    }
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
        Text(
            if (group == null) "Novo grupo" else "Editar grupo",
            modifier = Modifier.heading(),
            style = MaterialTheme.typography.headlineMedium,
        )
        group?.rejection?.let { Notice(rejectionText(it), tone = NoticeTone.Error) }
        Input("Nome do grupo", name, 60) { name = it }
        ColorField(color) { color = it }
        LarCard {
            people.forEach { person ->
                Check(shownName(person), person.id in members) {
                    members = if (it) members + person.id else members - person.id
                }
            }
        }
        if (error.isNotEmpty()) Notice(error, tone = NoticeTone.Error)
        Buttons(onCancel) {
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
        }
        if (group != null) {
            Text("Apagar o grupo não apaga ninguém.", style = MaterialTheme.typography.bodySmall)
            LarButton("Apagar grupo", onDelete, variant = LarButtonVariant.Danger)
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
        Text(
            if (person == null) "Nova pessoa" else "Editar pessoa",
            modifier = Modifier.heading(),
            style = MaterialTheme.typography.headlineMedium,
        )
        Input("Nome", form.name, 120) { form = form.copy(name = it) }
        Input("Apelido", form.nickname, 60) { form = form.copy(nickname = it) }
        Input("Nascimento (dia/mês/ano)", form.birth, 10, KeyboardType.Text) { form = form.copy(birth = it) }
        Input("Parentesco", form.kinship, 60) { form = form.copy(kinship = it) }
        Input("Telefone", form.phone, 40, KeyboardType.Phone) { form = form.copy(phone = it) }
        ColorField(form.color) { form = form.copy(color = it) }
        Check("Mora na casa", form.livesHere) { form = form.copy(livesHere = it) }
        Input("Notas", form.notes, 4000, singleLine = false) { form = form.copy(notes = it) }
        if (error.isNotEmpty()) Notice(error, tone = NoticeTone.Error)
        Buttons(onCancel) {
            val problem = form.problem()
            if (problem == null) onSave(form) else error = problem
        }
    }
}

@Composable
private fun Buttons(
    onCancel: () -> Unit,
    onSave: () -> Unit,
) {
    Row(
        Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm, Alignment.End),
    ) {
        LarButton("Cancelar", onCancel, variant = LarButtonVariant.Ghost)
        LarButton("Salvar", onSave)
    }
}

@Composable
private fun ScreenColumn(content: @Composable ColumnScope.() -> Unit) {
    Surface(Modifier.fillMaxSize()) {
        Column(
            Modifier
                .fillMaxWidth()
                .safeDrawingPadding()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(LarTheme.spacing.md),
            verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.md),
            content = content,
        )
    }
}

/** Título da seção e o cartão com o que ela tem. */
@Composable
private fun Section(
    title: String,
    content: @Composable ColumnScope.() -> Unit,
) {
    Title(title)
    LarCard(content = content)
}

@Composable
private fun Title(text: String) {
    Text(text, style = MaterialTheme.typography.titleMedium)
}

@Composable
private fun Divider() {
    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f))
}

@Composable
private fun ColorField(
    chosen: String,
    onChoose: (String) -> Unit,
) {
    Text("Cor", style = MaterialTheme.typography.labelLarge)
    ColorPicker(COLORS, chosen, ::colorName, onChoose)
}

@Composable
private fun Check(
    label: String,
    checked: Boolean,
    onChange: (Boolean) -> Unit,
) {
    ListRow(
        label,
        Modifier.toggleable(checked, role = Role.Checkbox, onValueChange = onChange),
        control = true,
        leading = { LarCheckbox(checked, null) },
    )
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
    LarTextField(
        value = value,
        onValueChange = { onChange(it.take(max)) },
        label = label,
        modifier = Modifier.fillMaxWidth(),
        keyboardOptions = KeyboardOptions(keyboardType = keyboard),
        singleLine = singleLine,
        minLines = if (singleLine) 1 else 3,
    )
}

fun rejectionText(reason: String) =
    when (reason) {
        "forbidden" -> "Você não tem permissão para essa mudança."
        PHOTO_REFUSED -> "Essa foto não ficou boa para o perfil. Escolha outra."
        else -> "A casa recusou a última mudança. Confira os dados."
    }
