package lar.app.ui

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import lar.app.HomeState
import lar.app.R
import lar.app.documents.PickedFile
import lar.app.documents.accessDetail
import lar.app.documents.expiresOn
import lar.app.documents.filesOf
import lar.app.documents.notUploaded
import lar.app.documents.replacedOn
import lar.app.files.AccessEntry
import lar.app.files.FileProblem
import lar.app.files.JPEG
import lar.app.files.PDF
import lar.app.files.PNG
import lar.app.files.Photos
import lar.app.files.fileLabel
import lar.app.people.shownName
import lar.app.sync.ATTACHMENT
import lar.app.sync.DOCUMENT
import lar.app.sync.LocalRow
import lar.app.ui.kit.ConfirmDialog
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonSize
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.kit.LarCard
import lar.app.ui.kit.LarDialog
import lar.app.ui.kit.LarFilterChip
import lar.app.ui.kit.ListRow
import lar.app.ui.kit.Notice
import lar.app.ui.kit.NoticeTone
import lar.app.ui.kit.ghostEdge
import lar.app.ui.theme.LarIcon
import lar.app.ui.theme.LarTheme
import java.time.LocalDate

private const val NOT_UPLOADED = "Não subiu ainda. Tento de novo sozinho."

/** Tirar foto, galeria ou arquivo. Cada escolha já sai conferida, reduzida e cifrada. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun FilePicker(
    actions: DocumentActions,
    preparing: (Boolean) -> Unit = {},
    picked: (PickedFile) -> Unit,
) {
    val context = LocalContext.current
    val latest by rememberUpdatedState(picked)
    val tell by rememberUpdatedState(preparing)
    var problem by rememberSaveable { mutableStateOf<String?>(null) }
    // O que foi escolhido e ainda está sendo preparado, e se é uma foto.
    var pending by rememberSaveable { mutableStateOf<String?>(null) }
    var pendingPhoto by rememberSaveable { mutableStateOf(false) }
    val busy = pending != null

    fun read(
        uri: Uri,
        photo: Boolean,
    ) {
        pendingPhoto = photo
        pending = uri.toString()
    }

    // A foto original, com a localização, não fica no celular.
    fun dropCapture(uri: String) {
        val file = Photos.cameraFile(context)
        if (uri == Uri.fromFile(file).toString()) file.delete()
    }

    LaunchedEffect(busy) { tell(busy) }
    DisposableEffect(Unit) { onDispose { tell(false) } }
    LaunchedEffect(pending) {
        val chosen = pending ?: return@LaunchedEffect
        try {
            latest(actions.pick(Uri.parse(chosen), pendingPhoto))
            problem = null
        } catch (error: CancellationException) {
            throw error
        } catch (error: FileProblem) {
            problem = error.message
        } catch (error: Exception) {
            problem = "Não deu para abrir esse arquivo."
        }
        dropCapture(chosen)
        pending = null
    }

    val gallery =
        rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
            uri?.let { read(it, photo = true) }
        }
    val document =
        rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
            uri?.let { read(it, photo = false) }
        }
    val camera =
        rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { taken ->
            val file = Photos.cameraFile(context)
            if (taken) read(Uri.fromFile(file), photo = true) else file.delete()
        }

    Column(verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.xs)) {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            LarButton(
                "Tirar foto",
                {
                    val file = Photos.cameraFile(context)
                    file.parentFile?.mkdirs()
                    val opened =
                        runCatching {
                            camera.launch(FileProvider.getUriForFile(context, "${context.packageName}.files", file))
                        }
                    if (opened.isFailure) problem = "Não deu para abrir a câmera."
                },
                variant = LarButtonVariant.Secondary,
                size = LarButtonSize.Sm,
                enabled = !busy,
                icon = R.drawable.ms_photo_camera,
            )
            LarButton(
                "Galeria",
                { gallery.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
                variant = LarButtonVariant.Secondary,
                size = LarButtonSize.Sm,
                enabled = !busy,
                icon = R.drawable.ms_image,
            )
            LarButton(
                "Escolher arquivo",
                { document.launch(arrayOf(PDF, JPEG, PNG)) },
                variant = LarButtonVariant.Secondary,
                size = LarButtonSize.Sm,
                enabled = !busy,
                icon = R.drawable.ms_attach_file,
            )
        }
        if (busy) Muted("Preparando o arquivo…")
        problem?.let { Notice(it, tone = NoticeTone.Error) }
    }
}

@Composable
private fun Thumb(
    attachment: LocalRow,
    mime: String?,
    here: Boolean,
    actions: DocumentActions,
) {
    val sha = attachment.text("blob_id")
    val waiting = notUploaded(attachment)
    val image by produceState<ImageBitmap?>(null, sha, here, waiting) { value = actions.thumb(attachment, false) }
    Box(
        Modifier
            .size(80.dp)
            .clip(MaterialTheme.shapes.medium)
            .background(MaterialTheme.colorScheme.surfaceContainer),
        contentAlignment = Alignment.Center,
    ) {
        val drawn = image
        if (drawn != null) {
            Image(drawn, null, Modifier.size(80.dp), contentScale = ContentScale.Crop)
        } else {
            LarIcon(
                if (mime == PDF) R.drawable.ms_picture_as_pdf else R.drawable.ms_image,
                null,
                Modifier.size(32.dp),
                MaterialTheme.colorScheme.primary,
            )
        }
    }
}

/** As miniaturas e o que se faz com cada arquivo, no alto do documento. */
@Composable
internal fun FilesSection(
    state: HomeState,
    documentId: String,
    actions: DocumentActions,
    view: (String, Boolean) -> Unit,
    /** `document`, `appointment` ou `exam`: de quem é o arquivo. */
    ownerKind: String = "document",
) {
    var adding by rememberSaveable { mutableStateOf(false) }
    filesOf(state.attachments, documentId).forEach { FileCard(state, it, actions, view) }
    if (adding) {
        FilePicker(actions) {
            if (ownerKind == "document") {
                actions.attach(documentId, listOf(it))
            } else {
                actions.attachOwned(ownerKind, documentId, listOf(it))
            }
            adding = false
        }
        LarButton("Cancelar", { adding = false }, variant = LarButtonVariant.Ghost)
    } else {
        LarButton(
            "Adicionar arquivo",
            { adding = true },
            variant = LarButtonVariant.Secondary,
            icon = R.drawable.ms_upload_file,
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FileCard(
    state: HomeState,
    attachment: LocalRow,
    actions: DocumentActions,
    view: (String, Boolean) -> Unit,
) {
    var replacing by rememberSaveable(attachment.id) { mutableStateOf(false) }
    var removing by rememberSaveable(attachment.id) { mutableStateOf(false) }
    var dropping by rememberSaveable(attachment.id) { mutableStateOf(false) }
    val local = state.localFiles[attachment.text("blob_id")]
    // Enquanto não sobe, o que a casa disse é do arquivo anterior.
    val waiting = notUploaded(attachment)
    val mime = if (waiting) local?.mime else attachment.text("mime") ?: local?.mime
    val size = if (waiting) local?.size else attachment.text("size")?.toLongOrNull() ?: local?.size
    val name = attachment.text("name").orEmpty()
    val kept = state.keepOffline.any { it.text("attachment_id") == attachment.id }
    LarCard {
        Row(
            Modifier
                .fillMaxWidth()
                .clickable(role = Role.Button, onClickLabel = "Abrir") { view(attachment.id, false) }
                .padding(horizontal = LarTheme.spacing.md, vertical = LarTheme.spacing.sm),
            horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.md),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Thumb(attachment, mime, local != null, actions)
            Column(Modifier.weight(1f)) {
                Text(name, style = MaterialTheme.typography.titleMedium)
                Muted(fileLabel(mime, size))
                if (waiting) Muted(NOT_UPLOADED)
                attachment.rejection?.let { Rejection(it) }
            }
        }
        ListRow(
            "Manter offline",
            Modifier.toggleable(kept, role = Role.Switch) { actions.keepOffline(attachment.id, it) },
            support = if (kept && local == null) "Baixa quando a casa estiver por perto" else null,
            trailing = { Switch(kept, onCheckedChange = null) },
        )
        if (attachment.text("previous_blob_id") != null) {
            ListRow(
                "Versão anterior",
                support = replacedOn(attachment)?.let { "trocada em $it" },
                trailing = {
                    LarButton(
                        "Abrir",
                        { view(attachment.id, true) },
                        Modifier.ghostEdge(atEnd = true),
                        variant = LarButtonVariant.Ghost,
                        size = LarButtonSize.Sm,
                    )
                    if (!waiting) {
                        LarButton(
                            "Apagar",
                            { dropping = true },
                            Modifier.ghostEdge(atEnd = true),
                            variant = LarButtonVariant.Ghost,
                            size = LarButtonSize.Sm,
                        )
                    }
                },
            )
        }
        FlowRow(
            Modifier.padding(horizontal = LarTheme.spacing.md, vertical = LarTheme.spacing.xs),
            horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
        ) {
            LarButton(
                if (replacing) "Cancelar troca" else "Trocar arquivo",
                { replacing = !replacing },
                Modifier.ghostEdge(),
                variant = LarButtonVariant.Ghost,
                size = LarButtonSize.Sm,
            )
            LarButton(
                "Tirar este arquivo",
                { removing = true },
                Modifier.ghostEdge(),
                variant = LarButtonVariant.Ghost,
                size = LarButtonSize.Sm,
            )
        }
        if (replacing) {
            Column(Modifier.padding(LarTheme.spacing.md)) {
                FilePicker(actions) {
                    actions.replace(attachment.id, it)
                    replacing = false
                }
            }
        }
    }
    if (removing) {
        ConfirmDialog(
            title = "Tirar “$name”?",
            text = "O arquivo e a versão anterior somem do servidor e dos celulares. Não dá para desfazer.",
            action = "Tirar",
            onConfirm = {
                removing = false
                actions.delete(ATTACHMENT, attachment.id)
            },
            onDismiss = { removing = false },
        )
    }
    if (dropping && !waiting) {
        ConfirmDialog(
            title = "Apagar a versão anterior?",
            text = "Some do servidor e dos celulares. Não dá para desfazer.",
            action = "Apagar",
            onConfirm = {
                dropping = false
                actions.save(attachment.id, mapOf("previous_blob_id" to JsonNull), ATTACHMENT)
            },
            onDismiss = { dropping = false },
        )
    }
}

/** "Renovar": a validade nova e o arquivo novo, juntos. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun RenewPanel(
    state: HomeState,
    document: LocalRow,
    today: LocalDate,
    actions: DocumentActions,
    close: () -> Unit,
) {
    val files = filesOf(state.attachments, document.id)
    var expires by rememberSaveable { mutableStateOf(document.expiresOn()?.toString()) }
    var which by rememberSaveable { mutableStateOf(files.firstOrNull()?.id) }
    var chosen by rememberSaveable { mutableStateOf<String?>(null) }
    var preparing by remember { mutableStateOf(false) }
    val file = chosen?.let { PickedFile.decode(it) }
    // Tirado por outro aparelho: não se troca outro no lugar sem a pessoa escolher.
    val target = files.find { it.id == which }
    val unchosen = file != null && files.isNotEmpty() && target == null
    LarCard {
        Column(
            Modifier.padding(LarTheme.spacing.md),
            verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
        ) {
            Text("Renovar", style = MaterialTheme.typography.titleMedium)
            DateField("Nova validade", expires, today) { expires = it }
            if (files.size > 1 || (files.isNotEmpty() && target == null)) {
                Text("Qual arquivo trocar", style = MaterialTheme.typography.labelLarge)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
                    files.forEach {
                        LarFilterChip(it.text("name").orEmpty(), which == it.id, { which = it.id })
                    }
                }
            }
            Text("Arquivo novo (se quiser)", style = MaterialTheme.typography.labelLarge)
            file?.let { Muted("${it.name} · ${fileLabel(it.mime, it.size)}") }
            FilePicker(actions, { preparing = it }) { chosen = it.encode() }
            if (unchosen) Muted("Escolha qual arquivo trocar.")
            FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
                LarButton("Salvar renovação", enabled = !preparing && !unchosen, onClick = {
                    if (expires != document.expiresOn()?.toString()) {
                        val value = expires?.let { JsonPrimitive(it) } ?: JsonNull
                        actions.save(document.id, mapOf("expires_on" to value), DOCUMENT)
                    }
                    if (file != null) {
                        if (target != null) {
                            actions.replace(target.id, file)
                        } else {
                            actions.attach(document.id, listOf(file))
                        }
                    }
                    close()
                })
                LarButton("Cancelar", close, variant = LarButtonVariant.Ghost)
            }
        }
    }
}

/** "Quem abriu": só com a casa. */
@Composable
internal fun AccessDialog(
    state: HomeState,
    documentId: String,
    actions: DocumentActions,
    close: () -> Unit,
) {
    var answered by remember { mutableStateOf(false) }
    val entries by produceState<List<AccessEntry>?>(null, documentId) {
        value = actions.accessLog(documentId)
        answered = true
    }

    fun who(userId: String): String {
        val person = state.users.find { it.id == userId }?.text("person_id")
        return state.people.find { it.id == person }?.let { shownName(it) } ?: "Alguém"
    }
    LarDialog(
        title = "Quem abriu",
        onDismiss = close,
        confirm = { LarButton("Fechar", close) },
    ) {
        Column(Modifier.verticalScroll(rememberScrollState())) {
            val found = entries
            when {
                !answered -> Text("Consultando a casa…")
                found == null -> Text("Precisa da conexão com a casa.")
                found.isEmpty() -> Text("Ninguém abriu ainda.")
                else -> {
                    found.filterNot { it.downloaded }.forEach {
                        ListRow(who(it.userId), support = accessDetail(it))
                    }
                    val downloads = found.filter { it.downloaded }
                    if (downloads.isNotEmpty()) {
                        Text("Baixaram para manter offline", style = MaterialTheme.typography.titleMedium)
                        downloads.forEach { ListRow(who(it.userId), support = accessDetail(it)) }
                    }
                }
            }
        }
    }
}
