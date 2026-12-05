package lar.app

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import lar.app.network.HouseException
import lar.app.people.accessMessage
import lar.app.people.guardianChoices
import lar.app.people.guardiansOf
import lar.app.people.idList
import lar.app.people.inGroup
import lar.app.people.keptGuardians
import lar.app.people.nameMatches
import lar.app.people.needsGuardian
import lar.app.sync.LocalRow
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** A família de exemplo, no "hoje" dela. */
private val TODAY = LocalDate.of(2027, 6, 10)

private fun person(
    id: String,
    name: String,
    vararg more: Pair<String, JsonElement>,
) = LocalRow(id, mapOf("name" to JsonPrimitive(name), *more))

private fun user(
    id: String,
    personId: String,
    active: Boolean = true,
): LocalRow {
    val values = mapOf("person_id" to JsonPrimitive(personId), "active" to JsonPrimitive(active))
    return LocalRow(id, values, entity = "user")
}

class FamilyTest {
    private val ana = person("ana", "Ana Souza")
    private val bruno = person("bruno", "Bruno Souza")
    private val davi =
        person(
            "davi",
            "Davi Souza",
            "birth_date" to JsonPrimitive("2022-11-05"),
            "guardian_user_ids" to idList(listOf("u-ana", "u-bruno")),
        )
    private val people = listOf(ana, bruno, davi)
    private val users = listOf(user("u-ana", "ana"), user("u-bruno", "bruno"))

    @Test
    fun `responsaveis sao os usuarios ativos`() {
        assertEquals(listOf(ana, bruno), guardiansOf(davi, people, users))

        val without = listOf(user("u-ana", "ana"), user("u-bruno", "bruno", active = false))

        assertEquals(listOf(ana), guardiansOf(davi, people, without))
    }

    @Test
    fun `crianca sem responsavel pede aviso, adulto nao`() {
        assertTrue(needsGuardian(davi, people, emptyList(), TODAY))
        assertFalse(needsGuardian(davi, people, users, TODAY))
        assertFalse(needsGuardian(ana, people, emptyList(), TODAY))
    }

    @Test
    fun `ninguem responde por si mesmo`() {
        assertEquals(listOf("u-bruno"), guardianChoices(ana, people, users).map { it.first })
    }

    @Test
    fun `o grupo filtra a lista`() {
        val filhos = LocalRow("g", mapOf("member_person_ids" to idList(listOf("davi"))), entity = "group")

        assertEquals(listOf(davi), inGroup(people, filhos))
        assertEquals(people, inGroup(people, null))
    }

    @Test
    fun `apagar pede o nome completo`() {
        assertTrue(nameMatches(" davi souza ", davi))
        assertFalse(nameMatches("Davi", davi))
    }
}

class AccessTest {
    private val davi = person("davi", "Davi Souza", "guardian_user_ids" to idList(listOf("u-ana", "u-bruno")))

    @Test
    fun `responsavel desativado continua na lista`() {
        val users = listOf(user("u-ana", "ana"), user("u-bruno", "bruno", active = false))

        assertEquals(listOf("u-ana", "u-bruno"), keptGuardians(davi, users, listOf("u-ana")))
        assertEquals(listOf("u-bruno"), keptGuardians(davi, users, emptyList()))
    }

    @Test
    fun `explica a recusa e a falta de conexao`() {
        val refused = HouseException.Refused("last_admin", null, IllegalStateException())

        assertTrue(accessMessage(refused).startsWith("A casa precisa de pelo menos um admin."))
        assertEquals(
            "Isso precisa da conexão com a casa.",
            accessMessage(HouseException.Offline(IllegalStateException())),
        )
    }
}
