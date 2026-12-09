package lar.app.today

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import lar.app.agenda.AgendaItem
import lar.app.agenda.Birthday
import lar.app.agenda.Event
import lar.app.agenda.agendaDays
import lar.app.agenda.agendaEvent
import lar.app.agenda.agendaException
import lar.app.agenda.days
import lar.app.agenda.weekdayName
import lar.app.documents.documentName
import lar.app.documents.documentPeople
import lar.app.documents.expiresOn
import lar.app.documents.expiring
import lar.app.documents.expiringText
import lar.app.documents.peopleText
import lar.app.lists.archived
import lar.app.lists.checked
import lar.app.lists.orderLists
import lar.app.people.ids
import lar.app.people.shownName
import lar.app.reminders.FROM_DOCUMENT
import lar.app.reminders.ReminderData
import lar.app.reminders.ReminderLine
import lar.app.reminders.listing
import lar.app.reminders.origin
import lar.app.reminders.recipients
import lar.app.sync.LocalRow
import lar.app.tasks.allDoneToday
import lar.app.tasks.currentTasks
import lar.app.tasks.done
import lar.app.tasks.dueDate
import lar.app.tasks.homeNow
import lar.app.tasks.orderTasks
import lar.app.tasks.recurrence
import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.Locale

// As regras de docs/modulos/hoje.md, as mesmas da web (today-rules.ts). A tela só desenha o que sai
// daqui.

/** Quantas linhas um cartão mostra antes de "Ver tudo". */
const val CARD_LINES = 3

/** Quantos dias à frente "Próximos dias" e "Próximas tarefas" olham. */
const val COMING_DAYS = 7L

data class TodayData(
    val userId: String?,
    val users: List<LocalRow> = emptyList(),
    val people: List<LocalRow> = emptyList(),
    val groups: List<LocalRow> = emptyList(),
    val events: List<LocalRow> = emptyList(),
    val exceptions: List<LocalRow> = emptyList(),
    val tasks: List<LocalRow> = emptyList(),
    val completions: List<LocalRow> = emptyList(),
    val reminders: List<LocalRow> = emptyList(),
    val acks: List<LocalRow> = emptyList(),
    val documents: List<LocalRow> = emptyList(),
    val documentTypes: List<LocalRow> = emptyList(),
    val lists: List<LocalRow> = emptyList(),
    val items: List<LocalRow> = emptyList(),
    /** Há uma versão nova do app na casa. */
    val update: Boolean = false,
)

/** Uma linha de Avisos: a versão nova do app, um documento vencendo ou uma tarefa atrasada. */
sealed interface Alert {
    data object Update : Alert

    data class Expiring(
        val documentId: String,
        val text: String,
    ) : Alert

    data class Late(
        val task: LocalRow,
    ) : Alert
}

data class ShoppingLine(
    val listId: String,
    val text: String,
)

/** Uma linha de Próximos dias. */
sealed interface Coming {
    val date: LocalDate

    data class Party(
        override val date: LocalDate,
        val birthday: Birthday,
    ) : Coming

    /** `until` é o último dia do que dura mais de um. */
    data class Meeting(
        override val date: LocalDate,
        val item: AgendaItem,
        val until: LocalDate? = null,
    ) : Coming
}

data class Today(
    val alerts: List<Alert>,
    val birthdays: List<Birthday>,
    val events: List<AgendaItem>,
    /** As de prazo hoje, ainda abertas, na ordem de quem faz. */
    val tasks: List<LocalRow>,
    /** Nada esperando e algo feito hoje: o cartão sem linhas diz "Tudo feito por hoje.". */
    val allDone: Boolean,
    /** As que dá para adiantar: dos próximos dias, sem repetição. */
    val nextTasks: List<LocalRow>,
    val reminders: List<ReminderLine>,
    val shopping: List<ShoppingLine>,
    /** De amanhã até daqui a 7 dias. */
    val coming: List<Coming>,
)

private val FEMININE = setOf("cnh", "carteirinha", "carteira", "certidão")

private fun yours(name: String): String {
    val first = name.substringBefore(' ').lowercase()
    return if (first in FEMININE || first.endsWith("a")) "Sua $name" else "Seu $name"
}

private fun expiringAlert(
    document: LocalRow,
    data: TodayData,
    myPersonId: String?,
    today: LocalDate,
): Alert.Expiring {
    val name = documentName(document, data.documentTypes)
    val personIds = document.ids("person_ids")
    val owners = documentPeople(document, data.people)
    // "Sua CNH" só quando o documento é só meu; dividido, "Contrato de Ana e Bruno".
    val subject =
        when {
            personIds.size == 1 && personIds.first() == myPersonId -> yours(name)
            owners.isNotEmpty() -> "$name de ${peopleText(owners.map(::shownName))}"
            else -> name
        }
    val days = ChronoUnit.DAYS.between(today, document.expiresOn())
    val rest = if (days < 0) "venceu" else expiringText(days)
    return Alert.Expiring(document.id, "$subject $rest")
}

fun todayOf(
    data: TodayData,
    now: Instant,
    zone: ZoneId,
    onlyMine: Boolean,
): Today {
    val today = homeNow(now).toLocalDate()
    val userId = data.userId
    val me = data.users.find { it.id == userId }?.text("person_id")
    val myGroups =
        data.groups
            .filter { me in it.ids("member_person_ids") }
            .map { it.id }
            .toSet()

    fun myTask(task: LocalRow) =
        !onlyMine || (me != null && task.text("assignee_person_id") == me) || task.text("assignee_group_id") in myGroups

    // Sem participantes é da família toda, e a família sou eu também (agenda.md).
    fun myEvent(event: Event) =
        !onlyMine ||
            (event.participantIds.isEmpty() && event.groupIds.isEmpty()) ||
            me in event.participantIds ||
            event.groupIds.any { it in myGroups }

    val mine = currentTasks(data.tasks, data.completions).filter(::myTask)
    val open = orderTasks(mine.filter { !it.done() })
    // Da lista crua: a série que acabou hoje some de `mine`, e a conclusão dela ainda conta.
    val mineIds =
        data.tasks
            .filter(::myTask)
            .map { it.id }
            .toSet()

    val warned =
        data.reminders
            .filter { it.origin() == FROM_DOCUMENT && userId in it.recipients() }
            .mapNotNull { it.text("linked_id") }
            .toSet()
    val papers =
        expiring(data.documents, data.documentTypes, today)
            .filter { it.id in warned }
            .map { expiringAlert(it, data, me, today) }
    val late = open.filter { task -> task.dueDate()?.let { it < today } == true }.map { Alert.Late(it) }

    val events = data.events.mapNotNull { it.agendaEvent() }
    val exceptions = data.exceptions.mapNotNull { it.agendaException() }
    val last = today.plusDays(COMING_DAYS)
    val days = agendaDays(events, exceptions, today, last, zone, people = data.people)
    val day = days.first()

    fun myBirthday(one: Birthday) = !onlyMine || one.person.id == me

    // O que dura vários dias aparece uma vez, e o que já está em hoje não se repete aqui.
    val seen = day.items.map { it.event.id to it.instance.date }.toMutableSet()
    val coming =
        days.drop(1).flatMap { next ->
            val parties = next.birthdays.filter(::myBirthday).map { Coming.Party(next.date, it) }
            val meetings =
                next.items
                    .filter { myEvent(it.event) && seen.add(it.event.id to it.instance.date) }
                    .map { item ->
                        val end =
                            item.instance.span
                                .days(zone)
                                .second
                        Coming.Meeting(next.date, item, end.takeIf { it > next.date })
                    }
            parties + meetings
        }

    val ownerOrder =
        compareBy<LocalRow> { task ->
            val person = data.people.find { it.id == task.text("assignee_person_id") }
            val group = data.groups.find { it.id == task.text("assignee_group_id") }
            person?.let { shownName(it).lowercase() }
                ?: group?.text("name")?.lowercase()
                // Sem dono, por último.
                ?: "￿"
        }

    val reminderData =
        ReminderData(
            data.reminders,
            data.acks,
            data.events,
            data.exceptions,
            data.tasks,
            data.completions,
            data.people,
            data.documents,
            data.documentTypes,
        )
    val reminders =
        if (userId == null) {
            emptyList()
        } else {
            // Só o que ainda vai tocar para mim, nos dois filtros.
            listing(reminderData, userId, now, zone, onlyMine = true, birthdays = false)
                .today
                .filter { it.status == null && it.firing.at >= now }
        }

    val shopping =
        orderLists(data.lists)
            .filter { it.text("kind") == "shopping" && !it.archived() }
            .mapNotNull { list ->
                val count = data.items.count { it.text("list_id") == list.id && !it.checked() }
                if (count == 0) {
                    null
                } else {
                    val unit = if (count == 1) "item" else "itens"
                    ShoppingLine(list.id, "${list.text("name").orEmpty()}: $count $unit")
                }
            }

    return Today(
        // A versão nova vem primeiro, para não sumir atrás do "Ver tudo".
        alerts = listOfNotNull(Alert.Update.takeIf { data.update }) + papers + late,
        birthdays = day.birthdays.filter(::myBirthday),
        events = day.items.filter { myEvent(it.event) },
        // `sortedWith` é estável: dentro de cada um, vale a ordem pela hora.
        tasks = open.filter { it.dueDate() == today }.sortedWith(ownerOrder),
        allDone = allDoneToday(mine, now, data.completions.filter { it.text("task_id") in mineIds }),
        // A que repete não se adianta: marcar a de hoje faria surgir a de amanhã.
        nextTasks =
            open.filter { task ->
                task.recurrence() == null && task.dueDate()?.let { it > today && it <= last } == true
            },
        reminders = reminders,
        shopping = shopping,
        coming = coming,
    )
}

private val DAY_MONTH = DateTimeFormatter.ofPattern("dd/MM")

/** "sex, 11/06". */
fun shortDay(date: LocalDate): String = "${weekdayName(date).take(3)}, ${DAY_MONTH.format(date)}"

fun greeting(
    now: Instant,
    name: String?,
): String {
    val word =
        when (homeNow(now).hour) {
            in 5..11 -> "Bom dia"
            in 12..17 -> "Boa tarde"
            else -> "Boa noite"
        }
    return if (name == null) word else "$word, $name"
}

private val LONG_DATE = DateTimeFormatter.ofPattern("EEEE, d 'de' MMMM", Locale.forLanguageTag("pt-BR"))

/** "Quinta, 10 de junho". */
fun longDate(now: Instant): String =
    LONG_DATE.format(homeNow(now)).replace("-feira", "").replaceFirstChar { it.uppercase() }

fun nothingToday(now: Instant): String {
    val part =
        when (homeNow(now).hour) {
            in 5..11 -> "a manhã"
            in 12..17 -> "a tarde"
            else -> "a noite"
        }
    return "Nada para hoje. Aproveite $part."
}

/** Um aviso do cartão Administração, como a casa manda. */
data class AdminAlert(
    val kind: String,
    val since: String? = null,
    val days: Int? = null,
    val pct: Int? = null,
)

/** Nulo no aviso que este app ainda não conhece. */
fun adminText(alert: AdminAlert): String? =
    when (alert.kind) {
        "status_missing" -> "Não encontrei a situação do backup. Confira o serviço de backup no servidor."
        "backup_failed" -> "O backup de hoje falhou"
        "backup_stale" -> {
            val day =
                alert.since?.let { since ->
                    runCatching { DAY_MONTH.format(homeNow(OffsetDateTime.parse(since).toInstant())) }.getOrNull()
                }
            if (day == null) "O backup está parado" else "O backup não roda desde $day"
        }
        "b2_over_limit" -> "O backup no B2 passou de 10 GB"
        "hd_stale" -> "O HD do backup está sem cópia há ${alert.days} dias"
        "hd_never" -> "O HD do backup ainda não recebeu nenhuma cópia"
        "disk_high" -> "Disco do servidor em ${alert.pct}%"
        "restore_test_late" -> "O teste de restauração está atrasado"
        else -> null
    }

fun packAlerts(alerts: List<AdminAlert>): String =
    JsonArray(
        alerts.map { alert ->
            JsonObject(
                mapOf(
                    "kind" to JsonPrimitive(alert.kind),
                    "since" to (alert.since?.let(::JsonPrimitive) ?: JsonNull),
                    "days" to (alert.days?.let(::JsonPrimitive) ?: JsonNull),
                    "pct" to (alert.pct?.let(::JsonPrimitive) ?: JsonNull),
                ),
            )
        },
    ).toString()

fun unpackAlerts(packed: String?): List<AdminAlert> =
    runCatching {
        (Json.parseToJsonElement(packed ?: "[]") as JsonArray).map { element ->
            val fields = element.jsonObject

            fun text(name: String) = (fields[name] as? JsonPrimitive)?.contentOrNull
            AdminAlert(text("kind").orEmpty(), text("since"), text("days")?.toInt(), text("pct")?.toInt())
        }
    }.getOrDefault(emptyList())

/** "Situação de hoje, 07:40": de quando é o que o celular guardou. */
fun statusAge(
    at: Long,
    now: Instant,
): String {
    val then = homeNow(Instant.ofEpochMilli(at))
    val clock = DateTimeFormatter.ofPattern("HH:mm").format(then)
    val day = if (then.toLocalDate() == homeNow(now).toLocalDate()) "hoje" else DAY_MONTH.format(then)
    return "Situação de $day, $clock"
}
