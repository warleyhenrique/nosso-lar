package lar.app.people

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import lar.app.sync.LocalRow
import java.time.DateTimeException
import java.time.LocalDate
import java.time.Period

val COLORS = listOf("person.1", "person.2", "person.3", "person.4", "person.5")

/** O que está digitado no formulário de pessoa. */
data class PersonForm(
    val name: String = "",
    val nickname: String = "",
    /** dd/mm/aaaa */
    val birth: String = "",
    val kinship: String = "",
    val phone: String = "",
    val livesHere: Boolean = true,
    val notes: String = "",
    /** Vazio numa pessoa nova: o app escolhe. */
    val color: String = "",
) {
    /** Mensagem do que falta, ou nulo se dá para salvar. */
    fun problem(): String? =
        when {
            name.isBlank() -> "Digite o nome."
            birth.isNotBlank() && isoDate(birth) == null -> "Escreva o nascimento como dia/mês/ano."
            else -> null
        }

    /** Os campos a gravar. Numa pessoa nova, o que está vazio não vai. */
    fun fields(
        person: LocalRow?,
        people: List<LocalRow>,
    ): Map<String, JsonElement> {
        val texts =
            mapOf(
                "name" to name,
                "nickname" to nickname,
                "birth_date" to isoDate(birth).orEmpty(),
                "kinship" to kinship,
                "phone" to phone,
                "notes" to notes,
            ).mapValues { (_, typed) ->
                val value = typed.trim()
                if (value.isEmpty()) JsonNull else JsonPrimitive(value)
            }
        val all = texts + ("lives_here" to JsonPrimitive(livesHere))
        if (person != null) {
            return if (color.isEmpty()) all else all + ("color" to JsonPrimitive(color))
        }
        val chosen = color.ifEmpty { freeColor(people) }
        return all.filterValues { it != JsonNull } + ("color" to JsonPrimitive(chosen))
    }

    /** Na edição, só o que foi mexido em relação ao que estava na tela ao abrir. */
    fun changes(opened: LocalRow): Map<String, JsonElement> {
        val before = of(opened).fields(opened, emptyList())
        return fields(opened, emptyList()).filter { (field, value) -> before[field] != value }
    }

    companion object {
        fun of(person: LocalRow) =
            PersonForm(
                name = person.text("name").orEmpty(),
                nickname = person.text("nickname").orEmpty(),
                birth = person.text("birth_date")?.let(::brazilianDate).orEmpty(),
                kinship = person.text("kinship").orEmpty(),
                phone = person.text("phone").orEmpty(),
                livesHere = livesHere(person),
                notes = person.text("notes").orEmpty(),
                color = person.text("color").orEmpty(),
            )
    }
}

fun livesHere(person: LocalRow): Boolean = (person.values["lives_here"] as? JsonPrimitive)?.booleanOrNull ?: true

/** A primeira cor que ninguém usa ainda (docs/modulos/familia-e-pessoas.md). */
fun freeColor(people: List<LocalRow>): String =
    COLORS.firstOrNull { color -> people.none { it.text("color") == color } } ?: COLORS.first()

/** Apelido, ou o primeiro nome. */
fun shownName(person: LocalRow): String =
    person.text("nickname")
        ?: person
            .text("name")
            .orEmpty()
            .trim()
            .substringBefore(' ')

fun isoDate(brazilian: String): String? {
    val parts = brazilian.trim().split('/')
    if (parts.size != 3 || parts[2].length != 4 || parts[2].first() !in '1'..'2') return null
    val (day, month, year) = parts.map { it.toIntOrNull() ?: return null }
    return try {
        LocalDate.of(year, month, day).toString()
    } catch (_: DateTimeException) {
        null
    }
}

private fun brazilianDate(iso: String): String = iso.split('-').reversed().joinToString("/")

fun age(
    birthDate: String,
    today: LocalDate,
): String {
    val years = Period.between(LocalDate.parse(birthDate), today).years
    return if (years == 1) "1 ano" else "$years anos"
}

/** "Clara · filha · 9 anos", sem o nome. */
fun details(
    person: LocalRow,
    today: LocalDate,
): String {
    val years = person.text("birth_date")?.let { age(it, today) }
    return listOfNotNull(person.text("kinship"), years).joinToString(" · ")
}
