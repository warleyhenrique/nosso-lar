package lar.app.people

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import lar.app.network.HouseException
import lar.app.sync.LocalRow
import java.time.LocalDate
import java.time.Period

private const val ADULT = 18

/** Os ids de uma lista (membros de um grupo, responsáveis de uma pessoa). */
fun LocalRow.ids(field: String): List<String> =
    (values[field] as? JsonArray)
        ?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }
        .orEmpty()

fun idList(ids: Collection<String>): JsonArray = JsonArray(ids.map(::JsonPrimitive))

private fun isActive(user: LocalRow): Boolean = (user.values["active"] as? JsonPrimitive)?.booleanOrNull == true

/** O usuário ativo da pessoa, se ela tem acesso. */
fun userOf(
    person: LocalRow,
    users: List<LocalRow>,
): LocalRow? = users.find { it.text("person_id") == person.id && isActive(it) }

/** Quem responde pela pessoa. Só conta quem ainda tem acesso. */
fun guardiansOf(
    person: LocalRow,
    people: List<LocalRow>,
    users: List<LocalRow>,
): List<LocalRow> =
    person.ids("guardian_user_ids").mapNotNull { id ->
        val user = users.find { it.id == id && isActive(it) }
        people.find { it.id == user?.text("person_id") }
    }

/** A lista a gravar. Responsável desativado não aparece para marcar, mas continua. */
fun keptGuardians(
    person: LocalRow,
    users: List<LocalRow>,
    chosen: List<String>,
): List<String> =
    chosen +
        person.ids("guardian_user_ids").filter { id ->
            id !in chosen && users.any { it.id == id && !isActive(it) }
        }

/** O que mostrar quando a casa não aceita, ou não responde, uma ação de acesso. */
fun accessMessage(error: HouseException): String {
    if (error !is HouseException.Refused) return "Isso precisa da conexão com a casa."
    return when (error.code) {
        "login_taken" -> "Esse login já é de outra pessoa."
        "invalid_request" -> "Use de 3 a 64 letras minúsculas, números ou ponto."
        "already_has_access" -> "Essa pessoa já tem acesso."
        "last_admin" -> "A casa precisa de pelo menos um admin. Dê o papel a outra pessoa antes."
        else -> "Algo deu errado. Tente de novo."
    }
}

/** Menor de 18 anos sem ninguém que responda por ele. */
fun needsGuardian(
    person: LocalRow,
    people: List<LocalRow>,
    users: List<LocalRow>,
    today: LocalDate,
): Boolean {
    val birth = person.text("birth_date") ?: return false
    val years = Period.between(LocalDate.parse(birth), today).years
    return years < ADULT && guardiansOf(person, people, users).isEmpty()
}

/** Id do usuário e a pessoa dele: adultos com acesso, menos a própria pessoa. */
fun guardianChoices(
    person: LocalRow,
    people: List<LocalRow>,
    users: List<LocalRow>,
): List<Pair<String, LocalRow>> =
    users.mapNotNull { user ->
        val found = people.find { it.id == user.text("person_id") }
        val allowed = isActive(user) && user.text("role") != "child" && found?.id != person.id
        if (allowed && found != null) user.id to found else null
    }

/** Sem grupo escolhido, todos. */
fun inGroup(
    people: List<LocalRow>,
    group: LocalRow?,
): List<LocalRow> {
    if (group == null) return people
    val members = group.ids("member_person_ids").toSet()
    return people.filter { it.id in members }
}

/** Para apagar, o admin digita o nome completo. */
fun nameMatches(
    typed: String,
    person: LocalRow,
): Boolean = typed.trim().equals(person.text("name").orEmpty(), ignoreCase = true)
