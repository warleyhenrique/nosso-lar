package lar.app.ui

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import lar.app.HomeState
import lar.app.LarViewModel
import lar.app.R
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
import lar.app.ui.kit.ChipButton
import lar.app.ui.kit.ConfirmDialog
import lar.app.ui.kit.EmptyState
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonSize
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.kit.LarCard
import lar.app.ui.kit.LarCheckbox
import lar.app.ui.kit.LarDialog
import lar.app.ui.kit.LarIconButton
import lar.app.ui.kit.LarIconTone
import lar.app.ui.kit.LarSnackbar
import lar.app.ui.kit.LarTextField
import lar.app.ui.kit.ListRow
import lar.app.ui.kit.ListTab
import lar.app.ui.kit.LocalCardInset
import lar.app.ui.kit.Notice
import lar.app.ui.kit.NoticeTone
import lar.app.ui.kit.ghostEdge
import lar.app.ui.kit.heading
import lar.app.ui.kit.rememberDiscard
import lar.app.ui.theme.LarIcon
import lar.app.ui.theme.LarTheme
import kotlin.math.roundToInt

private val ICONS =
    linkedMapOf(
        "cart" to "Compras",
        "pill" to "Farmácia",
        "gift" to "Presentes",
        "suitcase" to "Viagem",
        "home" to "Casa",
        "list" to "Lista",
    )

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

/** O que a tela de Listas pede a quem a usa. Assim ela se desenha num teste, sem o `LarViewModel`. */
internal class ListActions(
    val refresh: () -> Unit,
    val dismissNotice: () -> Unit,
    val openList: (String) -> Unit,
    val save: (String?, Map<String, JsonElement>, String) -> Unit,
    val delete: (String, String) -> Unit,
    val mark: (LocalRow, Boolean) -> Unit,
    val addFavorite: (LocalRow) -> Unit,
    val dismissSuggestion: () -> Unit,
    val clearChecked: (List<String>) -> Unit,
    val undoClear: () -> Unit,
)

@Composable
internal fun ListsScreen(
    state: HomeState,
    refreshing: Boolean,
    model: LarViewModel,
) {
    val hidden by model.clearing.hidden.collectAsStateWithLifecycle()
    val suggested by model.suggested.collectAsStateWithLifecycle()
    val actions =
        remember(model) {
            ListActions(
                refresh = model::refresh,
                dismissNotice = model::dismissNotice,
                openList = model::openList,
                save = model::save,
                delete = model::delete,
                mark = model::mark,
                addFavorite = model::addFavorite,
                dismissSuggestion = model::dismissSuggestion,
                clearChecked = model.clearing::clear,
                undoClear = model.clearing::undo,
            )
        }
    ListsContent(state, refreshing, hidden, suggested, actions)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ListsContent(
    state: HomeState,
    refreshing: Boolean,
    hidden: Set<String>,
    suggested: LocalRow?,
    actions: ListActions,
) {
    var showArchived by rememberSaveable { mutableStateOf(false) }
    var showChecked by rememberSaveable { mutableStateOf(false) }
    // Nulo: nenhum formulário. Vazio: lista nova.
    var editingList by rememberSaveable { mutableStateOf<String?>(null) }
    val lists = orderLists(state.lists)
    val active = lists.filterNot { it.archived() }
    val selected = lists.find { it.id == state.lastList } ?: active.firstOrNull()
    // A criança não mexe nas listas: só pede itens.
    val child = isChild(state.role)
    val myPersonId = state.users.find { it.id == state.userId }?.text("person_id")

    val items = state.items.filter { it.text("list_id") == selected?.id && it.id !in hidden }

    PullToRefreshBox(
        isRefreshing = refreshing,
        onRefresh = actions.refresh,
        modifier = Modifier.safeDrawingPadding().fillMaxSize(),
    ) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(LarTheme.spacing.md),
            verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.md),
        ) {
            Header(
                title = selected?.text("name") ?: "Listas",
                summary =
                    items.takeIf { it.isNotEmpty() }?.let {
                        listSummary(orderOpen(it).size, orderChecked(it).size)
                    },
                newList = if (child) null else ({ editingList = "" }),
                editList = if (child || selected == null) null else ({ editingList = selected.id }),
            )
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
            Row(
                Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                lists.filter { showArchived || !it.archived() }.forEach { list ->
                    ListTab(
                        text = list.text("name").orEmpty(),
                        selected = list.id == selected?.id,
                        onClick = { actions.openList(list.id) },
                        symbol = listSymbol(list.text("icon")),
                    )
                }
                if (lists.any { it.archived() }) {
                    ListTab("Arquivadas", selected = showArchived, onClick = { showArchived = !showArchived })
                }
            }
            if (selected != null) {
                selected.rejection?.let { Rejection(it) }
                val shopping = selected.text("kind") == "shopping"
                val favorites = state.favorites.filter { shopping && it.text("list_id") == selected.id }
                val opened = Opened(selected.id, shopping, favorites, myPersonId)
                key(selected.id) {
                    Items(state, actions, opened, items, showChecked) { showChecked = !showChecked }
                }
            }
            // Espaço para o aviso de baixo não cobrir o fim da lista.
            if (hidden.isNotEmpty()) Spacer(Modifier.height(64.dp))
        }
        if (hidden.isNotEmpty()) {
            LarSnackbar(
                message = "Pegos apagados.",
                action = "Desfazer",
                onAction = actions.undoClear,
                modifier = Modifier.align(Alignment.BottomCenter).padding(LarTheme.spacing.md),
            )
        }
    }

    suggested?.let { item ->
        val name = item.text("text").orEmpty()
        LarDialog(
            title = "$name já foi 3 vezes",
            onDismiss = actions.dismissSuggestion,
            confirm = {
                LarButton("Sim", {
                    actions.addFavorite(item)
                    actions.dismissSuggestion()
                })
            },
            dismiss = { LarButton("Agora não", actions.dismissSuggestion, variant = LarButtonVariant.Ghost) },
        ) { Text("Pôr em sempre compramos?") }
    }

    editingList?.let { id ->
        val list = lists.find { it.id == id }
        // Apagada por outro enquanto era editada: fecha, em vez de virar "Nova lista".
        if (id.isNotEmpty() && list == null) {
            LaunchedEffect(id) { editingList = null }
        } else {
            ListEditor(list, lists, actions) { editingList = null }
        }
    }
}

@Composable
private fun Header(
    title: String,
    summary: String?,
    newList: (() -> Unit)?,
    editList: (() -> Unit)?,
) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(title, Modifier.heading(), style = MaterialTheme.typography.headlineLarge)
            if (summary != null) {
                Text(
                    summary,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        if (newList != null) LarIconButton(R.drawable.ms_add, "Nova lista", newList)
        if (editList != null) LarIconButton(R.drawable.ms_edit, "Editar lista", editList)
    }
}

@Composable
internal fun Rejection(reason: String) {
    Row(
        horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.xs),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val color = MaterialTheme.colorScheme.error
        LarIcon(R.drawable.ms_warning, null, Modifier.size(16.dp), color)
        Text(rejectionText(reason), style = MaterialTheme.typography.bodySmall, color = color)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Items(
    state: HomeState,
    actions: ListActions,
    opened: Opened,
    items: List<LocalRow>,
    showChecked: Boolean,
    toggleChecked: () -> Unit,
) {
    var text by rememberSaveable { mutableStateOf("") }
    var quantity by rememberSaveable { mutableStateOf("") }
    var duplicate by remember { mutableStateOf<Duplicate?>(null) }
    // Só o id: a janela continua depois de girar a tela.
    var editing by rememberSaveable { mutableStateOf<String?>(null) }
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
        actions.save(null, fields, LIST_ITEM)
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
    Row(
        horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        LarTextField(
            value = text,
            onValueChange = { text = it.take(120) },
            label = "Adicionar à lista",
            modifier = Modifier.weight(2f),
            keyboardOptions = keyboard,
            keyboardActions = done,
        )
        LarTextField(
            value = quantity,
            onValueChange = { quantity = it.take(40) },
            label = "Qtd.",
            modifier = Modifier.weight(1f),
            keyboardOptions = keyboard,
            keyboardActions = done,
        )
        // O rótulo do campo ocupa 8 dp em cima: o botão desce o mesmo para alinhar.
        LarIconButton(
            R.drawable.ms_add,
            "Adicionar",
            { add() },
            Modifier.padding(top = LarTheme.spacing.sm),
            tone = LarIconTone.Primary,
        )
    }
    if (items.isEmpty()) {
        EmptyState(R.drawable.ms_checklist, "Lista vazia", "O que está faltando em casa?")
    }

    val move = { id: String, steps: Int ->
        val from = open.indexOfFirst { it.id == id }
        val to = (from + steps).coerceIn(0, open.lastIndex)
        if (from >= 0 && to != from) {
            actions.save(id, mapOf("position" to JsonPrimitive(positionAt(open, id, to))), LIST_ITEM)
        }
    }
    if (open.isNotEmpty()) {
        LarCard {
            open.forEachIndexed { index, item ->
                key(item.id) {
                    // A ordem é dos adultos.
                    val drag: ((Int) -> Unit)? = if (child) null else { steps -> move(item.id, steps) }
                    ItemRow(state, actions, opened, item, { editing = item.id }, drag, index < open.lastIndex)
                }
            }
        }
    }
    val missing = missingFavorites(opened.favorites, items)
    if (missing.isNotEmpty()) {
        Column(verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            Text("Sempre compramos", style = MaterialTheme.typography.labelLarge)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
                missing.forEach { favorite ->
                    val name = favorite.text("text").orEmpty()
                    val amount = favorite.text("quantity")
                    ChipButton(
                        listOfNotNull(name, amount).joinToString(" "),
                        { create(name, amount) },
                    )
                }
            }
        }
    }
    if (checked.isNotEmpty()) {
        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = MaterialTheme.shapes.extraLarge,
            color = MaterialTheme.colorScheme.surfaceContainerLow,
        ) {
            // As linhas dos pegos alinham com as da lista de cima, como num cartão.
            CompositionLocalProvider(LocalCardInset provides LarTheme.spacing.md) {
                Column(Modifier.padding(vertical = LarTheme.spacing.md)) {
                    val side = Modifier.padding(horizontal = LarTheme.spacing.md)
                    if (open.isEmpty()) Text("Pegou tudo.", side, style = MaterialTheme.typography.titleMedium)
                    Row(side, verticalAlignment = Alignment.CenterVertically) {
                        Row(
                            Modifier
                                .weight(1f)
                                .heightIn(min = 48.dp)
                                .clickable(role = Role.Button, onClick = toggleChecked)
                                .semantics { stateDescription = if (showChecked) "Aberto" else "Fechado" },
                            horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.xs),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(pickedTitle(checked.size), style = MaterialTheme.typography.labelLarge)
                            LarIcon(R.drawable.ms_chevron_right, null, Modifier.rotate(if (showChecked) 90f else 0f))
                        }
                        if (!child) {
                            LarButton(
                                "Limpar pegos",
                                { actions.clearChecked(checked.map { it.id }) },
                                Modifier.ghostEdge(atEnd = true),
                                variant = LarButtonVariant.Ghost,
                                size = LarButtonSize.Sm,
                            )
                        }
                    }
                    if (showChecked) {
                        checked.forEachIndexed { index, item ->
                            key(item.id) {
                                ItemRow(
                                    state,
                                    actions,
                                    opened,
                                    item,
                                    { editing = item.id },
                                    null,
                                    index < checked.lastIndex,
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    duplicate?.let { found ->
        // A criança não muda a quantidade do item de outra pessoa.
        val canSum = canEditItem(found.item, state.role, opened.myPersonId)
        val sum = {
            val total = sumQuantity(found.item.text("quantity"), found.quantity)
            actions.save(found.item.id, mapOf("quantity" to JsonPrimitive(total)), LIST_ITEM)
            duplicate = null
            text = ""
            quantity = ""
        }
        LarDialog(
            title = "${found.item.text("text").orEmpty()} já está na lista",
            onDismiss = { duplicate = null },
            confirm = {
                if (canSum) {
                    LarButton("Somar", sum)
                } else {
                    LarButton("Entendi", { duplicate = null })
                }
            },
            dismiss = {
                if (canSum) {
                    LarButton("Deixar como está", { duplicate = null }, variant = LarButtonVariant.Ghost)
                }
            },
        ) { if (canSum) Text("Somar a quantidade?") }
    }
    // Apagado por outro enquanto era editado, a janela fecha.
    items.find { it.id == editing }?.let { item -> ItemEditor(item, actions) { editing = null } }
}

/** `move` nulo: sem alça de arrastar (os pegos têm a ordem da marcação). */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun ItemRow(
    state: HomeState,
    actions: ListActions,
    opened: Opened,
    item: LocalRow,
    edit: () -> Unit,
    move: ((Int) -> Unit)?,
    divider: Boolean,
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
            actions.mark(item, opened.shopping)
        }
    }
    val by =
        item.text("checked_by")?.let { userId ->
            val person = state.users.find { it.id == userId }?.text("person_id")
            state.people.find { it.id == person }?.let(::shownName)
        }
    val asked = requester?.let(::shownName)
    // O que o toque longo e a alça de arrastar fazem, para quem usa o TalkBack.
    val rowActions =
        buildList<CustomAccessibilityAction> {
            fun action(
                label: String,
                run: () -> Unit,
            ) = add(
                CustomAccessibilityAction(label) {
                    run()
                    true
                },
            )
            if (editable) {
                action("Editar", edit)
                action("Apagar") { actions.delete(LIST_ITEM, item.id) }
            }
            if (opened.shopping && !child) {
                if (favorite == null) {
                    action("Pôr em sempre compramos") { actions.addFavorite(item) }
                } else {
                    action("Tirar de sempre compramos") { actions.delete(LIST_FAVORITE, favorite.id) }
                }
            }
            move?.let { go ->
                action("Subir") { go(-1) }
                action("Descer") { go(1) }
            }
        }
    // A linha arrastada passa por cima das outras, com fundo próprio.
    val lifted by remember { derivedStateOf { dragged != 0f } }
    val surface = MaterialTheme.colorScheme.surfaceBright
    Box(
        Modifier
            .onSizeChanged { height = it.height }
            .zIndex(if (lifted) 1f else 0f)
            .graphicsLayer { translationY = dragged }
            .then(if (lifted) Modifier.background(surface) else Modifier),
    ) {
        Column {
            ListRow(
                title = item.text("text").orEmpty(),
                modifier =
                    Modifier
                        .combinedClickable(
                            role = Role.Checkbox,
                            onLongClickLabel = if (editable) "Mais opções" else null,
                            onClick = toggle,
                            onLongClick = if (editable) ({ menu = true }) else null,
                        ).semantics {
                            toggleableState = ToggleableState(done)
                            if (child) disabled()
                            // Sem toque longo nem arrastar: o TalkBack acha o resto nas ações da linha.
                            customActions = rowActions
                        },
                support = itemSupport(item.text("quantity"), by, asked),
                done = done,
                control = true,
                leading = { LarCheckbox(done, null, enabled = !child) },
                extra = { item.rejection?.let { Rejection(it) } },
            ) {
                if (requester != null && asked != null) {
                    Avatar(requester.text("color"), asked.take(1).uppercase(), requester.text(PHOTO), 32.dp)
                }
                // Só mostra: o favorito se cria e se tira pelo toque longo.
                if (favorite != null) {
                    LarIcon(
                        R.drawable.ms_star_fill,
                        "Favorito",
                        Modifier.size(20.dp),
                        MaterialTheme.colorScheme.secondary,
                    )
                }
                if (move != null) {
                    Box(
                        Modifier
                            .size(48.dp)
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
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        LarIcon(
                            R.drawable.ms_drag_indicator,
                            null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
            if (divider) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f))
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
                        if (favorite == null) actions.addFavorite(item) else actions.delete(LIST_FAVORITE, favorite.id)
                    },
                )
            }
            DropdownMenuItem(
                text = { Text("Apagar", color = MaterialTheme.colorScheme.error) },
                onClick = {
                    menu = false
                    actions.delete(LIST_ITEM, item.id)
                },
            )
        }
    }
}

@Composable
private fun ItemEditor(
    item: LocalRow,
    actions: ListActions,
    close: () -> Unit,
) {
    // Como estava ao abrir: só o que a pessoa mudar é gravado.
    val textBefore = rememberSaveable(item.id) { item.text("text").orEmpty() }
    val quantityBefore = rememberSaveable(item.id) { item.text("quantity").orEmpty() }
    var text by rememberSaveable(item.id) { mutableStateOf(textBefore) }
    var quantity by rememberSaveable(item.id) { mutableStateOf(quantityBefore) }
    val discard = rememberDiscard(listOf(text, quantity), close = close)
    if (discard.asking) return
    LarDialog(
        title = "Editar item",
        onDismiss = discard.leave,
        confirm = {
            LarButton(
                "Salvar",
                {
                    // Só o que mudou, para não passar por cima do que outro mudou em outro campo.
                    val fields = mutableMapOf<String, JsonElement>()
                    if (text.trim() != textBefore) fields["text"] = JsonPrimitive(text.trim())
                    if (quantity.trim() != quantityBefore) {
                        fields["quantity"] =
                            if (quantity.isBlank()) JsonNull else JsonPrimitive(quantity.trim())
                    }
                    if (fields.isNotEmpty()) actions.save(item.id, fields, LIST_ITEM)
                    close()
                },
                enabled = text.isNotBlank(),
            )
        },
        dismiss = { LarButton("Cancelar", discard.leave, variant = LarButtonVariant.Ghost) },
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            LarTextField(text, { text = it.take(120) }, "Item")
            LarTextField(quantity, { quantity = it.take(40) }, "Quantidade")
        }
    }
}

@Composable
private fun ListEditor(
    list: LocalRow?,
    lists: List<LocalRow>,
    actions: ListActions,
    close: () -> Unit,
) {
    val active = lists.filterNot { it.archived() }
    // Como a lista estava ao abrir: só o que a pessoa mudar é gravado.
    val nameBefore = rememberSaveable(list?.id) { list?.text("name").orEmpty() }
    val iconBefore = rememberSaveable(list?.id) { list?.text("icon").orEmpty() }
    var name by rememberSaveable(list?.id) { mutableStateOf(nameBefore) }
    var icon by rememberSaveable(list?.id) { mutableStateOf(iconBefore.ifEmpty { "list" }) }
    var kind by rememberSaveable(list?.id) { mutableStateOf("shopping") }
    var confirming by remember { mutableStateOf(false) }
    val discard = rememberDiscard(listOf(name, icon, kind), close = close)
    if (discard.asking) return

    if (confirming && list != null) {
        ConfirmDialog(
            title = "Apagar a lista ${list.text("name").orEmpty()}?",
            text = "Os itens dela são apagados junto.",
            action = "Apagar",
            onConfirm = {
                actions.delete(LIST, list.id)
                close()
            },
            onDismiss = { confirming = false },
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
        actions.save(list.id, mapOf("position" to JsonPrimitive(target)), LIST)
        actions.save(other.id, mapOf("position" to JsonPrimitive(list.position())), LIST)
        // A ordem já foi gravada; o nome ou o ícone mudado ainda pede a pergunta.
        discard.leave()
    }

    LarDialog(
        title = if (list == null) "Nova lista" else "Editar lista",
        onDismiss = discard.leave,
        confirm = {
            LarButton(
                "Salvar",
                {
                    val fields = mutableMapOf<String, JsonElement>()
                    if (name.trim() != nameBefore) fields["name"] = JsonPrimitive(name.trim())
                    if (icon != iconBefore) fields["icon"] = JsonPrimitive(icon)
                    if (list == null) {
                        fields["kind"] = JsonPrimitive(kind)
                        // Conta as arquivadas, para não empatar quando uma voltar.
                        fields["position"] = JsonPrimitive(nextPosition(lists))
                        fields["archived"] = JsonPrimitive(false)
                    }
                    if (fields.isNotEmpty()) actions.save(list?.id, fields, LIST)
                    close()
                },
                enabled = name.isNotBlank(),
            )
        },
        dismiss = { LarButton("Cancelar", discard.leave, variant = LarButtonVariant.Ghost) },
        delete =
            if (list == null) {
                null
            } else {
                { LarButton("Apagar lista", { confirming = true }, variant = LarButtonVariant.Danger) }
            },
    ) {
        Column(
            Modifier.verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
        ) {
            LarTextField(name, { name = it.take(60) }, "Nome")
            Row(
                Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
            ) {
                ICONS.forEach { (value, label) ->
                    FilterChip(
                        selected = icon == value,
                        onClick = { icon = value },
                        label = { LarIcon(listSymbol(value), label) },
                    )
                }
            }
            if (list == null) {
                // O tipo não muda depois.
                Row(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
                    FilterChip(kind == "shopping", { kind = "shopping" }, { Text("Compras") })
                    FilterChip(kind == "other", { kind = "other" }, { Text("Outra") })
                }
            } else {
                if (!list.archived()) {
                    LarButton("Mover para a esquerda", { swap(-1) }, variant = LarButtonVariant.Ghost)
                    LarButton("Mover para a direita", { swap(1) }, variant = LarButtonVariant.Ghost)
                }
                LarButton(
                    if (list.archived()) "Desarquivar" else "Arquivar",
                    {
                        actions.save(list.id, mapOf("archived" to JsonPrimitive(!list.archived())), LIST)
                        close()
                    },
                    variant = LarButtonVariant.Ghost,
                )
            }
        }
    }
}
