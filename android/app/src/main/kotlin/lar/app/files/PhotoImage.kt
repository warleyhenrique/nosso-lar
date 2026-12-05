package lar.app.files

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorSpace
import android.graphics.ImageDecoder
import android.graphics.Paint
import android.graphics.Rect
import android.net.Uri
import androidx.core.graphics.createBitmap
import java.io.ByteArrayOutputStream

/** Lado máximo com que a foto é aberta: sobra para o recorte e não estoura a memória. */
private const val DECODE_MAX = 2048

/** Abre já virada como o EXIF manda. Falha se não for imagem. */
fun decodePhoto(
    context: Context,
    uri: Uri,
): Bitmap =
    ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.contentResolver, uri)) { decoder, info, _ ->
        // Em software, para o Canvas poder desenhar.
        decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        decoder.setTargetColorSpace(ColorSpace.get(ColorSpace.Named.SRGB))
        val longest = maxOf(info.size.width, info.size.height)
        if (longest > DECODE_MAX) {
            decoder.setTargetSampleSize((longest + DECODE_MAX - 1) / DECODE_MAX)
        }
    }

/**
 * Recorta num bitmap novo. Assim o JPEG sai sem EXIF e sem o ganho de brilho (Ultra HDR) da
 * câmera, que iria como metadado e a casa recusaria.
 */
fun squareBitmap(
    photo: Bitmap,
    position: Float,
): Bitmap {
    val crop = cropSquare(photo.width, photo.height, position)
    val square = createBitmap(crop.size, crop.size)
    val canvas = Canvas(square)
    canvas.drawColor(Color.WHITE)
    canvas.drawBitmap(
        photo,
        Rect(crop.x, crop.y, crop.x + crop.side, crop.y + crop.side),
        Rect(0, 0, crop.size, crop.size),
        Paint(Paint.FILTER_BITMAP_FLAG),
    )
    return square
}

fun jpegBytes(square: Bitmap): ByteArray =
    ByteArrayOutputStream().use {
        square.compress(Bitmap.CompressFormat.JPEG, 85, it)
        it.toByteArray()
    }
