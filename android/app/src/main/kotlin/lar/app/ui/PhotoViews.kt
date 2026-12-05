package lar.app.ui

import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import lar.app.files.Photos
import lar.app.files.decodePhoto
import lar.app.files.jpegBytes
import lar.app.files.squareBitmap
import java.io.File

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

private fun cameraFile(context: Context) = File(File(context.cacheDir, "camera"), "foto.jpg")

/** Câmera ou galeria, recorte e "Remover foto". */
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
            val file = cameraFile(context)
            // A foto original, com a localização, não fica no celular.
            if (taken) open(Uri.fromFile(file)) { file.delete() } else file.delete()
        }

    Column {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            TextButton(onClick = {
                val file = cameraFile(context)
                file.parentFile?.mkdirs()
                val opened =
                    runCatching {
                        val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", file)
                        camera.launch(uri)
                    }
                // Sem app de câmera, o Android lança: vira o aviso, não uma queda.
                failed = opened.isFailure
            }) { Text("Usar a câmera") }
            TextButton(onClick = {
                val images = ActivityResultContracts.PickVisualMedia.ImageOnly
                gallery.launch(PickVisualMediaRequest(images))
            }) { Text("Escolher da galeria") }
        }
        if (hasPhoto) TextButton(onClick = { onPhoto(null) }) { Text("Remover foto") }
        if (failed) Text("Não deu para abrir essa foto.", color = MaterialTheme.colorScheme.error)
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
    AlertDialog(
        onDismissRequest = onCancel,
        title = { Text("Enquadrar") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Image(square.asImageBitmap(), "Foto escolhida", Modifier.size(200.dp).clip(CircleShape))
                if (photo.width != photo.height) Slider(position, onValueChange = { position = it })
            }
        },
        confirmButton = { TextButton(onClick = { onUse(square) }) { Text("Usar foto") } },
        dismissButton = { TextButton(onClick = onCancel) { Text("Cancelar") } },
    )
}
