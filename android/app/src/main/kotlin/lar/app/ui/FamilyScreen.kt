package lar.app.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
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
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonElement
import lar.app.HomeState
import lar.app.LarViewModel
import lar.app.R
import lar.app.agenda.agendaEvent
import lar.app.agenda.agendaException
import lar.app.agenda.upcoming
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
import lar.app.ui.kit.Badge
import lar.app.ui.kit.ChipButton
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonSize
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.kit.LarCard
import lar.app.ui.kit.LarFilterChip
import lar.app.ui.kit.LarIconButton
import lar.app.ui.kit.ListRow
import lar.app.ui.kit.Notice
import lar.app.ui.kit.NoticeTone
import lar.app.ui.theme.LarIcon
import lar.app.ui.theme.LarTheme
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

/** O que a Família pede ao app. Separado do `LarViewModel` para a tela poder ser desenhada num teste. */
internal class FamilyActions(
    val refresh: () -> Unit,
    val dismissNotice: () -> Unit,
    val save: (String?, Map<String, JsonElement>, String) -> Unit,
    val delete: (String, String) -> Unit,
    val setPhoto: (String, ByteArray?) -> Unit,
    val access: AccessApi,
)

/** Família: pessoas, grupos e situação do sync. */
@Composable
fun FamilyScreen(
    state: HomeState,
    refreshing: Boolean,
    model: LarViewModel,
    leaveButton: @Composable () -> Unit,
    openDay: (LocalDate) -> Unit = {},
) {
    val actions =
        remember(model) {
            FamilyActions(
                refresh = model::refresh,
                dismissNotice = model::dismissNotice,
                save = { id, fields, entity -> model.save(id, fields, entity) },
                delete = { entity, id -> model.delete(entity, id) },
                setPhoto = { id, jpeg -> model.setPhoto(id, jpeg) },
                access = model.access,
            )
        }
    FamilyContent(state, refreshing, LocalDate.now(), actions, openDay = openDay, leaveButton = leaveButton)
}

@Composable
internal fun FamilyContent(
    state: HomeState,
    refreshing: Boolean,
    today: LocalDate,
    actions: FamilyActions,
    now: Instant = Instant.now(),
    zone: ZoneId = ZoneId.systemDefault(),
    openDay: (LocalDate) -> Unit = {},
    leaveButton: @Composable () -> Unit,
) {
    var place by rememberSaveable(stateSaver = PlaceSaver) { mutableStateOf<Place>(Place.People) }
    val home = { place = Place.People }
    Surface(Modifier.fillMaxSize()) {
        when (val current = place) {
            Place.People -> PeopleList(state, refreshing, today, actions, { place = it }, leaveButton)

            is Place.Person -> {
                val person = state.people.find { it.id == current.id }
                BackHandler { home() }
                if (person == null) {
                    LaunchedEffect(current.id) { home() }
                } else {
                    val events = remember(state.events) { state.events.mapNotNull { it.agendaEvent() } }
                    val exceptions =
                        remember(state.exceptions) { state.exceptions.mapNotNull { it.agendaException() } }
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
                                    actions.save(person.id, mapOf("guardian_user_ids" to idList(ids)), PERSON)
                                },
                                delete = {
                                    actions.delete(PERSON, person.id)
                                    home()
                                },
                                photo = { jpeg -> actions.setPhoto(person.id, jpeg) },
                            ),
                        today = today,
                        upcoming = upcoming(events, exceptions, person, now, zone),
                        openDay = openDay,
                    ) {
                        val account = state.users.find { it.text("person_id") == person.id }
                        val active = userOf(person, state.users) != null
                        val admin = state.role == "admin"
                        if (admin) AccessSection(person, account, active, state.userId, actions.access)
                        // Cada um vê os próprios; o admin vê os de todos.
                        if (account != null && active && (admin || account.id == state.userId)) {
                            DevicesSection(account.id, actions.access)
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
                        actions.save(opened?.id, fields, PERSON)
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
                            opened?.let { actions.delete(GROUP, it.id) }
                            home()
                        },
                    ) { fields ->
                        actions.save(opened?.id, fields, GROUP)
                        home()
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun PeopleList(
    state: HomeState,
    refreshing: Boolean,
    today: LocalDate,
    actions: FamilyActions,
    open: (Place) -> Unit,
    leaveButton: @Composable () -> Unit,
) {
    var groupId by remember { mutableStateOf<String?>(null) }
    val group = state.groups.find { it.id == groupId }
    PullToRefreshBox(
        isRefreshing = refreshing,
        onRefresh = actions.refresh,
        modifier = Modifier.safeDrawingPadding().fillMaxSize(),
    ) {
        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(LarTheme.spacing.md),
            verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.md),
        ) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text("Família", Modifier.weight(1f), style = MaterialTheme.typography.headlineLarge)
                LarIconButton(R.drawable.ms_add, "Nova pessoa", { open(Place.EditPerson(null)) })
            }
            if (state.failed && state.pending > 0) Notice(waiting(state.pending), tone = NoticeTone.Offline)
            if (state.firstSync) {
                Text("Trazendo os dados da casa")
                LinearProgressIndicator(Modifier.fillMaxWidth())
            }
            state.notice?.let { notice ->
                Notice(notice) {
                    LarButton(
                        "Entendi",
                        actions.dismissNotice,
                        variant = LarButtonVariant.Ghost,
                        size = LarButtonSize.Sm,
                    )
                }
            }
            FlowRow(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
                verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
            ) {
                LarFilterChip("Todos", group == null, { groupId = null })
                state.groups.forEach { item ->
                    LarFilterChip(
                        item.text("name").orEmpty(),
                        item.id == groupId,
                        { groupId = if (item.id == groupId) null else item.id },
                    )
                }
                ChipButton("Novo grupo", { open(Place.EditGroup(null)) })
            }
            if (group != null) {
                LarButton(
                    "Editar grupo",
                    { open(Place.EditGroup(group.id)) },
                    variant = LarButtonVariant.Ghost,
                    size = LarButtonSize.Sm,
                    icon = R.drawable.ms_edit,
                )
            }
            if (state.people.size <= 1 && !state.firstSync) Notice(ONLY_YOU)
            val (home, away) = inGroup(state.people, group).partition(::livesHere)
            if (home.isNotEmpty()) People("Moram aqui", home, state, today, open)
            if (away.isNotEmpty()) People("De fora da casa", away, state, today, open)
            state.lastOk?.let { Hint("Sincronizado às ${clockTime(it)}") }
            state.pushHint?.let { Hint(it) }
            leaveButton()
        }
    }
}

@Composable
private fun People(
    title: String,
    people: List<LocalRow>,
    state: HomeState,
    today: LocalDate,
    open: (Place) -> Unit,
) {
    Text(title, style = MaterialTheme.typography.titleMedium)
    LarCard {
        people.forEachIndexed { index, person ->
            if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f))
            val name = shownName(person)
            ListRow(
                title = name,
                modifier =
                    Modifier
                        .clickable(role = Role.Button) { open(Place.Person(person.id)) }
                        .padding(start = LarTheme.spacing.sm),
                support = details(person, today).ifEmpty { null },
                leading = { Avatar(person.text("color"), name.take(1).uppercase(), person.text(PHOTO), 40.dp) },
                extra = {
                    person.rejection?.let { reason ->
                        Row(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.xs)) {
                            LarIcon(R.drawable.ms_warning, null, tint = MaterialTheme.colorScheme.error)
                            Text(
                                rejectionText(reason),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.error,
                            )
                        }
                    }
                },
                // Só o celular do admin recebe o papel.
                trailing = { userOf(person, state.users)?.text("role")?.let { Badge(roleName(it)) } },
            )
        }
    }
}

@Composable
private fun Hint(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

fun waiting(count: Int): String {
    val changes = if (count == 1) "1 mudança" else "$count mudanças"
    return "Sem conexão com a casa. $changes esperando a VPN."
}

private fun clockTime(millis: Long): String {
    val instant = Instant.ofEpochMilli(millis)
    val local = instant.atZone(ZoneId.systemDefault())
    return DateTimeFormatter.ofPattern("HH:mm").format(local)
}
