package lar.app.ui

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import lar.app.HomeState
import lar.app.LarViewModel
import lar.app.files.PHOTO
import lar.app.lists.archived
import lar.app.lists.canEditItem
import lar.app.lists.checked
import lar.app.lists.favoriteOf
import lar.app.lists.findOpenDuplicate
import lar.app.lists.isChild
import lar.app.lists.missingFavorites
import lar.app.lists.nextPosition
import lar.app.lists.orderChecked
import lar.app.lists.orderLists
import lar.app.lists.orderOpen
import lar.app.lists.position
import lar.app.lists.positionAt
import lar.app.lists.requestedBy
import lar.app.lists.sumQuantity
import lar.app.people.shownName
import lar.app.sync.LIST
import lar.app.sync.LIST_FAVORITE
import lar.app.sync.LIST_ITEM
import lar.app.sync.LocalRow
import kotlin.math.roundToInt

private val ICONS =
    linkedMapOf(
        "cart" to ("🛒" to "Compras"),
        "pill" to ("💊" to "Farmácia"),
        "gift" to ("🎁" to "Presentes"),
        "suitcase" to ("🧳" to "Viagem"),
        "home" to ("🏠" to "Casa"),
        "list" to ("📝" to "Lista"),
    )

private fun emoji(icon: String?) = (ICONS[icon] ?: ICONS.getValue("list")).first

/** As abas do app. Hoje e Agenda entram nas fatias delas. */
@Composable
fun MainScreen(
    state: HomeState,
    refreshing: Boolean,
    model: LarViewModel,
    leaveButton: @Composable () -> Unit,
) {
    var tab by rememberSaveable { mutableStateOf("lists") }
    // Guarda o que estava aberto em cada aba ao trocar.
    val tabs = rememberSaveableStateHolder()
    Surface(Modifier.fillMaxSize()) {
        Column {
            Box(Modifier.weight(1f).consumeWindowInsets(WindowInsets.navigationBars)) {
                tabs.SaveableStateProvider(tab) {
                    if (tab == "lists") {
                        ListsScreen(state, refreshing, model)
                    } else {
                        HomeScreen(state, refreshing, model, leaveButton)
                    }
                }
            }
            NavigationBar {
                NavigationBarItem(
                    selected = tab == "lists",
                    onClick = { tab = "lists" },
                    icon = { Text("🛒") },
                    label = { Text("Listas") },
                )
                NavigationBarItem(
                    selected = tab == "more",
                    onClick = { tab = "more" },
                    icon = { Text("☰") },
                    label = { Text("Mais") },
                )
            }
        }
    }
}

/** O que a tela sabe da lista aberta e de quem usa o celular. */
private data class Opened(
    val id: String,
    val shopping: Boolean,
    val favorites: List<LocalRow>,
    /** A pessoa de quem usa este celular. */
    val myPersonId: String?,
)

private data class Duplicate(
    val item: LocalRow,
    val quantity: String,
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ListsScreen(
    state: HomeState,
    refreshing: Boolean,
    model: LarViewModel,
) {
    var showArchived by rememberSaveable { mutableStateOf(false) }
    var showChecked by rememberSaveable { mutableStateOf(false) }
    // Nulo: nenhum formulário. Vazio: lista nova.
    var editingList by rememberSaveable { mutableStateOf<String?>(null) }
    val lists = orderLists(state.lists)
    val active = lists.filterNot { it.archived() }
    val selected = lists.find { it.id == state.lastList } ?: active.firstOrNull()
    val hidden by model.clearing.hidden.collectAsStateWithLifecycle()
    val suggested by model.suggested.collectAsStateWithLifecycle()
    // A criança não mexe nas listas: só pede itens.
    val child = isChild(state.role)
    val myPersonId = state.users.find { it.id == state.userId }?.text("person_id")

    PullToRefreshBox(
        isRefreshing = refreshing,
        onRefresh = model::refresh,
        modifier = Modifier.safeDrawingPadding().fillMaxSize(),
    ) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp),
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
            Row(
                Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                lists.filter { showArchived || !it.archived() }.forEach { list ->
                    FilterChip(
                        selected = list.id == selected?.id,
                        onClick = { model.openList(list.id) },
                        label = { Text("${emoji(list.text("icon"))} ${list.text("name").orEmpty()}") },
                    )
                }
                if (lists.any { it.archived() }) {
                    TextButton(onClick = { showArchived = !showArchived }) { Text("Arquivadas") }
                }
                if (!child) TextButton(onClick = { editingList = "" }) { Text("Nova lista") }
            }
            if (selected != null) {
                if (!child) TextButton(onClick = { editingList = selected.id }) { Text("Editar lista") }
                selected.rejection?.let { Text(rejectionText(it), color = MaterialTheme.colorScheme.error) }
                val items = state.items.filter { it.text("list_id") == selected.id && it.id !in hidden }
                val shopping = selected.text("kind") == "shopping"
                val favorites = state.favorites.filter { shopping && it.text("list_id") == selected.id }
                val opened = Opened(selected.id, shopping, favorites, myPersonId)
                key(selected.id) {
                    Items(state, model, opened, items, showChecked) { showChecked = !showChecked }
                }
            }
            if (hidden.isNotEmpty()) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Pegos apagados.")
                    TextButton(onClick = model.clearing::undo) { Text("Desfazer") }
                }
            }
        }
    }

    suggested?.let { item ->
        val name = item.text("text").orEmpty()
        AlertDialog(
            onDismissRequest = model::dismissSuggestion,
            title = { Text("$name já foi 3 vezes") },
            text = { Text("Pôr em sempre compramos?") },
            confirmButton = {
                TextButton(onClick = {
                    model.addFavorite(item)
                    model.dismissSuggestion()
                }) { Text("Sim") }
            },
            dismissButton = { TextButton(onClick = model::dismissSuggestion) { Text("Agora não") } },
        )
    }

    editingList?.let { id ->
        val list = lists.find { it.id == id }
        // Apagada por outro enquanto era editada: fecha, em vez de virar "Nova lista".
        if (id.isNotEmpty() && list == null) {
            LaunchedEffect(id) { editingList = null }
        } else {
            ListEditor(list, lists, model) { editingList = null }
        }
    }
}

@Composable
private fun Items(
    state: HomeState,
    model: LarViewModel,
    opened: Opened,
    items: List<LocalRow>,
    showChecked: Boolean,
    toggleChecked: () -> Unit,
) {
    var text by rememberSaveable { mutableStateOf("") }
    var quantity by rememberSaveable { mutableStateOf("") }
    var duplicate by remember { mutableStateOf<Duplicate?>(null) }
    var editing by remember { mutableStateOf<LocalRow?>(null) }
    val open = orderOpen(items)
    val checked = orderChecked(items)
    val child = isChild(state.role)

    fun create(
        name: String,
        amount: String?,
    ) {
        val fields =
            mutableMapOf<String, JsonElement>(
                "list_id" to JsonPrimitive(opened.id),
                "text" to JsonPrimitive(name),
                "checked" to JsonPrimitive(false),
                "position" to JsonPrimitive(nextPosition(items)),
            )
        if (!amount.isNullOrBlank()) fields["quantity"] = JsonPrimitive(amount.trim())
        model.save(null, fields, LIST_ITEM)
    }

    fun add() {
        val typed = text.trim()
        if (typed.isEmpty()) return
        val same = findOpenDuplicate(items, typed)
        if (same != null) {
            duplicate = Duplicate(same, quantity.trim())
            return
        }
        create(typed, quantity)
        text = ""
        quantity = ""
    }

    // O teclado fica aberto para o próximo item.
    val done = KeyboardActions(onDone = { add() })
    val keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done)
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedTextField(
            value = text,
            onValueChange = { text = it.take(120) },
            label = { Text("Adicionar à lista") },
            singleLine = true,
            keyboardOptions = keyboard,
            keyboardActions = done,
            modifier = Modifier.weight(2f),
        )
        OutlinedTextField(
            value = quantity,
            onValueChange = { quantity = it.take(40) },
            label = { Text("Qtd.") },
            singleLine = true,
            keyboardOptions = keyboard,
            keyboardActions = done,
            modifier = Modifier.weight(1f),
        )
    }
    if (items.isEmpty()) Text("Lista vazia. O que está faltando em casa?")

    val move = { id: String, steps: Int ->
        val from = open.indexOfFirst { it.id == id }
        val to = (from + steps).coerceIn(0, open.lastIndex)
        if (from >= 0 && to != from) {
            model.save(id, mapOf("position" to JsonPrimitive(positionAt(open, id, to))), LIST_ITEM)
        }
    }
    open.forEach { item ->
        key(item.id) {
            // A ordem é dos adultos.
            val drag: ((Int) -> Unit)? = if (child) null else { steps -> move(item.id, steps) }
            ItemRow(state, model, opened, item, { editing = item }, drag)
        }
    }
    val missing = missingFavorites(opened.favorites, items)
    if (missing.isNotEmpty()) {
        Text("Sempre compramos", style = MaterialTheme.typography.titleSmall)
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            missing.forEach { favorite ->
                val name = favorite.text("text").orEmpty()
                AssistChip(
                    onClick = { create(name, favorite.text("quantity")) },
                    label = { Text("+ $name") },
                )
            }
        }
    }
    if (checked.isNotEmpty()) {
        if (open.isEmpty()) Text("Pegou tudo.")
        Row(verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = toggleChecked) {
                Text("${if (showChecked) "▾" else "▸"} Pegos (${checked.size})")
            }
            if (!child) {
                TextButton(onClick = { model.clearing.clear(checked.map { it.id }) }) { Text("Limpar pegos") }
            }
        }
        if (showChecked) {
            checked.forEach { item ->
                key(item.id) { ItemRow(state, model, opened, item, { editing = item }, null) }
            }
        }
    }

    duplicate?.let { found ->
        // A criança não muda a quantidade do item de outra pessoa.
        val canSum = canEditItem(found.item, state.role, opened.myPersonId)
        val sum = {
            val total = sumQuantity(found.item.text("quantity"), found.quantity)
            model.save(found.item.id, mapOf("quantity" to JsonPrimitive(total)), LIST_ITEM)
            duplicate = null
            text = ""
            quantity = ""
        }
        AlertDialog(
            onDismissRequest = { duplicate = null },
            title = { Text("${found.item.text("text").orEmpty()} já está na lista") },
            text = { if (canSum) Text("Somar a quantidade?") },
            confirmButton = {
                if (canSum) {
                    TextButton(onClick = sum) { Text("Somar") }
                } else {
                    TextButton(onClick = { duplicate = null }) { Text("Entendi") }
                }
            },
            dismissButton = {
                if (canSum) TextButton(onClick = { duplicate = null }) { Text("Deixar como está") }
            },
        )
    }
    editing?.let { item -> ItemEditor(item, model) { editing = null } }
}

/** `move` nulo: sem alça de arrastar (os pegos têm a ordem da marcação). */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun ItemRow(
    state: HomeState,
    model: LarViewModel,
    opened: Opened,
    item: LocalRow,
    edit: () -> Unit,
    move: ((Int) -> Unit)?,
) {
    val haptic = LocalHapticFeedback.current
    var menu by remember { mutableStateOf(false) }
    var dragged by remember { mutableFloatStateOf(0f) }
    var height by remember { mutableIntStateOf(1) }
    val currentMove by rememberUpdatedState(move)
    val done = item.checked()
    val child = isChild(state.role)
    val editable = canEditItem(item, state.role, opened.myPersonId)
    val favorite = favoriteOf(opened.favorites, item.text("text").orEmpty())
    val requester =
        requestedBy(item, state.role, opened.myPersonId)?.let { id -> state.people.find { it.id == id } }
    val toggle = {
        if (!child) {
            haptic.performHapticFeedback(HapticFeedbackType.LongPress)
            model.mark(item, opened.shopping)
        }
    }
    val by =
        item.text("checked_by")?.let { userId ->
            val person = state.users.find { it.id == userId }?.text("person_id")
            state.people.find { it.id == person }?.let(::shownName)
        }
    Box(Modifier.onSizeChanged { height = it.height }.graphicsLayer { translationY = dragged }) {
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
                .combinedClickable(onClick = toggle, onLongClick = { if (editable) menu = true }),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Checkbox(checked = done, onCheckedChange = { toggle() }, enabled = !child)
            Column(Modifier.weight(1f)) {
                Text(
                    listOfNotNull(item.text("text"), item.text("quantity")).joinToString(" · "),
                    textDecoration = if (done) TextDecoration.LineThrough else null,
                )
                if (by != null) Text(by, style = MaterialTheme.typography.bodySmall)
                requester?.let { person ->
                    val name = shownName(person)
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Avatar(person.text("color"), name.take(1).uppercase(), person.text(PHOTO), 24.dp)
                        Text("pedido por $name", style = MaterialTheme.typography.bodySmall)
                    }
                }
                item.rejection?.let { Text(rejectionText(it), color = MaterialTheme.colorScheme.error) }
            }
            if (move != null) {
                Text(
                    "≡",
                    style = MaterialTheme.typography.headlineSmall,
                    modifier =
                        Modifier
                            .semantics { contentDescription = "Arrastar para mudar a ordem" }
                            .pointerInput(item.id) {
                                detectDragGestures(
                                    onDrag = { change, amount ->
                                        change.consume()
                                        dragged += amount.y
                                    },
                                    onDragEnd = {
                                        currentMove?.invoke((dragged / height).roundToInt())
                                        dragged = 0f
                                    },
                                    onDragCancel = { dragged = 0f },
                                )
                            }.padding(12.dp),
                )
            }
        }
        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
            DropdownMenuItem(
                text = { Text("Editar") },
                onClick = {
                    menu = false
                    edit()
                },
            )
            if (opened.shopping && !child) {
                DropdownMenuItem(
                    text = {
                        Text(if (favorite == null) "Pôr em sempre compramos" else "Tirar de sempre compramos")
                    },
                    onClick = {
                        menu = false
                        if (favorite == null) model.addFavorite(item) else model.delete(LIST_FAVORITE, favorite.id)
                    },
                )
            }
            DropdownMenuItem(
                text = { Text("Apagar") },
                onClick = {
                    menu = false
                    model.delete(LIST_ITEM, item.id)
                },
            )
        }
    }
}

@Composable
private fun ItemEditor(
    item: LocalRow,
    model: LarViewModel,
    close: () -> Unit,
) {
    var text by remember(item.id) { mutableStateOf(item.text("text").orEmpty()) }
    var quantity by remember(item.id) { mutableStateOf(item.text("quantity").orEmpty()) }
    AlertDialog(
        onDismissRequest = close,
        title = { Text("Editar item") },
        text = {
            Column {
                OutlinedTextField(text, { text = it.take(120) }, label = { Text("Item") }, singleLine = true)
                OutlinedTextField(
                    quantity,
                    { quantity = it.take(40) },
                    label = { Text("Quantidade") },
                    singleLine = true,
                )
            }
        },
        confirmButton = {
            TextButton(
                enabled = text.isNotBlank(),
                onClick = {
                    // Só o que mudou, para não passar por cima do que outro mudou em outro campo.
                    val fields = mutableMapOf<String, JsonElement>()
                    if (text.trim() != item.text("text")) fields["text"] = JsonPrimitive(text.trim())
                    if (quantity.trim() != item.text("quantity").orEmpty()) {
                        fields["quantity"] =
                            if (quantity.isBlank()) JsonNull else JsonPrimitive(quantity.trim())
                    }
                    if (fields.isNotEmpty()) model.save(item.id, fields, LIST_ITEM)
                    close()
                },
            ) { Text("Salvar") }
        },
        dismissButton = { TextButton(onClick = close) { Text("Cancelar") } },
    )
}

@Composable
private fun ListEditor(
    list: LocalRow?,
    lists: List<LocalRow>,
    model: LarViewModel,
    close: () -> Unit,
) {
    val active = lists.filterNot { it.archived() }
    // Como a lista estava ao abrir: só o que a pessoa mudar é gravado.
    val opened = remember(list?.id) { list }
    var name by remember(list?.id) { mutableStateOf(list?.text("name").orEmpty()) }
    var icon by remember(list?.id) { mutableStateOf(list?.text("icon") ?: "list") }
    var kind by remember(list?.id) { mutableStateOf("shopping") }
    var confirming by remember { mutableStateOf(false) }

    if (confirming && list != null) {
        AlertDialog(
            onDismissRequest = { confirming = false },
            title = { Text("Apagar a lista ${list.text("name").orEmpty()}?") },
            text = { Text("Os itens dela são apagados junto.") },
            confirmButton = {
                TextButton(onClick = {
                    model.delete(LIST, list.id)
                    close()
                }) { Text("Apagar") }
            },
            dismissButton = { TextButton(onClick = { confirming = false }) { Text("Cancelar") } },
        )
        return
    }

    /** Troca a ordem com a vizinha. */
    fun swap(step: Int) {
        val index = active.indexOfFirst { it.id == list?.id }
        val other = active.getOrNull(index + step)
        if (list == null || index < 0 || other == null) return
        // Empate (duas criadas sem rede): passa para o outro lado da vizinha.
        val target = if (other.position() == list.position()) other.position() + step * 0.5 else other.position()
        model.save(list.id, mapOf("position" to JsonPrimitive(target)), LIST)
        model.save(other.id, mapOf("position" to JsonPrimitive(list.position())), LIST)
        close()
    }

    AlertDialog(
        onDismissRequest = close,
        title = { Text(if (list == null) "Nova lista" else "Editar lista") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                OutlinedTextField(name, { name = it.take(60) }, label = { Text("Nome") }, singleLine = true)
                Row(Modifier.horizontalScroll(rememberScrollState())) {
                    ICONS.forEach { (value, shown) ->
                        FilterChip(
                            selected = icon == value,
                            onClick = { icon = value },
                            label = { Text(shown.first) },
                            modifier = Modifier.semantics { contentDescription = shown.second },
                        )
                    }
                }
                if (list == null) {
                    // O tipo não muda depois.
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(kind == "shopping", { kind = "shopping" }, { Text("Compras") })
                        FilterChip(kind == "other", { kind = "other" }, { Text("Outra") })
                    }
                } else {
                    if (!list.archived()) {
                        Text("Mover para a esquerda", Modifier.clickable { swap(-1) }.padding(vertical = 12.dp))
                        Text("Mover para a direita", Modifier.clickable { swap(1) }.padding(vertical = 12.dp))
                    }
                    Text(
                        if (list.archived()) "Desarquivar" else "Arquivar",
                        Modifier
                            .clickable {
                                model.save(list.id, mapOf("archived" to JsonPrimitive(!list.archived())), LIST)
                                close()
                            }.padding(vertical = 12.dp),
                    )
                    Text(
                        "Apagar lista",
                        Modifier.clickable { confirming = true }.padding(vertical = 12.dp),
                        color = MaterialTheme.colorScheme.error,
                    )
                }
            }
        },
        confirmButton = {
            TextButton(
                enabled = name.isNotBlank(),
                onClick = {
                    val fields = mutableMapOf<String, JsonElement>()
                    if (name.trim() != opened?.text("name")) fields["name"] = JsonPrimitive(name.trim())
                    if (icon != opened?.text("icon")) fields["icon"] = JsonPrimitive(icon)
                    if (list == null) {
                        fields["kind"] = JsonPrimitive(kind)
                        // Conta as arquivadas, para não empatar quando uma voltar.
                        fields["position"] = JsonPrimitive(nextPosition(lists))
                        fields["archived"] = JsonPrimitive(false)
                    }
                    if (fields.isNotEmpty()) model.save(list?.id, fields, LIST)
                    close()
                },
            ) { Text("Salvar") }
        },
        dismissButton = { TextButton(onClick = close) { Text("Cancelar") } },
    )
}
