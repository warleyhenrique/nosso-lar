package lar.app

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import lar.app.tasks.Freq
import lar.app.tasks.Recurrence
import lar.app.tasks.toJson
import lar.app.today.AdminAlert
import lar.app.today.Alert
import lar.app.today.Coming
import lar.app.today.HomeModule
import lar.app.today.NextUp
import lar.app.today.TodayData
import lar.app.today.adminText
import lar.app.today.greeting
import lar.app.today.homeModules
import lar.app.today.leftToday
import lar.app.today.longDate
import lar.app.today.nextOwner
import lar.app.today.nextUp
import lar.app.today.nothingToday
import lar.app.today.packAlerts
import lar.app.today.shortDay
import lar.app.today.situationText
import lar.app.today.todayOf
import lar.app.today.unpackAlerts
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNull

// Os critérios de docs/modulos/hoje.md, com os mesmos casos da web (today-rules.test.ts).

private val ZONE = ZoneId.of("America/Sao_Paulo")

/** Quinta, 10/06/2027, 09:00 na casa. */
private val THURSDAY = Instant.parse("2027-06-10T12:00:00Z")
private val FRIDAY = Instant.parse("2027-06-11T12:00:00Z")

private fun row(
    id: String,
    vararg values: Pair<String, String>,
) = localRow(id, *values.map { (field, value) -> field to (JsonPrimitive(value) as JsonElement) }.toTypedArray())

private val trash =
    localRow(
        "t-lixo",
        "title" to text("Levar o lixo reciclável"),
        "assignee_person_id" to text("p-bruno"),
        "due_date" to text("2027-06-10"),
        "recurrence" to Recurrence(Freq.Weekly).toJson(),
    )

private val house =
    TodayData(
        userId = "u-ana",
        users = listOf(row("u-ana", "person_id" to "p-ana"), row("u-bruno", "person_id" to "p-bruno")),
        people =
            listOf(
                row("p-ana", "name" to "Ana Souza"),
                row("p-bruno", "name" to "Bruno Souza"),
                row("p-clara", "name" to "Clara Souza", "birth_date" to "2018-06-11"),
            ),
        groups = listOf(localRow("g-pais", "name" to text("pais"), "member_person_ids" to texts("p-ana", "p-bruno"))),
        events =
            listOf(
                localRow(
                    "e-natacao",
                    "title" to text("Natação da Clara"),
                    "starts_at" to text("2027-06-11T19:30:00Z"),
                    "ends_at" to text("2027-06-11T20:30:00Z"),
                    "participant_ids" to texts("p-clara"),
                ),
                localRow(
                    "e-reuniao",
                    "title" to text("Reunião de pais"),
                    "starts_at" to text("2027-06-11T22:00:00Z"),
                    "ends_at" to text("2027-06-11T23:00:00Z"),
                    "group_ids" to texts("g-pais"),
                ),
            ),
        tasks =
            listOf(
                trash,
                row(
                    "t-agenda",
                    "title" to "Assinar a agenda escolar",
                    "assignee_person_id" to "p-ana",
                    "due_date" to "2027-06-11",
                ),
                row("t-velha", "title" to "Pagar a luz", "due_date" to "2027-06-08"),
            ),
        reminders =
            listOf(
                localRow(
                    "r-roupa",
                    "title" to text("Tirar a roupa da máquina"),
                    "fires_at" to text("2027-06-10T23:00:00Z"),
                    "recipient_user_ids" to texts("u-bruno"),
                ),
                localRow(
                    "r-cnh",
                    "origin" to text("expiry"),
                    "linked_id" to text("d-cnh"),
                    "recipient_user_ids" to texts("u-ana"),
                ),
            ),
        documentTypes = listOf(row("cnh", "name" to "CNH", "notice_days" to "60")),
        documents =
            listOf(
                localRow(
                    "d-cnh",
                    "person_ids" to texts("p-ana"),
                    "type_id" to text("cnh"),
                    "expires_on" to text("2027-07-20"),
                ),
            ),
        lists = listOf(row("l-mercado", "name" to "Mercado", "kind" to "shopping")),
        items =
            listOf(
                row("i-1", "list_id" to "l-mercado", "text" to "Leite"),
                row("i-2", "list_id" to "l-mercado", "text" to "Pão"),
                row("i-3", "list_id" to "l-mercado", "text" to "Café", "checked" to "true"),
            ),
    )

private val bruno = house.copy(userId = "u-bruno")

private fun List<lar.app.sync.LocalRow>.titles() = map { it.text("title") }

private fun Coming.title() =
    when (this) {
        is Coming.Party -> birthday.title
        is Coming.Meeting -> item.instance.title
    }

class TodayRulesTest {
    @Test
    fun `criterio 1, o Bruno ve o lixo e a roupa`() {
        val today = todayOf(bruno, THURSDAY, ZONE, onlyMine = false)
        assertEquals(listOf<String?>("Levar o lixo reciclável"), today.tasks.titles())
        assertEquals(listOf("Tirar a roupa da máquina"), today.reminders.map { it.firing.title })
    }

    @Test
    fun `documento dividido diz de quem e - Sua so quando e so meu`() {
        val shared =
            house.documents.single().copy(
                values =
                    house.documents.single().values + ("person_ids" to texts("p-ana", "p-bruno")),
            )
        val data = house.copy(documents = listOf(shared))
        val mine = todayOf(data, THURSDAY, ZONE, onlyMine = false).alerts.filterIsInstance<Alert.Expiring>()
        assertEquals(listOf("CNH de Ana e Bruno vence em 40 dias"), mine.map { it.text })
    }

    @Test
    fun `criterio 2, a CNH aparece para a Ana e nao para o Bruno`() {
        val mine = todayOf(house, THURSDAY, ZONE, onlyMine = false).alerts.filterIsInstance<Alert.Expiring>()
        assertEquals(listOf("Sua CNH vence em 40 dias"), mine.map { it.text })
        val his = todayOf(bruno, THURSDAY, ZONE, onlyMine = false).alerts.filterIsInstance<Alert.Expiring>()
        assertEquals(emptyList(), his)
    }

    @Test
    fun `a atrasada de outro dia vai para os Avisos, e o filtro vale nela`() {
        val family = todayOf(house, THURSDAY, ZONE, onlyMine = false)
        assertEquals(
            listOf<String?>("Pagar a luz"),
            family.alerts.filterIsInstance<Alert.Late>().map { it.task.text("title") },
        )
        val mine = todayOf(house, THURSDAY, ZONE, onlyMine = true)
        assertEquals(emptyList(), mine.alerts.filterIsInstance<Alert.Late>())
    }

    @Test
    fun `criterio 7, So eu da Ana na sexta`() {
        val mine = todayOf(house, FRIDAY, ZONE, onlyMine = true)
        assertEquals(listOf<String?>("Assinar a agenda escolar"), mine.tasks.titles())
        // A reunião é do grupo dela; a natação é só da Clara, e ser responsável não conta.
        assertEquals(listOf("Reunião de pais"), mine.events.map { it.instance.title })
        assertEquals(emptyList(), mine.birthdays)
        val family = todayOf(house, FRIDAY, ZONE, onlyMine = false)
        assertEquals(listOf("Natação da Clara", "Reunião de pais"), family.events.map { it.instance.title })
        assertEquals(1, family.birthdays.size)
    }

    @Test
    fun `compras conta so o que falta pegar`() {
        val shopping = todayOf(house, THURSDAY, ZONE, onlyMine = true).shopping
        assertEquals(listOf("Mercado: 2 itens"), shopping.map { it.text })
    }

    @Test
    fun `criterio 5, a que repete marcada sai de hoje`() {
        // Quem apaga a conclusão no "Desfazer" é o ViewModel, no banco.
        val done = row("c-1", "task_id" to "t-lixo", "occurrence_date" to "2027-06-10")
        val after = todayOf(bruno.copy(completions = listOf(done)), THURSDAY, ZONE, onlyMine = false)
        assertEquals(emptyList(), after.tasks)
    }

    @Test
    fun `So eu mostra o evento da familia toda`() {
        val party =
            localRow(
                "e-churrasco",
                "title" to text("Churrasco"),
                "starts_at" to text("2027-06-10T22:00:00Z"),
                "ends_at" to text("2027-06-10T23:00:00Z"),
            )
        val mine = todayOf(house.copy(events = listOf(party)), THURSDAY, ZONE, onlyMine = true)
        assertEquals(listOf("Churrasco"), mine.events.map { it.instance.title })
    }

    @Test
    fun `proximos dias vai de amanha ate daqui a 7, com o aniversario primeiro`() {
        val family = todayOf(house, THURSDAY, ZONE, onlyMine = false).coming
        assertEquals(
            listOf("Aniversário de Clara · 9 anos", "Natação da Clara", "Reunião de pais"),
            family.map { it.title() },
        )
        val mine = todayOf(house, THURSDAY, ZONE, onlyMine = true).coming
        assertEquals(listOf("Reunião de pais"), mine.map { it.title() })
        assertEquals("sex, 11/06", shortDay(mine.single().date))
    }

    @Test
    fun `criterio 11, o aniversario de Clara em 21 de julho`() {
        val clara = row("p-clara", "name" to "Clara Souza", "birth_date" to "2017-07-21")
        val data = house.copy(people = listOf(clara), events = emptyList())
        val july = Instant.parse("2027-07-15T12:00:00Z")
        val family = todayOf(data, july, ZONE, onlyMine = false).coming
        assertEquals(listOf("Aniversário de Clara · 10 anos"), family.map { it.title() })
        assertEquals(LocalDate.parse("2027-07-21"), family.single().date)
        assertEquals(emptyList(), todayOf(data, july, ZONE, onlyMine = true).coming)
    }

    @Test
    fun `o de varios dias aparece uma vez, e o que ja esta em hoje nao repete`() {
        fun days(
            id: String,
            title: String,
            from: String,
            to: String,
        ) = localRow(
            id,
            "title" to text(title),
            "all_day" to JsonPrimitive(true),
            "start_date" to text(from),
            "end_date" to text(to),
        )
        val events =
            listOf(
                days("e-viagem", "Viagem", "2027-06-12", "2027-06-14"),
                days("e-obra", "Obra", "2027-06-09", "2027-06-15"),
                days("e-longe", "Daqui a 8", "2027-06-18", "2027-06-18"),
            )
        val data = house.copy(events = events, people = emptyList())
        val coming = todayOf(data, THURSDAY, ZONE, onlyMine = false).coming
        assertEquals(listOf("Viagem"), coming.map { it.title() })
        assertEquals(LocalDate.parse("2027-06-14"), (coming.single() as Coming.Meeting).until)
    }

    @Test
    fun `proximas tarefas sem as que repetem nem as de depois dos 7 dias`() {
        val far = row("t-cnh", "title" to "Renovar a CNH", "due_date" to "2027-07-15", "assignee_person_id" to "p-ana")
        val mine = todayOf(house.copy(tasks = house.tasks + far), THURSDAY, ZONE, onlyMine = true)
        assertEquals(listOf<String?>("Assinar a agenda escolar"), mine.nextTasks.titles())
        // O lixo, marcado hoje, volta só na semana que vem, e não como algo a adiantar.
        val done =
            row("c-1", "task_id" to "t-lixo", "occurrence_date" to "2027-06-10", "done_at" to "2027-06-10T11:00:00Z")
        val after = todayOf(bruno.copy(completions = listOf(done)), THURSDAY, ZONE, onlyMine = true)
        assertEquals(emptyList(), after.nextTasks)
        assertEquals(true, after.allDone)
        assertEquals(false, mine.allDone)
    }

    @Test
    fun `saudacao e data no fuso da casa`() {
        assertEquals("Bom dia, Ana", greeting(THURSDAY, "Ana"))
        assertEquals("Boa tarde, Ana", greeting(Instant.parse("2027-06-10T15:00:00Z"), "Ana"))
        assertEquals("Boa noite", greeting(Instant.parse("2027-06-10T07:59:00Z"), null))
        assertEquals("Quinta, 10 de junho", longDate(THURSDAY))
        assertEquals("Nada para hoje. Aproveite a manhã.", nothingToday(THURSDAY))
    }

    @Test
    fun `criterios 3 e 4, os textos do cartao Administracao`() {
        val alerts = listOf(AdminAlert("backup_failed"), AdminAlert("disk_high", pct = 82))
        assertEquals(alerts, unpackAlerts(packAlerts(alerts)))
        assertEquals(
            listOf("O backup de hoje falhou", "Disco do servidor em 82%"),
            alerts.mapNotNull(::adminText),
        )
        assertEquals(
            "O backup não roda desde 08/06",
            adminText(AdminAlert("backup_stale", since = "2027-06-08T23:30-03:00")),
        )
        // Um aviso que este app não conhece não vira linha.
        assertNull(adminText(AdminAlert("algo_novo")))
        assertEquals(emptyList(), unpackAlerts("não é JSON"))
    }

    // ADR 0045: a frase de situação, o "A seguir" e a grade de módulos.

    @Test
    fun `a frase conta o que ainda falta hoje`() {
        // Quinta, 09:00: o lixo do Bruno e a roupa das 20:00.
        val thursday = todayOf(bruno, THURSDAY, ZONE, onlyMine = false)
        assertEquals("2 coisas pra hoje.", situationText(leftToday(thursday, THURSDAY)))
        // Sexta, 17:00: a natação (16:30 às 17:30) ainda está acontecendo; a reunião é às 19:00.
        val five = Instant.parse("2027-06-11T20:00:00Z")
        val friday = todayOf(house, five, ZONE, onlyMine = false)
        assertEquals(listOf("Natação da Clara", "Reunião de pais"), friday.events.map { it.instance.title })
        assertEquals(3, leftToday(friday, five))
        // Às 19:30 a natação já acabou e a reunião (19:00 às 20:00), não.
        val late = Instant.parse("2027-06-11T22:30:00Z")
        assertEquals(2, leftToday(todayOf(house, late, ZONE, onlyMine = false), late))
    }

    @Test
    fun `frase de situacao`() {
        assertEquals("Nada pra hoje.", situationText(0))
        assertEquals("1 coisa pra hoje.", situationText(1))
        assertEquals("4 coisas pra hoje.", situationText(4))
    }

    @Test
    fun `a seguir e o lembrete ou o evento mais perto que ainda nao comecou`() {
        val thursday = todayOf(bruno, THURSDAY, ZONE, onlyMine = false)
        val ring = assertIs<NextUp.Ring>(nextUp(thursday, THURSDAY))
        assertEquals("Tirar a roupa da máquina", ring.line.firing.title)
        assertEquals(Instant.parse("2027-06-10T23:00:00Z"), ring.at)

        val friday = todayOf(house, FRIDAY, ZONE, onlyMine = false)
        val swim = assertIs<NextUp.Meeting>(nextUp(friday, FRIDAY))
        assertEquals("Natação da Clara", swim.item.instance.title)
        assertEquals("Clara", nextOwner(swim, house))
        // Com a natação começada, o próximo é a reunião, dos pais.
        val five = Instant.parse("2027-06-11T20:00:00Z")
        val meeting = assertIs<NextUp.Meeting>(nextUp(todayOf(house, five, ZONE, onlyMine = false), five))
        assertEquals("Reunião de pais", meeting.item.instance.title)
        assertEquals("pais", nextOwner(meeting, house))
    }

    @Test
    fun `sem nada mais hoje, nao ha a seguir`() {
        val night = Instant.parse("2027-06-11T22:30:00Z")
        val friday = todayOf(house, night, ZONE, onlyMine = false)
        // A reunião começou às 19:00: ainda conta na frase, mas não é "a seguir".
        assertNull(nextUp(friday, night))
        val nobody = house.copy(events = listOf(house.events.last().let { it.copy(values = it.values - "group_ids") }))
        val alone = assertIs<NextUp.Meeting>(nextUp(todayOf(nobody, FRIDAY, ZONE, onlyMine = false), FRIDAY))
        assertEquals("Família toda", nextOwner(alone, nobody))
    }

    @Test
    fun `a grade mostra os modulos com a contagem curta`() {
        val appointment =
            row("a-dentista", "person_id" to "p-clara", "starts_at" to "2027-06-15T13:00:00Z")
        val past = row("a-velha", "person_id" to "p-clara", "starts_at" to "2027-05-01T13:00:00Z")
        val data = bruno.copy(appointments = listOf(appointment, past))
        val thursday = todayOf(data, THURSDAY, ZONE, onlyMine = false)
        val grid = homeModules(data, thursday, THURSDAY, child = false)
        assertEquals(
            listOf(
                HomeModule.Health to "1 consulta",
                HomeModule.Documents to "1 guardado",
                HomeModule.Reminders to "1 hoje",
                HomeModule.Family to "3 pessoas",
                HomeModule.Settings to null,
            ),
            grid.map { it.module to it.count },
        )
        val empty = TodayData(userId = "u-ana")
        assertEquals(
            listOf("Nada marcado", "Nenhum", "Nada hoje", "Ninguém", null),
            homeModules(empty, todayOf(empty, THURSDAY, ZONE, onlyMine = false), THURSDAY, child = false)
                .map { it.count },
        )
        // A criança não vê Saúde nem Documentos, como no "Mais".
        assertEquals(
            listOf(HomeModule.Reminders, HomeModule.Family, HomeModule.Settings),
            homeModules(data, thursday, THURSDAY, child = true).map { it.module },
        )
    }

    @Test
    fun `familia conta so quem mora na casa`() {
        val away = localRow("p-vo", "name" to text("Vó Lúcia"), "lives_here" to JsonPrimitive(false))
        val data = house.copy(people = house.people + away)
        val family = homeModules(data, todayOf(data, THURSDAY, ZONE, onlyMine = false), THURSDAY, child = false)
        assertEquals("3 pessoas", family.single { it.module == HomeModule.Family }.count)
    }
}
