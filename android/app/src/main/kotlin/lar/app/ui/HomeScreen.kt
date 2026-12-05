package lar.app.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import lar.app.HomeState
import lar.app.LarViewModel
import lar.app.files.PHOTO
import lar.app.people.details
import lar.app.people.idList
import lar.app.people.inGroup
import lar.app.people.livesHere
import lar.app.people.shownName
import lar.app.people.userOf
import lar.app.sync.GROUP
import lar.app.sync.LocalRow
import lar.app.sync.PERSON
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter

private const val ONLY_YOU =
    "Por enquanto só você. Cadastre quem mora com você e quem é de fora, para os aniversários e documentos."

/** Onde se está dentro da Família. Id nulo é um item novo. */
private sealed interface Place {
    data object People : Place

    data class Person(
        val id: String,
    ) : Place

    data class EditPerson(
        val id: String?,
    ) : Place

    data class EditGroup(
        val id: String?,
    ) : Place
}

/** Guarda o lugar quando a Activity é recriada (voltando da câmera), para a foto ter onde chegar. */
private val PlaceSaver =
    listSaver<Place, String?>(
        save = {
            when (it) {
                Place.People -> listOf("people", null)
                is Place.Person -> listOf("person", it.id)
                is Place.EditPerson -> listOf("editPerson", it.id)
                is Place.EditGroup -> listOf("editGroup", it.id)
            }
        },
        restore = { (kind, id) ->
            when (kind) {
                "person" -> Place.Person(id!!)
                "editPerson" -> Place.EditPerson(id)
                "editGroup" -> Place.EditGroup(id)
                else -> Place.People
            }
        },
    )

/** Família: pessoas, grupos e situação do sync. */
@Composable
fun HomeScreen(
    state: HomeState,
    refreshing: Boolean,
    model: LarViewModel,
    leaveButton: @Composable () -> Unit,
) {
    var place by rememberSaveable(stateSaver = PlaceSaver) { mutableStateOf<Place>(Place.People) }
    val home = { place = Place.People }
    Surface(Modifier.fillMaxSize()) {
        when (val current = place) {
            Place.People -> PeopleList(state, refreshing, model, { place = it }, leaveButton)

            is Place.Person -> {
                val person = state.people.find { it.id == current.id }
                BackHandler { home() }
                if (person == null) {
                    LaunchedEffect(current.id) { home() }
                } else {
                    PersonScreen(
                        person = person,
                        people = state.people,
                        groups = state.groups,
                        users = state.users,
                        admin = state.role == "admin",
                        actions =
                            PersonActions(
                                back = home,
                                edit = { place = Place.EditPerson(person.id) },
                                guardians = { ids ->
                                    model.save(person.id, mapOf("guardian_user_ids" to idList(ids)))
                                },
                                delete = {
                                    model.delete(PERSON, person.id)
                                    home()
                                },
                                photo = { jpeg -> model.setPhoto(person.id, jpeg) },
                            ),
                    ) {
                        val account = state.users.find { it.text("person_id") == person.id }
                        val active = userOf(person, state.users) != null
                        val admin = state.role == "admin"
                        if (admin) AccessSection(person, account, active, state.userId, model.access)
                        // Cada um vê os próprios; o admin vê os de todos.
                        if (account != null && active && (admin || account.id == state.userId)) {
                            DevicesSection(account.id, model.access)
                        }
                    }
                }
            }

            is Place.EditPerson -> {
                val person = state.people.find { it.id == current.id }
                // A pessoa como estava ao abrir: um sync no meio não vira mudança de quem edita.
                val opened = remember(current.id) { person }
                val back = { place = current.id?.let { Place.Person(it) } ?: Place.People }
                BackHandler { back() }
                // Sumiu enquanto era editada: volta para a lista, em vez de virar uma pessoa nova.
                if (current.id != null && person == null) {
                    LaunchedEffect(current.id) { home() }
                } else {
                    PersonEditor(opened, onCancel = back) { form ->
                        val fields = if (opened == null) form.fields(null, state.people) else form.changes(opened)
                        model.save(opened?.id, fields)
                        back()
                    }
                }
            }

            is Place.EditGroup -> {
                val group = state.groups.find { it.id == current.id }
                val opened = remember(current.id) { group }
                BackHandler { home() }
                if (current.id != null && group == null) {
                    LaunchedEffect(current.id) { home() }
                } else {
                    GroupEditor(
                        group = opened,
                        people = state.people,
                        groups = state.groups,
                        onCancel = home,
                        onDelete = {
                            opened?.let { model.delete(GROUP, it.id) }
                            home()
                        },
                    ) { fields ->
                        model.save(opened?.id, fields, GROUP)
                        home()
                    }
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
    open: (Place) -> Unit,
    leaveButton: @Composable () -> Unit,
) {
    var groupId by remember { mutableStateOf<String?>(null) }
    val group = state.groups.find { it.id == groupId }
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
            Row(
                Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                state.groups.forEach { item ->
                    FilterChip(
                        selected = item.id == groupId,
                        onClick = { groupId = if (item.id == groupId) null else item.id },
                        label = { Text(item.text("name").orEmpty()) },
                    )
                }
                TextButton(onClick = { open(Place.EditGroup(null)) }) { Text("Novo grupo") }
            }
            if (group != null) {
                TextButton(onClick = { open(Place.EditGroup(group.id)) }) { Text("Editar grupo") }
            }
            if (state.people.size <= 1 && !state.firstSync) Text(ONLY_YOU)
            val (home, away) = inGroup(state.people, group).partition(::livesHere)
            if (home.isNotEmpty()) Section("Moram aqui", home, state, open)
            if (away.isNotEmpty()) Section("De fora da casa", away, state, open)
            Button(onClick = { open(Place.EditPerson(null)) }) { Text("Nova pessoa") }
            state.lastOk?.let { Text("Sincronizado às ${clockTime(it)}", style = MaterialTheme.typography.bodySmall) }
            state.pushHint?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
            leaveButton()
        }
    }
}

@Composable
private fun Section(
    title: String,
    people: List<LocalRow>,
    state: HomeState,
    open: (Place) -> Unit,
) {
    Text(title, style = MaterialTheme.typography.titleMedium)
    val today = LocalDate.now()
    people.forEach { person ->
        Row(
            Modifier.fillMaxWidth().clickable { open(Place.Person(person.id)) }.padding(vertical = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            val name = shownName(person)
            Avatar(person.text("color"), name.take(1).uppercase(), person.text(PHOTO))
            Column {
                Text(name, style = MaterialTheme.typography.titleMedium)
                val about = details(person, today)
                if (about.isNotEmpty()) Text(about)
                // Só o celular do admin recebe o papel.
                userOf(person, state.users)?.text("role")?.let {
                    Text(roleName(it), style = MaterialTheme.typography.labelMedium)
                }
                person.rejection?.let { Text(rejectionText(it), color = MaterialTheme.colorScheme.error) }
            }
        }
    }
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

private fun clockTime(millis: Long): String {
    val instant = Instant.ofEpochMilli(millis)
    val local = instant.atZone(ZoneId.systemDefault())
    return DateTimeFormatter.ofPattern("HH:mm").format(local)
}
