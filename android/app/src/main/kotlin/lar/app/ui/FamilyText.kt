package lar.app.ui

import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** O nome de cada cor de pessoa, como na tabela de `docs/design/tokens.md`. */
internal fun colorName(token: String): String =
    when (token) {
        "person.2" -> "Azul"
        "person.3" -> "Verde"
        "person.4" -> "Rosa"
        "person.5" -> "Pêssego"
        else -> "Âmbar"
    }

/** "login · Admin · Desativado", sem o que não se sabe. */
internal fun accessAbout(
    login: String?,
    role: String?,
    active: Boolean,
): String = listOfNotNull(login, role?.let(::roleName), "Desativado".takeUnless { active }).joinToString(" · ")

internal fun deviceAbout(
    seen: OffsetDateTime,
    version: String?,
    push: Boolean,
    zone: ZoneId = ZoneId.systemDefault(),
): String {
    val local = seen.atZoneSameInstant(zone)
    return listOfNotNull(
        "Último acesso: ${DateTimeFormatter.ofPattern("dd/MM HH:mm").format(local)}",
        version?.let { "versão $it" },
        "Avisos na hora".takeIf { push },
    ).joinToString(" · ")
}
