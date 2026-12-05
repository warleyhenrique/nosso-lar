package lar.app.files

import kotlin.math.roundToInt

const val PHOTO_SIZE = 512

/** O quadrado a recortar, e o lado da foto que sai. */
data class Crop(
    val x: Int,
    val y: Int,
    val side: Int,
    val size: Int,
)

/** Um quadrado do tamanho do lado menor; `position` (0 a 1) o desliza pelo lado maior. */
fun cropSquare(
    width: Int,
    height: Int,
    position: Float,
): Crop {
    val side = minOf(width, height)
    val at = ((maxOf(width, height) - side) * position.coerceIn(0f, 1f)).roundToInt()
    return Crop(
        x = if (width > height) at else 0,
        y = if (height > width) at else 0,
        side = side,
        size = minOf(side, PHOTO_SIZE),
    )
}
