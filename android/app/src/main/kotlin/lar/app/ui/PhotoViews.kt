package lar.app.ui

import android.graphics.Bitmap
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Slider
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import lar.app.R
import lar.app.files.Photos
import lar.app.files.decodePhoto
import lar.app.files.jpegBytes
import lar.app.files.squareBitmap
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonSize
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.kit.LarDialog
import lar.app.ui.kit.Notice
import lar.app.ui.kit.NoticeTone
import lar.app.ui.kit.PersonAvatar
import lar.app.ui.theme.LarTheme

/** A foto, se já está no celular. Tenta de novo quando um arquivo chega. */
@Composable
internal fun photoImage(sha256: String?): ImageBitmap? {
    val context = LocalContext.current.applicationContext
    val changes by Photos.changes.collectAsState()
    val image by produceState<ImageBitmap?>(null, sha256, changes) {
        value = sha256?.let { withContext(Dispatchers.IO) { Photos.image(context, it) } }
    }
    return image
}

/** O avatar com a foto guardada no celular (`sha256`), ou com a inicial. */
@Composable
internal fun Avatar(
    color: String?,
    letter: String,
    photo: String? = null,
    size: Dp = 64.dp,
    chosen: Boolean = false,
) {
    PersonAvatar(letter = letter, color = color, photo = photoImage(photo), size = size, chosen = chosen)
}

/** Câmera ou galeria, recorte e "Remover foto". */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun PhotoButtons(
    hasPhoto: Boolean,
    onPhoto: (ByteArray?) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var chosen by remember { mutableStateOf<Bitmap?>(null) }
    var failed by rememberSaveable { mutableStateOf(false) }

    fun open(
        uri: Uri,
        after: () -> Unit = {},
    ) {
        scope.launch {
            val decoded =
                withContext(Dispatchers.IO) {
                    runCatching { decodePhoto(context, uri) }.also { after() }
                }
            chosen = decoded.getOrNull()
            failed = decoded.isFailure
        }
    }

    val gallery =
        rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
            uri?.let { open(it) }
        }
    val camera =
        rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { taken ->
            val file = Photos.cameraFile(context)
            // A foto original, com a localização, não fica no celular.
            if (taken) open(Uri.fromFile(file)) { file.delete() } else file.delete()
        }

    Column(verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.xs)) {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            LarButton(
                "Usar a câmera",
                {
                    val file = Photos.cameraFile(context)
                    file.parentFile?.mkdirs()
                    val opened =
                        runCatching {
                            val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", file)
                            camera.launch(uri)
                        }
                    // Sem app de câmera, o Android lança: vira o aviso, não uma queda.
                    failed = opened.isFailure
                },
                variant = LarButtonVariant.Secondary,
                size = LarButtonSize.Sm,
                icon = R.drawable.ms_photo_camera,
            )
            LarButton(
                "Escolher da galeria",
                {
                    val images = ActivityResultContracts.PickVisualMedia.ImageOnly
                    gallery.launch(PickVisualMediaRequest(images))
                },
                variant = LarButtonVariant.Secondary,
                size = LarButtonSize.Sm,
            )
            if (hasPhoto) {
                LarButton("Remover foto", { onPhoto(null) }, variant = LarButtonVariant.Ghost, size = LarButtonSize.Sm)
            }
        }
        if (failed) Notice("Não deu para abrir essa foto.", tone = NoticeTone.Error)
    }

    chosen?.let { photo ->
        CropDialog(photo, onCancel = { chosen = null }) { square ->
            chosen = null
            scope.launch { onPhoto(withContext(Dispatchers.Default) { jpegBytes(square) }) }
        }
    }
}

@Composable
private fun CropDialog(
    photo: Bitmap,
    onCancel: () -> Unit,
    onUse: (Bitmap) -> Unit,
) {
    var position by remember(photo) { mutableFloatStateOf(0.5f) }
    val square = remember(photo, position) { squareBitmap(photo, position) }
    LarDialog(
        title = "Enquadrar",
        onDismiss = onCancel,
        confirm = { LarButton("Usar foto", { onUse(square) }) },
        dismiss = { LarButton("Cancelar", onCancel, variant = LarButtonVariant.Ghost) },
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            Image(square.asImageBitmap(), "Foto escolhida", Modifier.size(200.dp).clip(CircleShape))
            if (photo.width != photo.height) Slider(position, onValueChange = { position = it })
        }
    }
}
