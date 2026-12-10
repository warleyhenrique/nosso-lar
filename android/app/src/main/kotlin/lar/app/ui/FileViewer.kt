package lar.app.ui

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.ColorSpace
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import android.system.Os
import android.system.OsConstants
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.gestures.rememberTransformableState
import androidx.compose.foundation.gestures.transformable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.core.graphics.createBitmap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import lar.app.R
import lar.app.files.Loaded
import lar.app.files.PDF
import lar.app.sync.LocalRow
import lar.app.ui.kit.LarIconButton
import lar.app.ui.kit.Notice
import lar.app.ui.kit.NoticeTone
import lar.app.ui.theme.LarTheme
import java.io.Closeable
import java.nio.ByteBuffer

internal const val OFFLINE_FILE =
    "Esse arquivo não está neste celular. Ele baixa quando a VPN ligar. Para ter sempre à mão, use Manter offline."
private const val NOT_NOW = "Não deu para abrir esse arquivo agora. Tente de novo."
private const val NOT_SHOWN = "Não deu para mostrar esse arquivo aqui. Use Compartilhar para abrir em outro app."
private const val LARGEST_IMAGE = 3000
private const val LARGEST_PAGE = 2000

/** Um arquivo aberto: zoom, girar e compartilhar. `log`: anotar esta abertura. */
@Composable
internal fun FileViewer(
    attachment: LocalRow,
    previous: Boolean,
    actions: DocumentActions,
    log: Boolean,
    logged: () -> Unit,
    offlineText: String = OFFLINE_FILE,
    close: () -> Unit,
) {
    val loaded by produceState<Loaded?>(null, attachment.id, previous) {
        val result = actions.load(attachment, previous, log)
        // Girar o celular refaz a tela: não é abrir de novo.
        if (result is Loaded.Ready) logged()
        value = result
    }
    var turns by rememberSaveable { mutableIntStateOf(0) }
    var failed by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    DisposableEffect(Unit) { onDispose { actions.closeFile() } }
    val file = loaded as? Loaded.Ready
    Column(Modifier.safeDrawingPadding().fillMaxSize()) {
        Row(
            Modifier.fillMaxWidth().padding(LarTheme.spacing.sm),
            horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            LarIconButton(R.drawable.ms_arrow_back, "Voltar", close)
            Text(
                attachment.text("name").orEmpty(),
                Modifier.weight(1f),
                style = MaterialTheme.typography.titleMedium,
            )
            if (file != null) {
                LarIconButton(R.drawable.ms_rotate_right, "Girar", { turns = (turns + 1) % 4 })
                LarIconButton(R.drawable.ms_share, "Compartilhar", { scope.launch { failed = !actions.share(file) } })
            }
        }
        if (failed) Notice("Não deu para compartilhar.", tone = NoticeTone.Error)
        Box(Modifier.weight(1f).fillMaxWidth().clipToBounds(), contentAlignment = Alignment.Center) {
            when {
                loaded == null -> Text("Abrindo…")
                loaded == Loaded.Offline -> Message(offlineText)
                file == null -> Message(NOT_NOW)
                file.mime == PDF -> Pages(file.content, turns)
                else -> Picture(file.content, turns)
            }
        }
    }
}

@Composable
private fun Message(text: String) {
    Text(text, Modifier.padding(LarTheme.spacing.md), style = MaterialTheme.typography.bodyLarge)
}

/** Dois dedos aproximam; aproximado, um dedo arrasta. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun Zoomable(content: @Composable () -> Unit) {
    var scale by remember { mutableFloatStateOf(1f) }
    var offset by remember { mutableStateOf(Offset.Zero) }
    var size by remember { mutableStateOf(IntSize.Zero) }
    val state =
        rememberTransformableState { zoom, pan, _ ->
            scale = (scale * zoom).coerceIn(1f, 5f)
            val x = (scale - 1) * size.width / 2
            val y = (scale - 1) * size.height / 2
            val next = offset + pan
            offset = Offset(next.x.coerceIn(-x, x), next.y.coerceIn(-y, y))
        }
    Box(
        Modifier
            .fillMaxSize()
            .onSizeChanged { size = it }
            .transformable(state, canPan = { scale > 1f })
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
                translationX = offset.x
                translationY = offset.y
            },
        contentAlignment = Alignment.Center,
    ) { content() }
}

private fun decode(content: ByteArray): Bitmap =
    ImageDecoder.decodeBitmap(ImageDecoder.createSource(ByteBuffer.wrap(content))) { decoder, info, _ ->
        decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        decoder.setTargetColorSpace(ColorSpace.get(ColorSpace.Named.SRGB))
        val longest = maxOf(info.size.width, info.size.height)
        if (longest > LARGEST_IMAGE) decoder.setTargetSampleSize((longest + LARGEST_IMAGE - 1) / LARGEST_IMAGE)
    }

private fun turned(
    bitmap: Bitmap,
    turns: Int,
): Bitmap {
    if (turns == 0) return bitmap
    val matrix = Matrix().apply { postRotate(turns * 90f) }
    return Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
}

@Composable
private fun Picture(
    content: ByteArray,
    turns: Int,
) {
    val original by produceState<Result<Bitmap>?>(null, content) {
        value = withContext(Dispatchers.Default) { runCatching { decode(content) } }
    }
    val result = original ?: return
    val bitmap = result.getOrNull()
    if (bitmap == null) {
        Message(NOT_SHOWN)
        return
    }
    val shown = remember(bitmap, turns) { turned(bitmap, turns).asImageBitmap() }
    Zoomable { Image(shown, "Arquivo", Modifier.fillMaxSize(), contentScale = ContentScale.Fit) }
}

/** O PDF lido de um arquivo que só existe na memória: nada sem cifra vai para o disco. */
private class MemoryPdf(
    content: ByteArray,
) : Closeable {
    private val descriptor = Os.memfd_create("documento", 0)
    private val renderer: PdfRenderer
    private var closed = false

    init {
        try {
            var written = 0
            while (written < content.size) written += Os.write(descriptor, content, written, content.size - written)
            Os.lseek(descriptor, 0, OsConstants.SEEK_SET)
            renderer = PdfRenderer(ParcelFileDescriptor.dup(descriptor))
        } catch (error: Exception) {
            Os.close(descriptor)
            throw error
        }
    }

    val pages = renderer.pageCount

    /** Uma página por vez: o `PdfRenderer` não aceita duas abertas. */
    @Synchronized
    fun page(
        index: Int,
        width: Int,
    ): Bitmap? {
        if (closed) return null
        return renderer.openPage(index).use { page ->
            val bitmap = createBitmap(width, maxOf(1, width * page.height / page.width))
            bitmap.eraseColor(Color.WHITE)
            page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
            bitmap
        }
    }

    @Synchronized
    override fun close() {
        if (closed) return
        closed = true
        renderer.close()
        Os.close(descriptor)
    }
}

@Composable
private fun Pages(
    content: ByteArray,
    turns: Int,
) {
    val opened by produceState<Result<MemoryPdf>?>(null, content) {
        value = withContext(Dispatchers.IO) { runCatching { MemoryPdf(content) } }
    }
    val result = opened ?: return
    val pdf = result.getOrNull()
    if (pdf == null) {
        // Com senha, por exemplo.
        Message(NOT_SHOWN)
        return
    }
    DisposableEffect(pdf) { onDispose { pdf.close() } }
    val width = (LocalWindowInfo.current.containerSize.width * 3 / 2).coerceIn(1, LARGEST_PAGE)
    Zoomable {
        LazyColumn(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            items(pdf.pages) { index ->
                val page by produceState<ImageBitmap?>(null, pdf, index, width, turns) {
                    value =
                        withContext(Dispatchers.Default) {
                            runCatching {
                                pdf
                                    .page(
                                        index,
                                        width,
                                    )?.let { turned(it, turns).asImageBitmap() }
                            }.getOrNull()
                        }
                }
                val drawn = page
                if (drawn != null) {
                    Image(drawn, "Página ${index + 1}", Modifier.fillMaxWidth(), contentScale = ContentScale.FillWidth)
                } else {
                    Box(Modifier.fillMaxWidth().height(400.dp))
                }
            }
        }
    }
}
