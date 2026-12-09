package lar.app.ui

import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.PersistableBundle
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonElement
import lar.app.HomeState
import lar.app.LarViewModel
import lar.app.R
import lar.app.agenda.fullDate
import lar.app.documents.ExpiryTone
import lar.app.documents.PickedFile
import lar.app.documents.byPerson
import lar.app.documents.documentName
import lar.app.documents.documentPeople
import lar.app.documents.expiresOn
import lar.app.documents.expiring
import lar.app.documents.expiryOf
import lar.app.documents.filesOf
import lar.app.documents.matches
import lar.app.documents.noticeOf
import lar.app.documents.peopleText
import lar.app.documents.seesAccessLog
import lar.app.documents.shortNumber
import lar.app.documents.typeName
import lar.app.files.AccessEntry
import lar.app.files.FileOps
import lar.app.files.FileProblem
import lar.app.files.Loaded
import lar.app.files.NOT_ACCEPTED
import lar.app.files.PHOTO
import lar.app.lists.isChild
import lar.app.people.ids
import lar.app.people.shownName
import lar.app.sync.DOCUMENT
import lar.app.sync.LocalRow
import lar.app.ui.kit.Badge
import lar.app.ui.kit.ConfirmDialog
import lar.app.ui.kit.EmptyState
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonSize
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.kit.LarCard
import lar.app.ui.kit.LarFilterChip
import lar.app.ui.kit.LarIconButton
import lar.app.ui.kit.LarTextField
import lar.app.ui.kit.ListRow
import lar.app.ui.kit.ghostEdge
import lar.app.ui.kit.heading
import lar.app.ui.theme.LarIcon
import lar.app.ui.theme.LarTheme
import java.time.LocalDate

// Documentos (docs/modulos/documentos.md). Sem tela no Stitch: só componentes do kit.

/**
 * Liga e desliga o bloqueio de captura de tela (docs/06-seguranca.md). Quem liga de verdade é a
 * `MainActivity`; nos testes fica sem efeito, para as imagens das telas saírem.
 */
val LocalScreenGuard = staticCompositionLocalOf<(Boolean) -> Unit> { {} }

@Composable
internal fun GuardScreen() {
    val guard = LocalScreenGuard.current
    DisposableEffect(guard) {
        guard(true)
        onDispose { guard(false) }
    }
}

/** O que a tela pede a quem a usa. Assim ela se desenha num teste, sem o `LarViewModel`. */
internal class DocumentActions(
    val refresh: () -> Unit = {},
    val dismissNotice: () -> Unit = {},
    val save: (String?, Map<String, JsonElement>, String) -> Unit = { _, _, _ -> },
    val delete: (String, String) -> Unit = { _, _ -> },
    /** Lê o que foi escolhido e guarda cifrado. Lança `FileProblem`. */
    val pick: suspend (Uri, Boolean) -> PickedFile = { _, _ -> throw FileProblem(NOT_ACCEPTED) },
    /** Documento novo, com o id já escolhido, e os arquivos dele. */
    val create: (String, Map<String, JsonElement>, List<PickedFile>) -> Unit = { _, _, _ -> },
    val attach: (String, List<PickedFile>) -> Unit = { _, _ -> },
    /** Arquivo de consulta ou exame: o tipo do dono, o id dele e os arquivos. */
    val attachOwned: (String, String, List<PickedFile>) -> Unit = { _, _, _ -> },
    val replace: (String, PickedFile) -> Unit = { _, _ -> },
    val keepOffline: (String, Boolean) -> Unit = { _, _ -> },
    val thumb: suspend (LocalRow, Boolean) -> ImageBitmap? = { _, _ -> null },
    val load: suspend (LocalRow, Boolean, Boolean) -> Loaded = { _, _, _ -> Loaded.Offline },
    val share: suspend (Loaded.Ready) -> Boolean = { false },
    val closeFile: () -> Unit = {},
    val accessLog: suspend (String) -> List<AccessEntry>? = { null },
)

@Composable
internal fun DocumentsScreen(
    state: HomeState,
    refreshing: Boolean,
    model: LarViewModel,
    jumpTo: String?,
    jumped: () -> Unit,
    /** O Hoje pediu um formulário novo; `started` avisa que já abriu. */
    startNew: Boolean = false,
    started: () -> Unit = {},
) {
    val context = LocalContext.current
    val actions =
        remember(model, context) {
            val app = context.applicationContext
            DocumentActions(
                refresh = model::refresh,
                dismissNotice = model::dismissNotice,
                save = model::save,
                delete = model::delete,
                pick = model::pickFile,
                create = model::createDocument,
                attach = model::attachFiles,
                attachOwned = model::attachFilesTo,
                replace = model::replaceFile,
                keepOffline = model::keepOffline,
                thumb = { row, previous -> FileOps.thumb(app, row, previous)?.asImageBitmap() },
                load = { row, previous, log -> FileOps.load(app, row, previous, log) },
                share = { FileOps.share(context, it) },
                closeFile = { FileOps.dropShared(app, everything = true) },
                accessLog = { FileOps.accessLog(app, it) },
            )
        }
    DocumentsContent(state, refreshing, LocalDate.now(), actions, jumpTo, jumped, startNew, started)
}

@Composable
internal fun DocumentsContent(
    state: HomeState,
    refreshing: Boolean,
    today: LocalDate,
    actions: DocumentActions,
    jumpTo: String? = null,
    jumped: () -> Unit = {},
    startNew: Boolean = false,
    started: () -> Unit = {},
) {
    // A criança não vê documentos, nem os que o celular ainda guardava.
    if (isChild(state.role)) {
        EmptyState(R.drawable.ms_lock, "Documentos são só dos adultos.", "")
        return
    }
    GuardScreen()
    var person by rememberSaveable { mutableStateOf<String?>(null) }
    var query by rememberSaveable { mutableStateOf("") }
    var opened by rememberSaveable { mutableStateOf<String?>(null) }
    // Nulo: não está no formulário. Vazio: documento novo.
    var editing by rememberSaveable { mutableStateOf<String?>(null) }
    var types by rememberSaveable { mutableStateOf(false) }
    // O arquivo aberto: o anexo, e se é a versão anterior.
    var viewing by rememberSaveable { mutableStateOf<String?>(null) }
    var previous by rememberSaveable { mutableStateOf(false) }
    var logged by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(jumpTo) {
        if (jumpTo != null) {
            // Um formulário aberto continua como estava: o documento aparece quando ele fechar.
            opened = jumpTo
            viewing = null
            jumped()
        }
    }

    LaunchedEffect(startNew) {
        if (startNew) {
            opened = null
            viewing = null
            editing = ""
            started()
        }
    }

    val id = editing
    if (id != null) {
        val row = state.documents.find { it.id == id }
        // Apagado por outro enquanto era editado: volta à lista.
        if (id.isNotEmpty() && row == null) {
            LaunchedEffect(id) { editing = null }
        } else {
            BackHandler { editing = null }
            // Trocar de item com o formulário aberto começa outro, sem herdar os campos.
            key(id) {
                DocumentForm(state, row, person, today, actions) { editing = null }
            }
        }
        return
    }
    val document = state.documents.find { it.id == opened }
    if (document != null) {
        // Tirado enquanto era visto: a tela volta ao documento.
        val file = filesOf(state.attachments, document.id).find { it.id == viewing }
        if (file != null) {
            BackHandler { viewing = null }
            FileViewer(file, previous, actions, !logged, { logged = true }) { viewing = null }
            return
        }
        val view: (String, Boolean) -> Unit = { attachment, old ->
            viewing = attachment
            previous = old
            logged = false
        }
        BackHandler { opened = null }
        // O que está aberto num documento (a renovação, uma confirmação) não passa para outro.
        key(document.id) {
            DocumentDetail(state, document, today, actions, view, { editing = document.id }) { opened = null }
        }
        return
    }

    val open: (String) -> Unit = { opened = it }
    Refreshable(refreshing, actions.refresh) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(LarTheme.spacing.md),
            verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.md),
        ) {
            Text("Documentos", Modifier.heading(), style = MaterialTheme.typography.headlineLarge)
            Banners(state, actions.dismissNotice)
            Row(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
                LarButton("Novo documento", { editing = "" }, icon = R.drawable.ms_add)
                LarButton("Tipos", { types = true }, variant = LarButtonVariant.Ghost)
            }
            if (state.documents.isEmpty()) {
                EmptyState(
                    R.drawable.ms_description,
                    "Nenhum documento ainda.",
                    "Comece pelos que você mais procura: RG, CPF e carteirinha do plano.",
                )
            } else {
                Listed(state, today, person, query, { person = it }, { query = it }, { editing = "" }, open)
            }
        }
    }
    if (types) DocumentTypesDialog(state, actions) { types = false }
}

@Composable
private fun Listed(
    state: HomeState,
    today: LocalDate,
    person: String?,
    query: String,
    choose: (String?) -> Unit,
    search: (String) -> Unit,
    add: () -> Unit,
    open: (String) -> Unit,
) {
    val chosen = state.people.find { it.id == person }
    ChipRow {
        LarFilterChip("Todos", chosen == null, { choose(null) })
        state.people.sortedBy { shownName(it) }.forEach {
            LarFilterChip(shownName(it), it.id == person, { choose(it.id) })
        }
    }
    LarTextField(
        value = query,
        onValueChange = search,
        label = "Buscar por tipo, título ou número",
        modifier = Modifier.fillMaxWidth(),
        leadingIcon = R.drawable.ms_search,
    )
    val theirs = state.documents.filter { chosen == null || chosen.id in it.ids("person_ids") }
    if (theirs.isEmpty() && chosen != null) {
        val name = shownName(chosen)
        EmptyState(R.drawable.ms_description, "Nada de $name por aqui.", "")
        LarButton("Adicionar para $name", add, variant = LarButtonVariant.Secondary)
        return
    }
    val found = theirs.filter { matches(it, state.documentTypes, query) }
    if (found.isEmpty()) Muted("Nada com “$query”.")
    val urgent = expiring(found, state.documentTypes, today)
    if (urgent.isNotEmpty()) {
        Column(verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("Vencendo", style = MaterialTheme.typography.titleMedium)
                Badge(urgent.size.toString())
            }
            ExpiringRows(state, urgent, today, open)
        }
    }
    byPerson(found, state.people, state.documentTypes)
        .filter { (owner, _) -> chosen == null || owner.id == chosen.id }
        .forEach { (owner, documents) ->
            Column(verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
                Owner(owner)
                Rows(state, documents, today, open)
            }
        }
}

/** O destaque de validade é compacto; os detalhes completos continuam agrupados por pessoa abaixo. */
@Composable
private fun ExpiringRows(
    state: HomeState,
    documents: List<LocalRow>,
    today: LocalDate,
    open: (String) -> Unit,
) {
    LarCard {
        documents.forEachIndexed { index, document ->
            if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            val owner =
                peopleText(documentPeople(document, state.people).map(::shownName)).ifEmpty { null }
            val status = expiryOf(document, state.documentTypes, today)?.text
            ListRow(
                title = documentName(document, state.documentTypes),
                modifier =
                    Modifier.fillMaxWidth().clickable(
                        onClickLabel = "Abrir",
                        role = Role.Button,
                    ) { open(document.id) },
                support = listOfNotNull(owner, status).joinToString(" · ").ifEmpty { null },
                leading = {
                    LarIcon(
                        R.drawable.ms_warning,
                        null,
                        Modifier.size(24.dp),
                        MaterialTheme.colorScheme.secondary,
                    )
                },
                extra = { document.rejection?.let { Rejection(it) } },
            )
        }
    }
}

@Composable
private fun Owner(person: LocalRow) {
    val name = shownName(person)
    Row(
        horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Avatar(person.text("color"), name.take(1).uppercase(), person.text(PHOTO), 32.dp)
        Text(name, style = MaterialTheme.typography.titleMedium)
    }
}

@Composable
private fun Rows(
    state: HomeState,
    documents: List<LocalRow>,
    today: LocalDate,
    open: (String) -> Unit,
) {
    LarCard {
        documents.forEachIndexed { index, document ->
            if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            val support = document.text("number")?.let(::shortNumber)
            ListRow(
                documentName(document, state.documentTypes),
                Modifier.fillMaxWidth().clickable(onClickLabel = "Abrir", role = Role.Button) { open(document.id) },
                support = support,
                leading = {
                    LarIcon(
                        R.drawable.ms_description,
                        null,
                        Modifier.size(24.dp),
                        MaterialTheme.colorScheme.primary,
                    )
                },
                extra = { document.rejection?.let { Rejection(it) } },
                trailing = {
                    if (filesOf(state.attachments, document.id).any { it.text("blob_id") in state.localFiles }) {
                        LarIcon(
                            R.drawable.ms_offline_pin,
                            "No celular",
                            Modifier.size(20.dp),
                            MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    ExpiryChip(state, document, today)
                },
            )
        }
    }
}

@Composable
private fun ExpiryChip(
    state: HomeState,
    document: LocalRow,
    today: LocalDate,
) {
    val expiry = expiryOf(document, state.documentTypes, today) ?: return
    val colors = LarTheme.colors
    val scheme = MaterialTheme.colorScheme
    Badge(
        expiry.text,
        when (expiry.tone) {
            ExpiryTone.Valid -> colors.successContainer to colors.onSuccessContainer
            ExpiryTone.Soon -> colors.warningContainer to colors.onWarningContainer
            ExpiryTone.Expired -> scheme.errorContainer to scheme.onErrorContainer
        },
    )
}

/** Uma tela por cima da lista: o documento e o formulário dele. */
@Composable
internal fun DocumentColumn(content: @Composable () -> Unit) {
    Column(
        Modifier
            .safeDrawingPadding()
            .imePadding()
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(LarTheme.spacing.md),
        verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.md),
    ) { content() }
}

/** O número é o dado que se copia: o Android é avisado para não mostrá-lo na prévia. */
private fun Context.copyNumber(number: String) {
    val clip = ClipData.newPlainText("Número do documento", number)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        clip.description.extras =
            PersistableBundle().apply { putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true) }
    }
    getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
}

@Composable
private fun DocumentDetail(
    state: HomeState,
    document: LocalRow,
    today: LocalDate,
    actions: DocumentActions,
    view: (String, Boolean) -> Unit,
    edit: () -> Unit,
    back: () -> Unit,
) {
    var deleting by rememberSaveable { mutableStateOf(false) }
    var renewing by rememberSaveable { mutableStateOf(false) }
    var history by rememberSaveable { mutableStateOf(false) }
    val context = LocalContext.current
    val name = documentName(document, state.documentTypes)
    val owners = documentPeople(document, state.people)
    DocumentColumn {
        LarIconButton(R.drawable.ms_arrow_back, "Voltar", back)
        Text(name, Modifier.heading(), style = MaterialTheme.typography.headlineLarge)
        owners.forEach { Owner(it) }
        ExpiryChip(state, document, today)
        document.rejection?.let { Rejection(it) }
        FilesSection(state, document.id, actions, view)
        LarCard {
            document.text("title")?.let { ListRow(typeName(document, state.documentTypes), support = "Tipo") }
            document.text("number")?.let { number ->
                ListRow(
                    number,
                    support = "Número",
                    trailing = {
                        LarButton(
                            "Copiar",
                            { context.copyNumber(number) },
                            Modifier.ghostEdge(atEnd = true),
                            variant = LarButtonVariant.Ghost,
                            size = LarButtonSize.Sm,
                            icon = R.drawable.ms_content_copy,
                        )
                    },
                )
            }
            dateText(document.text("issued_on"))?.let { ListRow(it, support = "Emissão") }
            document.expiresOn()?.let {
                val days = noticeOf(document, state.documentTypes)
                val unit = if (days == 1) "dia" else "dias"
                ListRow(fullDate(it), support = "Validade · avisa $days $unit antes")
            }
            document.text("notes")?.let { ListRow(it, support = "Notas") }
        }
        LarButton("Editar", edit, icon = R.drawable.ms_edit)
        if (renewing) {
            RenewPanel(state, document, today, actions) { renewing = false }
        } else {
            LarButton("Renovar", { renewing = true }, variant = LarButtonVariant.Secondary, icon = R.drawable.ms_sync)
        }
        if (seesAccessLog(state.role, state.userId, state.users, owners)) {
            LarButton("Quem abriu", { history = true }, variant = LarButtonVariant.Ghost, icon = R.drawable.ms_history)
        }
        LarButton("Apagar documento", { deleting = true }, variant = LarButtonVariant.Danger)
    }
    if (history) AccessDialog(state, document.id, actions) { history = false }
    if (deleting) {
        val whose = owners.takeIf { it.isNotEmpty() }?.let { " de ${peopleText(it.map(::shownName))}" }.orEmpty()
        ConfirmDialog(
            title = "Apagar “$name$whose”?",
            text = "Some do servidor e dos celulares. Não dá para desfazer.",
            action = "Apagar",
            onConfirm = {
                actions.delete(DOCUMENT, document.id)
                back()
            },
            onDismiss = { deleting = false },
        )
    }
}

internal fun dateText(iso: String?): String? = iso?.let { runCatching { fullDate(LocalDate.parse(it)) }.getOrNull() }
