package lar.app.files

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorSpace
import android.graphics.ImageDecoder
import android.net.Uri
import android.provider.OpenableColumns
import androidx.core.graphics.createBitmap

/** Um arquivo pronto para virar anexo. */
class PreparedFile(
    val content: ByteArray,
    val mime: String,
    val name: String,
)

/** O motivo, já como aparece na tela. */
class FileProblem(
    message: String,
) : Exception(message)

private fun Context.column(
    uri: Uri,
    column: String,
): String? =
    runCatching {
        contentResolver.query(uri, arrayOf(column), null, null, null)?.use {
            if (it.moveToFirst()) it.getString(0) else null
        }
    }.getOrNull()

private fun Context.head(uri: Uri): ByteArray =
    contentResolver.openInputStream(uri)?.use { it.readNBytes(8) } ?: throw FileProblem(NOT_ACCEPTED)

/**
 * Foto vira JPG de até 2.560 px, num bitmap novo, para sair sem EXIF (local) nem ganho de brilho.
 */
private fun reducedPhoto(
    context: Context,
    uri: Uri,
): ByteArray {
    val photo =
        ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.contentResolver, uri)) { decoder, info, _ ->
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            decoder.setTargetColorSpace(ColorSpace.get(ColorSpace.Named.SRGB))
            val longest = maxOf(info.size.width, info.size.height)
            if (longest > MAX_PHOTO_SIDE) {
                val width = maxOf(1, info.size.width * MAX_PHOTO_SIDE / longest)
                val height = maxOf(1, info.size.height * MAX_PHOTO_SIDE / longest)
                decoder.setTargetSize(width, height)
            }
        }
    val clean = createBitmap(photo.width, photo.height, Bitmap.Config.ARGB_8888)
    Canvas(clean).apply {
        drawColor(Color.WHITE)
        drawBitmap(photo, 0f, 0f, null)
    }
    return jpegBytes(clean)
}

/**
 * Lê o que a pessoa escolheu. `photo`: veio da câmera ou da galeria, e qualquer imagem que o Android
 * abra serve; num arquivo valem só PDF, JPG e PNG. Chamar fora da thread da tela.
 */
fun prepareFile(
    context: Context,
    uri: Uri,
    photo: Boolean,
    fallbackName: String,
): PreparedFile {
    val type = fileType(context.head(uri))
    if (type == PDF && !photo) {
        val size = context.column(uri, OpenableColumns.SIZE)?.toLongOrNull()
        if (size != null && size > MAX_FILE) throw FileProblem(tooBig(size))
        val content =
            context.contentResolver.openInputStream(uri)?.use { it.readNBytes(MAX_FILE.toInt() + 1) }
                ?: throw FileProblem(NOT_ACCEPTED)
        if (content.size > MAX_FILE) throw FileProblem(tooBig(content.size.toLong()))
        return PreparedFile(content, PDF, cleanName(context.column(uri, OpenableColumns.DISPLAY_NAME), fallbackName))
    }
    if (type == null && !photo) throw FileProblem(NOT_ACCEPTED)
    val content = runCatching { reducedPhoto(context, uri) }.getOrElse { throw FileProblem(NOT_ACCEPTED) }
    val name = if (photo) fallbackName else cleanName(context.column(uri, OpenableColumns.DISPLAY_NAME), fallbackName)
    return PreparedFile(content, JPEG, name)
}
