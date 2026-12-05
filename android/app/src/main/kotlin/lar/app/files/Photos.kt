package lar.app.files

import android.content.Context
import android.graphics.BitmapFactory
import android.util.LruCache
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import lar.app.security.FILES_ALIAS
import lar.app.security.KeystoreCipher
import java.io.File

/** As fotos deste celular, e as já abertas na memória. */
object Photos {
    /** Sobe quando chega ou muda um arquivo, para a tela tentar de novo. */
    val changes = MutableStateFlow(0)
    private val cache = LruCache<String, ImageBitmap>(64)

    fun store(context: Context): BlobStore {
        val directory = File(context.filesDir, "blobs")
        return EncryptedBlobStore(directory, KeystoreCipher(FILES_ALIAS))
    }

    fun changed() = changes.update { it + 1 }

    /** Decifra e abre. Chamar fora da thread da tela. */
    fun image(
        context: Context,
        sha256: String,
    ): ImageBitmap? =
        cache[sha256]
            ?: store(context)
                .read(sha256)
                ?.let { BitmapFactory.decodeByteArray(it, 0, it.size) }
                ?.asImageBitmap()
                ?.also { cache.put(sha256, it) }

    /** Ao sair da casa, nenhum rosto fica na memória. */
    fun forget() = cache.evictAll()
}
