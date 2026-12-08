package lar.app.update

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long

/** A versão do app publicada na casa (ADR 0029). */
data class Release(
    val versionCode: Long,
    val versionName: String,
    val sha256: String,
)

fun packRelease(release: Release): String =
    JsonObject(
        mapOf(
            "code" to JsonPrimitive(release.versionCode),
            "name" to JsonPrimitive(release.versionName),
            "sha256" to JsonPrimitive(release.sha256),
        ),
    ).toString()

/** A guardada no celular, se for mais nova que a instalada. Assim o aviso vale sem conexão. */
fun newerRelease(
    packed: String?,
    installed: Long,
): Release? {
    if (packed == null) return null
    return runCatching {
        val fields = Json.parseToJsonElement(packed).jsonObject

        fun text(name: String) = fields.getValue(name).jsonPrimitive
        Release(text("code").long, text("name").content, text("sha256").content)
    }.getOrNull()?.takeIf { it.versionCode > installed }
}
