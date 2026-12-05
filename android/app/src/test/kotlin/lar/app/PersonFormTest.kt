package lar.app

import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import lar.app.people.PersonForm
import lar.app.people.age
import lar.app.people.isoDate
import lar.app.sync.LocalPerson
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull

class PersonFormTest {
    @Test
    fun `pessoa nova manda so o preenchido, com a primeira cor livre`() {
        val ana = LocalPerson("1", mapOf("color" to JsonPrimitive("person.1")))
        val form = PersonForm(name = " Helena Prado ", birth = "30/01/1959", livesHere = false)
        val fields = form.fields(null, listOf(ana))

        assertEquals(JsonPrimitive("Helena Prado"), fields["name"])
        assertEquals(JsonPrimitive("1959-01-30"), fields["birth_date"])
        assertEquals(JsonPrimitive("person.2"), fields["color"])
        assertFalse("phone" in fields)
    }

    @Test
    fun `na edicao, o campo esvaziado vira null`() {
        val person = LocalPerson("1", mapOf("name" to JsonPrimitive("Davi Souza"), "phone" to JsonPrimitive("1")))
        val fields = PersonForm.of(person).copy(phone = "").fields(person, emptyList())

        assertEquals(JsonNull, fields["phone"])
        assertFalse("color" in fields)
    }

    @Test
    fun `um sync com o editor aberto nao vira mudanca de quem edita`() {
        val opened = LocalPerson("1", mapOf("name" to JsonPrimitive("Davi Souza")))

        val changes = PersonForm.of(opened).copy(nickname = "Dadá").changes(opened)

        // O parentesco que chegou nesse meio-tempo não é tocado.
        assertEquals(mapOf("nickname" to JsonPrimitive("Dadá")), changes)
    }

    @Test
    fun `confere a data de nascimento`() {
        assertEquals("2017-07-21", isoDate("21/07/2017"))
        assertNull(isoDate("30/02/2027"))
        assertNull(isoDate("1/2/27"))
        assertNull(isoDate("01/01/0000"))
        assertEquals("Escreva o nascimento como dia/mês/ano.", PersonForm(name = "x", birth = "ontem").problem())
    }

    @Test
    fun `idade da Clara no hoje da familia de exemplo`() {
        assertEquals("9 anos", age("2017-07-21", LocalDate.of(2027, 6, 10)))
    }
}
