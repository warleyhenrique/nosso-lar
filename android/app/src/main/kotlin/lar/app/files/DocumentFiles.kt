package lar.app.files

import java.util.Locale

// O que se aceita guardar num documento (docs/modulos/documentos.md). Sem nada de Android.

const val MAX_FILE = 20L * 1024 * 1024

/** Lado maior de uma foto de documento (docs/05-sync.md). */
const val MAX_PHOTO_SIDE = 2560

const val PDF = "application/pdf"
const val JPEG = "image/jpeg"
const val PNG = "image/png"

const val NOT_ACCEPTED = "Só dá para guardar PDF, JPG ou PNG."

private const val NAME_LENGTH = 120
private const val MB = 1024.0 * 1024

private fun ByteArray.startsWith(vararg head: Int) =
    size >= head.size && head.indices.all { this[it] == head[it].toByte() }

/** O tipo sai do conteúdo, nunca do nome. Nulo: não é dos três. */
fun fileType(head: ByteArray): String? =
    when {
        head.startsWith(0x25, 0x50, 0x44, 0x46, 0x2D) -> PDF
        head.startsWith(0xFF, 0xD8, 0xFF) -> JPEG
        head.startsWith(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A) -> PNG
        else -> null
    }

fun tooBig(size: Long): String {
    // Para cima: "20 MB. O limite é 20 MB" não diria nada.
    val megabytes = kotlin.math.ceil(size / MB).toLong()
    return "O arquivo tem $megabytes MB. O limite é 20 MB: tente uma foto ou um PDF menor."
}

/** De 1 a 120 caracteres, sem espaço nas pontas, como a casa pede. */
fun cleanName(
    name: String?,
    fallback: String,
): String =
    name
        ?.trim()
        ?.take(NAME_LENGTH)
        ?.trim()
        ?.ifEmpty { null } ?: fallback

fun sizeText(size: Long): String =
    if (size < MB) {
        "${maxOf(1, size / 1024)} KB"
    } else {
        String.format(Locale.forLanguageTag("pt-BR"), "%.1f MB", size / MB)
    }

/** "PDF · 1,2 MB". */
fun fileLabel(
    mime: String?,
    size: Long?,
): String {
    val kind =
        when (mime) {
            PDF -> "PDF"
            JPEG, PNG -> "Foto"
            else -> "Arquivo"
        }
    return listOfNotNull(kind, size?.let(::sizeText)).joinToString(" · ")
}
