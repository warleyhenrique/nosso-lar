package lar.app

import android.graphics.Bitmap
import android.graphics.Gainmap
import androidx.core.graphics.createBitmap
import androidx.test.ext.junit.runners.AndroidJUnit4
import lar.app.files.jpegBytes
import lar.app.files.squareBitmap
import org.junit.Test
import org.junit.runner.RunWith
import kotlin.test.assertEquals
import kotlin.test.assertFalse

/** O JPEG que a casa aceita sai do codificador do Android: só dá para conferir num Android. */
@RunWith(AndroidJUnit4::class)
class PhotoImageTest {
    /** Os marcadores antes da imagem. */
    private fun markers(jpeg: ByteArray): List<Int> {
        fun byte(at: Int) = jpeg[at].toInt() and 0xff
        val found = mutableListOf<Int>()
        var at = 2
        while (byte(at + 1) != 0xda) {
            found.add(byte(at + 1))
            at += 2 + (byte(at + 2) * 256 + byte(at + 3))
        }
        return found
    }

    @Test
    fun fotoUltraHdrSaiSemMetadados() {
        val photo: Bitmap = createBitmap(900, 600)
        photo.gainmap = Gainmap(createBitmap(900, 600))

        val square = squareBitmap(photo, 0.5f)
        val found = markers(jpegBytes(square))

        assertEquals(512 to 512, square.width to square.height)
        assertFalse(0xe1 in found, "APP1 em $found")
        assertFalse(0xed in found, "APP13 em $found")
        assertFalse(0xfe in found, "comentário em $found")
    }
}
