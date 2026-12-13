package lar.app.today

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import lar.app.agenda.AgendaItem
import lar.app.agenda.Birthday
import lar.app.agenda.Event
import lar.app.agenda.Span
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
import lar.app.health.DoseState
import lar.app.health.HOME_ZONE
import lar.app.health.canMark
import lar.app.health.doseSituation
import lar.app.health.isChildAge
import lar.app.health.medicationMoments
import lar.app.health.medicationTitle
import lar.app.health.pendingDate
import lar.app.health.requestedDays
import lar.app.health.upcomingAppointments
import lar.app.lists.archived
import lar.app.lists.checked
import lar.app.lists.orderLists
import lar.app.people.ids
import lar.app.people.livesHere
import lar.app.people.shownName
import lar.app.reminders.FROM_DOCUMENT
import lar.app.reminders.FROM_MEDICATION
import lar.app.reminders.ReminderData
import lar.app.reminders.ReminderLine
import lar.app.reminders.listing
import lar.app.reminders.origin
import lar.app.reminders.recipients
import lar.app.sync.LocalRow
import lar.app.tasks.TaskDraft
import lar.app.tasks.TaskSource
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
    /** A saúde que a casa mandou a este celular (`canSeeHealth`). */
    val vaccinations: List<LocalRow> = emptyList(),
    val exams: List<LocalRow> = emptyList(),
    val medications: List<LocalRow> = emptyList(),
    val doses: List<LocalRow> = emptyList(),
    /** As consultas que a casa mandou: só as das pessoas cuja saúde o usuário vê. */
    val appointments: List<LocalRow> = emptyList(),
    val tags: List<LocalRow> = emptyList(),
    /** Há uma versão nova do app na casa. */
    val update: Boolean = false,
)

/** Vacina atrasada ou exame pedido há mais de 30 dias. `taskId` é a tarefa aberta já criada dele. */
data class HealthNotice(
    val kind: String,
    val personId: String,
    val sourceId: String,
    /** O nome da vacina ou do exame. */
    val item: String,
    val text: String,
    val taskId: String? = null,
)

/** Uma dose de hoje no cartão "Remédios de hoje". */
data class DoseLine(
    val medicationId: String,
    val personId: String,
    /** A hora da casa, que é a chave da dose. */
    val key: Instant,
    val title: String,
    val person: String,
    val state: DoseState,
    val taken: List<LocalRow> = emptyList(),
    /** "Tomei" e "Não tomou" a partir de 30 min antes. */
    val markable: Boolean = false,
)

/** Uma linha de Avisos: a versão nova do app, um documento vencendo, um aviso de saúde ou uma tarefa atrasada. */
sealed interface Alert {
    data object Update : Alert

    data class Expiring(
        val documentId: String,
        val text: String,
    ) : Alert

    data class Health(
        val notice: HealthNotice,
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
    /** As doses de hoje, a partir da primeira em aberto ou esquecida. */
    val doses: List<DoseLine>,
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

/** As doses de hoje, em ordem de hora. Ignora "Só eu": esconder a dose de uma criança é perigoso. */
fun doseLines(
    data: TodayData,
    now: Instant,
): List<DoseLine> {
    val today = homeNow(now).toLocalDate()
    val lines =
        data.medications
            .flatMap { medication ->
                val person =
                    data.people.find { it.id == medication.text("person_id") } ?: return@flatMap emptyList<DoseLine>()
                val reminder =
                    data.reminders.find { it.origin() == FROM_MEDICATION && it.text("linked_id") == medication.id }
                medicationMoments(medication, now, now, HOME_ZONE)
                    .filter { it.date == today }
                    .map { moment ->
                        val situation =
                            doseSituation(data.doses, data.acks, medication.id, reminder?.id, moment.key, now)
                        val open = situation.state == DoseState.Open || situation.state == DoseState.Missed
                        DoseLine(
                            medication.id,
                            person.id,
                            moment.key,
                            medicationTitle(medication),
                            shownName(person),
                            situation.state,
                            situation.taken,
                            open && canMark(moment.key, now),
                        )
                    }
            }.sortedWith(compareBy<DoseLine> { it.key }.thenBy { it.person.lowercase() })
    val first = lines.indexOfFirst { it.state == DoseState.Open || it.state == DoseState.Missed }
    return if (first < 0) lines.takeLast(CARD_LINES) else lines.drop(first)
}

/** Os avisos de saúde, calculados do que este celular já recebeu. */
fun healthNotices(
    data: TodayData,
    now: Instant,
): List<HealthNotice> {
    val today = homeNow(now).toLocalDate()

    fun open(sourceId: String) = data.tasks.find { !it.done() && it.text("source_id") == sourceId }?.id

    // Uma linha por vacina de cada pessoa: a dose pendente mais antiga já vencida.
    val late =
        data.vaccinations
            .mapNotNull { dose ->
                val date = pendingDate(dose, data.vaccinations)
                if (date != null && date < today) dose to date else null
            }.sortedWith(
                compareBy<Pair<LocalRow, LocalDate>> { it.second }.thenBy { it.first.text("vaccine")?.lowercase() },
            ).distinctBy { it.first.text("person_id") to it.first.text("vaccine")?.lowercase() }
    val doses =
        late.mapNotNull { (dose, _) ->
            val person = data.people.find { it.id == dose.text("person_id") } ?: return@mapNotNull null
            val vaccine = dose.text("vaccine").orEmpty()
            HealthNotice(
                "vaccination",
                person.id,
                dose.id,
                vaccine,
                "Vacina $vaccine de ${shownName(person)} atrasada",
                open(dose.id),
            )
        }
    val exams =
        data.exams.mapNotNull { exam ->
            val days = requestedDays(exam, today) ?: return@mapNotNull null
            val person = data.people.find { it.id == exam.text("person_id") } ?: return@mapNotNull null
            val name = exam.text("name").orEmpty()
            HealthNotice(
                "exam",
                person.id,
                exam.id,
                name,
                "Exame $name de ${shownName(person)} pedido há $days dias",
                open(exam.id),
            )
        }
    return doses + exams
}

/**
 * A tarefa que "Criar tarefa" abre. O título só diz o que é quando todo adulto vê a saúde da pessoa:
 * tarefa é de todos os adultos (docs/modulos/saude.md).
 */
fun noticeTask(
    data: TodayData,
    notice: HealthNotice,
    now: Instant = Instant.now(),
): TaskDraft {
    val person = data.people.first { it.id == notice.personId }
    val adults =
        data.users.filter {
            (it.values["active"] as? JsonPrimitive)?.booleanOrNull != false && it.text("role") != "child"
        }
    // Para um adulto o título é sempre neutro; o de criança só diz o que é se todo adulto a vê.
    val everyone =
        isChildAge(person.text("birth_date"), homeNow(now).toLocalDate()) &&
            adults.all { it.text("person_id") == person.id || it.id in person.ids("guardian_user_ids") }
    val detailed =
        if (notice.kind == "vaccination") {
            "Dar a dose de ${notice.item} de ${shownName(person)}"
        } else {
            "Agendar ${notice.item} de ${shownName(person)}"
        }
    val tag = data.tags.find { it.text("name") == "saúde" }?.id
    return TaskDraft(
        title = if (everyone) detailed.take(120).trim() else "Marcar consulta",
        personId = data.users.find { it.id == data.userId }?.text("person_id"),
        tagIds = if (everyone && tag != null) listOf(tag) else emptyList(),
        source = TaskSource(notice.kind, notice.sourceId),
    )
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
            data.vaccinations,
            data.medications,
            data.doses,
            data.users,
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
        alerts =
            listOfNotNull(Alert.Update.takeIf { data.update }) + papers +
                healthNotices(data, now).map { Alert.Health(it) } + late,
        doses = doseLines(data, now),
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

/**
 * O que ainda falta hoje, para a frase de situação (ADR 0045): eventos que não acabaram e tarefas abertas com
 * prazo hoje, no filtro escolhido, e os lembretes que ainda vão tocar para mim (que são sempre do usuário).
 */
fun leftToday(
    today: Today,
    now: Instant,
): Int {
    val events =
        today.events.count { item ->
            when (val span = item.instance.span) {
                // O de dia todo só acaba no fim do dia.
                is Span.Days -> true
                // O que está acontecendo ainda não passou.
                is Span.Hours -> span.end > now
            }
        }
    return events + today.tasks.size + today.reminders.size
}

/** "4 coisas pra hoje.", "1 coisa pra hoje." ou "Nada pra hoje.". */
fun situationText(count: Int): String =
    when (count) {
        0 -> "Nada pra hoje."
        1 -> "1 coisa pra hoje."
        else -> "$count coisas pra hoje."
    }

/** O cartão "A seguir": o próximo item de hoje que ainda vai acontecer (ADR 0045). */
sealed interface NextUp {
    val at: Instant

    data class Meeting(
        val item: AgendaItem,
        override val at: Instant,
    ) : NextUp

    data class Ring(
        val line: ReminderLine,
    ) : NextUp {
        override val at: Instant get() = line.firing.at
    }
}

/** O evento com horário ou o lembrete mais perto que ainda não começou; no empate, o evento. */
fun nextUp(
    today: Today,
    now: Instant,
): NextUp? {
    val meetings =
        today.events.mapNotNull { item ->
            val span = item.instance.span
            if (item.time != null && span is Span.Hours && span.start >= now) {
                NextUp.Meeting(item, span.start)
            } else {
                null
            }
        }
    val rings = today.reminders.filter { it.firing.at >= now }.map { NextUp.Ring(it) }
    val order = compareBy<NextUp> { it.at }.thenBy { if (it is NextUp.Meeting) 0 else 1 }
    return (meetings + rings).minWithOrNull(order)
}

/** De quem é o "A seguir": os participantes, senão os grupos, senão a família toda; no lembrete, a pessoa dele. */
fun nextOwner(
    next: NextUp,
    data: TodayData,
): String? =
    when (next) {
        is NextUp.Meeting -> {
            val event = next.item.event
            val people = event.participantIds.mapNotNull { id -> data.people.find { it.id == id } }
            val groups = event.groupIds.mapNotNull { id -> data.groups.find { it.id == id }?.text("name") }
            when {
                people.isNotEmpty() -> peopleText(people.map(::shownName))
                groups.isNotEmpty() -> peopleText(groups)
                else -> "Família toda"
            }
        }
        is NextUp.Ring -> {
            val id = next.line.firing.subjectId
            data.people.find { it.id == id && id != null }?.let(::shownName)
        }
    }

/** Um módulo da grade "Módulos" do Hoje. `key` é a tela que ele abre em "Mais". */
enum class HomeModule(
    val key: String,
    val label: String,
) {
    Health("health", "Saúde"),
    Documents("documents", "Documentos"),
    Reminders("reminders", "Lembretes"),
    Family("family", "Família"),
    Settings("settings", "Ajustes"),
}

data class ModuleEntry(
    val module: HomeModule,
    /** A contagem curta ("1 consulta", "12 guardados"); nula quando o módulo não conta nada. */
    val count: String?,
)

private fun counted(
    count: Int,
    one: String,
    many: String,
    none: String,
) = when (count) {
    0 -> none
    1 -> "1 $one"
    else -> "$count $many"
}

/**
 * A grade "Módulos" (ADR 0045): os módulos fora da barra de baixo que existem na fase e que o usuário vê. A
 * Busca fica de fora no app, porque só existe na web (docs/modulos/busca.md). A contagem de Saúde vem só do que
 * a casa mandou a este celular, que já é só a saúde que o usuário pode ver.
 */
fun homeModules(
    data: TodayData,
    today: Today,
    now: Instant,
    child: Boolean,
): List<ModuleEntry> {
    val health =
        ModuleEntry(
            HomeModule.Health,
            counted(upcomingAppointments(data.appointments, now), "consulta", "consultas", "Nada marcado"),
        )
    val documents =
        ModuleEntry(HomeModule.Documents, counted(data.documents.size, "guardado", "guardados", "Nenhum"))
    val ringing = today.reminders.size
    val reminders = ModuleEntry(HomeModule.Reminders, if (ringing == 0) "Nada hoje" else "$ringing hoje")
    val home = data.people.count(::livesHere)
    val family = ModuleEntry(HomeModule.Family, counted(home, "pessoa", "pessoas", "Ninguém"))
    val settings = ModuleEntry(HomeModule.Settings, null)
    // A criança não abre Saúde nem Documentos, como no "Mais".
    return if (child) {
        listOf(reminders, family, settings)
    } else {
        listOf(health, documents, reminders, family, settings)
    }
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
