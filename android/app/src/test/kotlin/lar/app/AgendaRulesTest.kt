package lar.app

import kotlinx.serialization.json.JsonPrimitive
import lar.app.agenda.AgendaFilter
import lar.app.agenda.Event
import lar.app.agenda.EventDraft
import lar.app.agenda.EventException
import lar.app.agenda.Operation
import lar.app.agenda.Scope
import lar.app.agenda.agendaDays
import lar.app.agenda.birthdays
import lar.app.agenda.deletePlan
import lar.app.agenda.draftOf
import lar.app.agenda.draftProblem
import lar.app.agenda.filterEmptyText
import lar.app.agenda.instanceOf
import lar.app.agenda.pack
import lar.app.agenda.savePlan
import lar.app.agenda.scopes
import lar.app.agenda.tagProblem
import lar.app.agenda.unpackEventDraft
import lar.app.agenda.upcoming
import lar.app.agenda.whenText
import lar.app.sync.EVENT
import lar.app.sync.EVENT_EXCEPTION
import lar.app.sync.LocalRow
import lar.app.sync.TAG
import lar.app.tasks.Freq
import lar.app.tasks.Recurrence
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull

private val HOME = ZoneId.of("America/Sao_Paulo")

private fun date(text: String) = LocalDate.parse(text)

private val swim =
    Event(
        id = "natacao",
        title = "Natação da Clara",
        startsAt = Instant.parse("2027-06-09T20:00:00Z"),
        endsAt = Instant.parse("2027-06-09T21:00:00Z"),
        participantIds = listOf("p-clara"),
        recurrence =
            Recurrence(
                Freq.Weekly,
                byweekday = setOf(DayOfWeek.WEDNESDAY, DayOfWeek.FRIDAY),
                until = date("2027-12-18"),
            ),
    )

private val parents =
    Event(
        id = "reuniao",
        title = "Reunião de pais",
        startsAt = Instant.parse("2027-06-15T22:00:00Z"),
        endsAt = Instant.parse("2027-06-15T23:00:00Z"),
        participantIds = listOf("p-ana", "p-bruno"),
        tagIds = listOf("escola"),
    )

private fun born(
    id: String,
    name: String,
    birth: String?,
) = LocalRow(
    id,
    listOfNotNull("nickname" to JsonPrimitive(name), birth?.let { "birth_date" to JsonPrimitive(it) }).toMap(),
)

private val clara = born("p-clara", "Clara", "2017-07-21")

class AgendaRulesTest {
    private fun titles(
        events: List<Event>,
        from: String,
        to: String,
        exceptions: List<EventException> = emptyList(),
        filter: AgendaFilter = AgendaFilter(),
    ) = agendaDays(events, exceptions, date(from), date(to), HOME, filter)
        .flatMap { day -> day.items.map { "${day.date} ${it.time} ${it.instance.title}" } }

    @Test
    fun `criterio 1 - a natacao aparece quarta e sexta`() {
        assertEquals(
            listOf("2027-06-09 17:00 Natação da Clara", "2027-06-11 17:00 Natação da Clara"),
            titles(listOf(swim), "2027-06-07", "2027-06-13"),
        )
    }

    @Test
    fun `criterio 2 - cancelar so este grava uma excecao e a proxima continua`() {
        val plan = deletePlan(swim, emptyList(), date("2027-06-11"), Scope.This)

        val fields = plan.single().fields!!
        assertEquals(EVENT_EXCEPTION, plan.single().entity)
        assertEquals(JsonPrimitive(true), fields["cancelled"])
        val cancelled = EventException("x", swim.id, date("2027-06-11"), cancelled = true)
        assertEquals(
            listOf("2027-06-16 17:00 Natação da Clara"),
            titles(listOf(swim), "2027-06-11", "2027-06-16", listOf(cancelled)),
        )
    }

    @Test
    fun `criterio 3 - este e os proximos encurta a serie e cria outra`() {
        val day = date("2027-06-18")
        val before = draftOf(swim, instanceOf(swim, emptyList(), day))
        val after = before.moveStart(time = LocalTime.of(17, 30))

        val plan = savePlan(swim, emptyList(), day, before, after, Scope.Following)

        assertEquals(listOf(null, swim.id), plan.map { it.id })
        val created = plan.first().fields!!
        assertEquals(JsonPrimitive("2027-06-18T20:30:00.000Z"), created["starts_at"])
        assertEquals(JsonPrimitive("2027-06-18T21:30:00.000Z"), created["ends_at"])
        assertNull(created["start_date"])
        assertEquals(
            """{"freq":"weekly","interval":1,"byweekday":["we","fr"],"until":"2027-06-17"}""",
            plan
                .last()
                .fields!!
                .getValue("recurrence")
                .toString(),
        )
    }

    @Test
    fun `as excecoes seguintes passam para a serie nova`() {
        val day = date("2027-06-18")
        val later = EventException("x", swim.id, date("2027-06-23"), cancelled = true)
        val before = draftOf(swim, instanceOf(swim, listOf(later), day))
        val after = before.copy(location = "Clube")

        val plan = savePlan(swim, listOf(later), day, before, after, Scope.Following)

        assertEquals(listOf(EVENT, EVENT_EXCEPTION, EVENT_EXCEPTION, EVENT), plan.map { it.entity })
        assertEquals(JsonPrimitive("new"), plan[1].fields!!["event_id"])
        assertEquals(Operation(EVENT_EXCEPTION, "x", null), plan[2])
    }

    @Test
    fun `mudar o dia da quarta leva o dia da semana junto`() {
        val day = date("2027-06-16")
        val before = draftOf(swim, instanceOf(swim, emptyList(), day))
        val after = before.moveStart(date = date("2027-06-17"))

        val created = savePlan(swim, emptyList(), day, before, after, Scope.Following).first().fields!!

        assertEquals(JsonPrimitive("2027-06-17T20:00:00.000Z"), created["starts_at"])
        assertEquals(
            """{"freq":"weekly","interval":1,"byweekday":["th","fr"],"until":"2027-12-18"}""",
            created.getValue("recurrence").toString(),
        )
    }

    @Test
    fun `deixar de repetir daqui em diante nao leva excecoes`() {
        val day = date("2027-06-18")
        val later = EventException("x", swim.id, date("2027-06-23"), cancelled = true)
        val before = draftOf(swim, instanceOf(swim, listOf(later), day))

        val plan = savePlan(swim, listOf(later), day, before, before.copy(repeat = null), Scope.Following)

        assertEquals(listOf(null, "x", swim.id), plan.map { it.id })
        assertNull(plan.first().fields!!["recurrence"])
    }

    @Test
    fun `com numero de vezes, mudar os dias fica com as que faltam`() {
        val counted = swim.copy(recurrence = swim.recurrence!!.copy(until = null, count = 10))
        val day = date("2027-06-16")
        val before = draftOf(counted, instanceOf(counted, emptyList(), day))
        val after = before.copy(repeat = before.repeat!!.copy(byweekday = setOf(DayOfWeek.WEDNESDAY)))

        val created = savePlan(counted, emptyList(), day, before, after, Scope.Following).first().fields!!

        assertEquals(
            """{"freq":"weekly","interval":1,"byweekday":["we"],"count":8}""",
            created.getValue("recurrence").toString(),
        )
    }

    @Test
    fun `so este guarda apenas o que difere da serie`() {
        val day = date("2027-06-11")
        val before = draftOf(swim, instanceOf(swim, emptyList(), day))

        val plan = savePlan(swim, emptyList(), day, before, before.copy(title = "Natação livre"), Scope.This)

        assertEquals(setOf("event_id", "occurrence_date", "cancelled", "title"), plan.single().fields!!.keys)
    }

    @Test
    fun `participantes e repeticao so mudam na serie`() {
        val day = date("2027-06-18")
        val before = draftOf(swim, instanceOf(swim, emptyList(), day))

        val options = scopes(swim, day, before, before.copy(participantIds = emptyList()))

        assertEquals(listOf(Scope.Following, Scope.All), options)
        assertEquals(listOf(Scope.This, Scope.All), scopes(swim, date("2027-06-09")))
    }

    @Test
    fun `criterio 7 - o filtro escola mostra a reuniao e nao a natacao`() {
        assertEquals(
            listOf("2027-06-15 19:00 Reunião de pais"),
            titles(listOf(swim, parents), "2027-06-14", "2027-06-20", filter = AgendaFilter(tagId = "escola")),
        )
        assertEquals("Nada de escola nesta semana.", filterEmptyText(listOf("escola"), "nesta semana"))
    }

    @Test
    fun `criterio 9 - em Lisboa a hora convertida e a original`() {
        val lisbon = ZoneId.of("Europe/Lisbon")
        val instance = instanceOf(parents, emptyList(), date("2027-06-15"))

        assertEquals(
            "terça, 15/06/2027, 23:00 às 00:00 (19:00 em São Paulo)",
            whenText(instance, parents, lisbon),
        )
    }

    private fun parties(
        people: List<LocalRow>,
        from: String,
        to: String,
        filter: AgendaFilter = AgendaFilter(),
    ) = birthdays(people, date(from), date(to), filter).map { "${it.date} ${it.title}" }

    @Test
    fun `criterio 5 - o aniversario aparece sem nenhum evento gravado`() {
        val days =
            agendaDays(emptyList(), emptyList(), date("2027-07-01"), date("2027-07-31"), HOME, people = listOf(clara))

        assertEquals(
            listOf("2027-07-21 Aniversário de Clara · 10 anos"),
            days.flatMap { day -> day.birthdays.map { "${day.date} ${it.title}" } },
        )
    }

    @Test
    fun `criterio 6 - nascido em 29 de fevereiro faz em 28 em 2027`() {
        val uncle = born("p-paulo", "Tio Paulo", "2016-02-29")

        assertEquals(
            listOf("2027-02-28 Aniversário de Tio Paulo · 11 anos"),
            parties(listOf(uncle), "2027-02-01", "2027-02-28"),
        )
    }

    @Test
    fun `o filtro de etiqueta tira os aniversarios e o de pessoa deixa so o dela`() {
        val ana = born("p-ana", "Ana", "1989-07-05")
        val nobody = born("p-x", "Sem data", null)
        val people = listOf(clara, ana, nobody)

        assertEquals(2, parties(people, "2027-07-01", "2027-07-31").size)
        assertEquals(
            listOf("2027-07-05 Aniversário de Ana · 38 anos"),
            parties(people, "2027-07-01", "2027-07-31", AgendaFilter(personId = "p-ana")),
        )
        assertEquals(emptyList(), parties(people, "2027-07-01", "2027-07-31", AgendaFilter(tagId = "escola")))
    }

    @Test
    fun `o primeiro aniversario diz 1 ano`() {
        assertEquals(
            listOf("2027-06-10 Aniversário de Bia · 1 ano"),
            parties(listOf(born("p-bia", "Bia", "2026-06-10")), "2027-06-01", "2027-06-30"),
        )
    }

    @Test
    fun `proximos eventos sao os da pessoa e o aniversario dela`() {
        val test =
            Event(
                id = "prova",
                title = "Prova de matemática",
                allDay = true,
                startDate = date("2027-06-17"),
                endDate = date("2027-06-17"),
                participantIds = listOf("p-clara"),
            )
        val dinner = test.copy(id = "jantar", title = "Jantar na avó", participantIds = emptyList())
        // Quinta, 10/06, 12:00 na casa: a natação de quarta já passou.
        val now = Instant.parse("2027-06-10T15:00:00Z")

        val next = upcoming(listOf(swim, parents, test, dinner), emptyList(), clara, now, HOME)

        assertEquals(
            listOf(
                "Natação da Clara · sex, 11/06 · 17:00",
                "Natação da Clara · qua, 16/06 · 17:00",
                "Prova de matemática · qui, 17/06 · Dia todo",
            ),
            next.map { "${it.title} · ${it.support}" },
        )
        assertEquals(
            listOf("Aniversário de Clara · 10 anos · qua, 21/07 · Dia todo"),
            upcoming(emptyList(), emptyList(), clara, now, HOME).map { "${it.title} · ${it.support}" },
        )
    }

    @Test
    fun `o que esta acontecendo ainda conta e o que terminou nao`() {
        val during = Instant.parse("2027-06-09T20:30:00Z")
        val after = Instant.parse("2027-06-09T21:00:00Z")

        assertEquals(date("2027-06-09"), upcoming(listOf(swim), emptyList(), clara, during, HOME).first().date)
        assertEquals(date("2027-06-11"), upcoming(listOf(swim), emptyList(), clara, after, HOME).first().date)
    }

    @Test
    fun `sem titulo ou com fim antes do inicio nao salva`() {
        val draft = EventDraft(title = "x", startDate = date("2027-06-10"))

        assertNull(draftProblem(draft))
        assertNotNull(draftProblem(draft.copy(title = " ")))
        assertEquals("O fim precisa ser depois do início.", draftProblem(draft.copy(endTime = LocalTime.of(9, 0))))
        assertEquals(draft, unpackEventDraft(draft.pack()))
    }

    @Test
    fun `etiqueta com o mesmo nome sem acento nem caixa nao entra`() {
        val health = LocalRow("e-saude", mapOf("name" to JsonPrimitive("saúde")), entity = TAG)

        assertEquals("Já existe uma etiqueta com esse nome.", tagProblem(listOf(health), null, "Saude"))
        assertNull(tagProblem(listOf(health), "e-saude", "Saúde"))
    }
}
