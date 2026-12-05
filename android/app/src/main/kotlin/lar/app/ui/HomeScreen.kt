package lar.app.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import lar.app.HomeState
import lar.app.LarViewModel
import lar.app.people.PersonForm
import lar.app.people.details
import lar.app.people.livesHere
import lar.app.people.shownName
import lar.app.sync.LocalPerson
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** Família, na forma simples da F0.5: pessoas e situação do sync. */
@Composable
fun HomeScreen(
    state: HomeState,
    refreshing: Boolean,
    model: LarViewModel,
    leaveButton: @Composable () -> Unit,
) {
    // Nulo: lista. Vazio: pessoa nova. Senão, o id de quem está sendo editado.
    var editing by remember { mutableStateOf<String?>(null) }
    Surface(Modifier.fillMaxSize()) {
        val id = editing
        if (id == null) {
            PeopleList(state, refreshing, model, { editing = it }, leaveButton)
        } else {
            val current = state.people.find { it.id == id }
            // A pessoa como estava ao abrir: um sync no meio não vira mudança de quem edita.
            val opened = remember(id) { current }
            BackHandler { editing = null }
            // Sumiu enquanto era editada: volta para a lista, em vez de virar uma pessoa nova.
            if (id.isNotEmpty() && current == null) {
                LaunchedEffect(id) { editing = null }
            } else {
                PersonEditor(opened, onCancel = { editing = null }) { form ->
                    val fields = if (opened == null) form.fields(null, state.people) else form.changes(opened)
                    model.savePerson(opened?.id, fields)
                    editing = null
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PeopleList(
    state: HomeState,
    refreshing: Boolean,
    model: LarViewModel,
    edit: (String) -> Unit,
    leaveButton: @Composable () -> Unit,
) {
    PullToRefreshBox(
        isRefreshing = refreshing,
        onRefresh = model::refresh,
        modifier = Modifier.safeDrawingPadding().fillMaxSize(),
    ) {
        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (state.failed && state.pending > 0) Banner(waiting(state.pending))
            if (state.firstSync) {
                Text("Trazendo os dados da casa")
                LinearProgressIndicator(Modifier.fillMaxWidth())
            }
            state.notice?.let { notice ->
                Banner(notice)
                TextButton(onClick = model::dismissNotice) { Text("Entendi") }
            }
            Text("Família", style = MaterialTheme.typography.headlineSmall)
            val (home, away) = state.people.partition(::livesHere)
            Section("Moram aqui", home, edit)
            if (away.isNotEmpty()) Section("De fora da casa", away, edit)
            Button(onClick = { edit("") }) { Text("Nova pessoa") }
            state.lastOk?.let { Text("Sincronizado às ${clockTime(it)}", style = MaterialTheme.typography.bodySmall) }
            state.pushHint?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
            leaveButton()
        }
    }
}

@Composable
private fun Section(
    title: String,
    people: List<LocalPerson>,
    edit: (String) -> Unit,
) {
    Text(title, style = MaterialTheme.typography.titleMedium)
    val today = LocalDate.now()
    people.forEach { person ->
        Row(
            Modifier.fillMaxWidth().clickable { edit(person.id) }.padding(vertical = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            val name = shownName(person)
            Avatar(person.text("color"), name.take(1).uppercase())
            Column {
                Text(name, style = MaterialTheme.typography.titleMedium)
                val about = details(person, today)
                if (about.isNotEmpty()) Text(about)
                person.rejection?.let { Text(rejectionText(it), color = MaterialTheme.colorScheme.error) }
            }
        }
    }
}

@Composable
private fun PersonEditor(
    person: LocalPerson?,
    onCancel: () -> Unit,
    onSave: (PersonForm) -> Unit,
) {
    // Não vai para o estado salvo do Android: são dados da família.
    var form by remember(person?.id) { mutableStateOf(person?.let(PersonForm::of) ?: PersonForm()) }
    var error by remember { mutableStateOf("") }
    Column(
        Modifier
            .safeDrawingPadding()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(if (person == null) "Nova pessoa" else "Editar pessoa", style = MaterialTheme.typography.headlineSmall)
        Input("Nome", form.name, 120) { form = form.copy(name = it) }
        Input("Apelido", form.nickname, 60) { form = form.copy(nickname = it) }
        Input("Nascimento (dia/mês/ano)", form.birth, 10, KeyboardType.Text) { form = form.copy(birth = it) }
        Input("Parentesco", form.kinship, 60) { form = form.copy(kinship = it) }
        Input("Telefone", form.phone, 40, KeyboardType.Phone) { form = form.copy(phone = it) }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(form.livesHere, { form = form.copy(livesHere = it) })
            Text("Mora na casa")
        }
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

@Composable
private fun Banner(text: String) {
    Surface(color = MaterialTheme.colorScheme.surfaceVariant, modifier = Modifier.fillMaxWidth()) {
        Text(text, Modifier.padding(12.dp))
    }
}

private fun waiting(count: Int): String {
    val changes = if (count == 1) "1 mudança" else "$count mudanças"
    return "Sem conexão com a casa. $changes esperando a VPN."
}

private fun rejectionText(reason: String) =
    when (reason) {
        "forbidden" -> "Você não tem permissão para essa mudança."
        else -> "A casa recusou a última mudança. Confira os dados."
    }

private fun clockTime(millis: Long): String {
    val instant = Instant.ofEpochMilli(millis)
    val local = instant.atZone(ZoneId.systemDefault())
    return DateTimeFormatter.ofPattern("HH:mm").format(local)
}
