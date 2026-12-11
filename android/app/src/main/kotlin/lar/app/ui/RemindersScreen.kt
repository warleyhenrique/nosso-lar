package lar.app.ui

import android.app.AlarmManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import lar.app.HomeState
import lar.app.LarViewModel
import lar.app.R
import lar.app.agenda.HOME_ZONE
import lar.app.agenda.Operation
import lar.app.agenda.clock
import lar.app.agenda.fullDate
import lar.app.agenda.weekdayName
import lar.app.documents.documentName
import lar.app.documents.documentPeople
import lar.app.documents.peopleText
import lar.app.files.PHOTO
import lar.app.health.SKIPPED
import lar.app.health.TAKEN
import lar.app.health.medicationRecipients
import lar.app.health.medicationTitle
import lar.app.health.vaccineNotice
import lar.app.lists.isChild
import lar.app.people.ids
import lar.app.people.shownName
import lar.app.reminders.BIRTHDAY
import lar.app.reminders.FROM_DOCUMENT
import lar.app.reminders.FROM_EVENT
import lar.app.reminders.FROM_MEDICATION
import lar.app.reminders.FROM_TASK
import lar.app.reminders.Firing
import lar.app.reminders.MANUAL
import lar.app.reminders.ManualDraft
import lar.app.reminders.Notifications
import lar.app.reminders.ReminderData
import lar.app.reminders.ReminderLine
import lar.app.reminders.active
import lar.app.reminders.firingsOf
import lar.app.reminders.listing
import lar.app.reminders.manualDraftOf
import lar.app.reminders.manualFields
import lar.app.reminders.origin
import lar.app.reminders.past
import lar.app.reminders.recipients
import lar.app.reminders.warnsText
import lar.app.sync.LocalRow
import lar.app.sync.REMINDER
import lar.app.ui.kit.ConfirmDialog
import lar.app.ui.kit.EmptyState
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonSize
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.kit.LarCard
import lar.app.ui.kit.LarDialog
import lar.app.ui.kit.LarFilterChip
import lar.app.ui.kit.ListRow
import lar.app.ui.kit.Notice
import lar.app.ui.kit.NoticeTone
import lar.app.ui.kit.heading
import lar.app.ui.theme.LarIcon
import lar.app.ui.theme.LarTheme
import java.time.Duration
import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId
import java.time.temporal.ChronoUnit

private const val MINUTE = 60_000L

/** O que o Android está deixando o app fazer. */
internal data class AlarmHealth(
    val notifications: Boolean = true,
    val exact: Boolean = true,
    /** O canal "Remédios" com som. */
    val doses: Boolean = true,
    val fullScreen: Boolean = true,
)

private fun alarmHealth(context: Context) =
    AlarmHealth(
        notifications = Notifications.allowed(context) && Notifications.channelOn(context),
        exact = context.getSystemService(AlarmManager::class.java).canScheduleExactAlarms(),
        doses = Notifications.medicationChannelOn(context),
        fullScreen = Notifications.fullScreenAllowed(context),
    )

/** Conferido de novo a cada volta à tela: a pessoa pode ter mudado nos ajustes do Android. */
@Composable
internal fun rememberAlarmHealth(): AlarmHealth {
    val context = LocalContext.current
    var health by remember { mutableStateOf(alarmHealth(context)) }
    LifecycleResumeEffect(context) {
        health = alarmHealth(context)
        onPauseOrDispose {}
    }
    return health
}

private fun Context.openSettings(intent: Intent) {
    runCatching { startActivity(intent) }
}

internal fun Context.openNotificationSettings() =
    openSettings(
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName),
    )

internal fun Context.openFullScreenSettings() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return
    openSettings(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.fromParts("package", packageName, null)))
}

internal fun Context.openExactAlarmSettings() =
    openSettings(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.fromParts("package", packageName, null)))

/** Os avisos de atenção de quando o lembrete pode não tocar. */
@Composable
internal fun AlarmWarnings(health: AlarmHealth) {
    val context = LocalContext.current
    if (!health.notifications) {
        Notice(
            "As notificações do Nosso Lar estão desligadas. Sem elas, nenhum lembrete toca.",
            tone = NoticeTone.Attention,
        ) {
            LarButton(
                "Ligar",
                { context.openNotificationSettings() },
                variant = LarButtonVariant.Ghost,
                size = LarButtonSize.Sm,
            )
        }
    }
    // Com tudo desligado, o aviso de cima já diz o que fazer.
    if (health.notifications && !health.doses) {
        Notice("O canal Remédios está mudo. O alarme da dose não vai tocar.", tone = NoticeTone.Attention) {
            LarButton(
                "Ligar",
                { context.openNotificationSettings() },
                variant = LarButtonVariant.Ghost,
                size = LarButtonSize.Sm,
            )
        }
    }
    if (!health.fullScreen) {
        Notice(
            "O alarme da dose não abre em tela cheia. Libere para tocar com o celular travado.",
            tone = NoticeTone.Attention,
        ) {
            LarButton(
                "Liberar",
                { context.openFullScreenSettings() },
                variant = LarButtonVariant.Ghost,
                size = LarButtonSize.Sm,
            )
        }
    }
    if (!health.exact) {
        Notice("O Android pode atrasar seus lembretes. Libere os alarmes exatos.", tone = NoticeTone.Attention) {
            LarButton(
                "Liberar",
                { context.openExactAlarmSettings() },
                variant = LarButtonVariant.Ghost,
                size = LarButtonSize.Sm,
            )
        }
    }
}

/** O que a tela pede a quem a usa. Assim ela se desenha num teste, sem o `LarViewModel`. */
internal class ReminderActions(
    val refresh: () -> Unit = {},
    val dismissNotice: () -> Unit = {},
    val saveAll: (List<Operation>) -> Unit = {},
    val done: (Firing) -> Unit = {},
    val dismiss: (Firing) -> Unit = {},
    /** Abre o evento (no dia) ou as tarefas. */
    val openItem: (Firing) -> Unit = {},
    val openDocument: (String) -> Unit = {},
)

internal fun HomeState.reminderData() =
    ReminderData(
        reminders,
        acks,
        events,
        exceptions,
        tasks,
        completions,
        people,
        documents,
        documentTypes,
        vaccinations,
        medications,
        doses,
        users,
    )

@Composable
internal fun RemindersScreen(
    state: HomeState,
    refreshing: Boolean,
    model: LarViewModel,
    openItem: (Firing) -> Unit,
    openDocument: (String) -> Unit,
    /** O Hoje pediu um formulário novo; `started` avisa que já abriu. */
    startNew: Boolean = false,
    started: () -> Unit = {},
) {
    val actions =
        remember(model) {
            ReminderActions(
                refresh = model::refresh,
                dismissNotice = model::dismissNotice,
                saveAll = model::saveEvents,
                done = model::reminderDone,
                dismiss = model::reminderDismiss,
                openItem = openItem,
                openDocument = openDocument,
            )
        }
    val now by produceState(Instant.now()) {
        while (true) {
            value = Instant.now()
            delay(MINUTE)
        }
    }
    RemindersContent(
        state,
        refreshing,
        now,
        ZoneId.systemDefault(),
        actions,
        rememberAlarmHealth(),
        startNew,
        started,
    )
}

@Composable
internal fun RemindersContent(
    state: HomeState,
    refreshing: Boolean,
    now: Instant,
    zone: ZoneId,
    actions: ReminderActions,
    health: AlarmHealth,
    startNew: Boolean = false,
    started: () -> Unit = {},
) {
    var all by rememberSaveable { mutableStateOf(false) }
    var old by rememberSaveable { mutableStateOf(false) }
    // Nulo: a lista. Vazio: lembrete novo.
    var editing by rememberSaveable { mutableStateOf<String?>(null) }
    // O lembrete aberto e a ocorrência tocada.
    var opened by rememberSaveable { mutableStateOf<String?>(null) }
    var openedKey by rememberSaveable { mutableStateOf<String?>(null) }
    val userId = state.userId.orEmpty()
    val data = state.reminderData()

    LaunchedEffect(startNew, state.userId) {
        // Sem saber quem sou (antes do primeiro sync), o lembrete ficaria sem avisado.
        if (startNew && state.userId != null) {
            opened = null
            editing = ""
            started()
        }
    }

    val id = editing
    if (id != null) {
        val row = state.reminders.find { it.id == id }
        // Como estava ao abrir: salvar não desfaz o que outro mudou e ninguém aqui tocou.
        val before = remember(id, row != null) { row?.let(::manualDraftOf) }
        // Apagado por outro enquanto era editado: volta à lista.
        if (id.isNotEmpty() && row == null) {
            LaunchedEffect(id) { editing = null }
        } else {
            BackHandler { editing = null }
            val soon = now.atZone(HOME_ZONE).plusHours(1).truncatedTo(ChronoUnit.HOURS)
            val start =
                before ?: ManualDraft(
                    date = soon.toLocalDate(),
                    time = LocalTime.of(soon.hour, 0),
                    recipients = listOfNotNull(state.userId),
                )
            // Trocar de item com o formulário aberto começa outro, sem herdar os campos.
            key(id) {
                ReminderForm(state, before, start, now, { draft ->
                    val fields = manualFields(before, draft)
                    if (fields.isNotEmpty()) actions.saveAll(listOf(Operation(REMINDER, row?.id, fields)))
                    editing = null
                }) { editing = null }
            }
        }
        return
    }

    val open: (ReminderLine) -> Unit = { line ->
        if (line.reminder != null) {
            opened = line.reminder.id
            openedKey = line.firing.key.toString()
        }
    }

    Refreshable(refreshing, actions.refresh) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(LarTheme.spacing.md),
            verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.md),
        ) {
            Text("Lembretes", Modifier.heading(), style = MaterialTheme.typography.headlineLarge)
            Banners(state, actions.dismissNotice)
            AlarmWarnings(health)
            ChipRow {
                LarFilterChip("Só os meus", !all, { all = false })
                LarFilterChip("Todos que posso ver", all, { all = true })
                LarFilterChip("Passados", old, { old = !old }, role = Role.Checkbox)
            }
            LarButton("Novo lembrete", { editing = "" }, icon = R.drawable.ms_add, enabled = state.userId != null)
            if (old) {
                val lines = past(data, userId, now, zone, !all)
                if (lines.isEmpty()) Muted("Nada nos últimos 30 dias.")
                Section(state, "Passados", lines, zone, dated = true, open)
            } else {
                val shown = listing(data, userId, now, zone, !all, state.birthdaysOn && !isChild(state.role))
                if (shown.empty) {
                    EmptyState(R.drawable.ms_notifications, "Nenhum lembrete nos próximos 7 dias.", "")
                }
                Section(state, "Hoje", shown.today, zone, dated = false, open)
                Section(state, "Amanhã", shown.tomorrow, zone, dated = false, open)
                Section(state, "Próximos 7 dias", shown.week, zone, dated = true, open)
                Section(state, "Depois", shown.later, zone, dated = true, open)
                Paused(state, shown.paused) {
                    opened = it.id
                    openedKey = null
                }
            }
        }
    }

    val reminder = state.reminders.find { it.id == opened }
    if (reminder != null) {
        // A ocorrência tocada na lista, para o "Feito" e o "Dispensar".
        val everything = listing(data, userId, now, zone, false, false)
        val line =
            with(everything) { today + tomorrow + week + later + past(data, userId, now, zone, false) }
                .find { it.firing.reminderId == reminder.id && it.firing.key.toString() == openedKey }
        // De onde "Abrir" leva ao item; o pausado não tem linha, e vale a próxima data.
        val item = line?.firing ?: firingsOf(reminder, data, now, now.plus(Duration.ofDays(400)), zone).firstOrNull()
        ReminderDetail(
            state = state,
            reminder = reminder,
            line = line,
            item = item,
            now = now,
            actions = actions,
            edit = {
                editing = reminder.id
                opened = null
            },
            close = { opened = null },
        )
    }
}

/** A vacina é saúde: só dá para avisar quem a vê. Nulo nos outros avisos. */
private fun vaccineViewers(
    state: HomeState,
    reminder: LocalRow,
): Set<String>? {
    if (reminder.text("linked_kind") != "vaccination") return null
    val dose = state.vaccinations.find { it.id == reminder.text("linked_id") }
    val person = state.people.find { it.id == dose?.text("person_id") } ?: return null
    val guardians = person.ids("guardian_user_ids")
    return state.users
        .filter { it.text("person_id") == person.id || it.id in guardians }
        .map { it.id }
        .toSet()
}

private fun title(
    state: HomeState,
    reminder: LocalRow,
): String {
    reminder.text("title")?.let { return it }
    val id = reminder.text("linked_id")
    state.medications.find { it.id == id }?.let { return medicationTitle(it) }
    state.vaccinations.find { it.id == id }?.let { dose ->
        return vaccineNotice(dose, state.people.find { it.id == dose.text("person_id") })
    }
    val document = state.documents.find { it.id == id }
    if (document != null) {
        val owners = documentPeople(document, state.people)
        val whose = owners.takeIf { it.isNotEmpty() }?.let { " de ${peopleText(it.map(::shownName))}" }
        return documentName(document, state.documentTypes) + whose.orEmpty()
    }
    return (state.events + state.tasks).find { it.id == id }?.text("title").orEmpty()
}

private fun originText(
    origin: String,
    vaccine: Boolean = false,
): String? =
    when (origin) {
        FROM_EVENT -> "da agenda"
        FROM_TASK -> "da tarefa"
        FROM_MEDICATION -> "do remédio"
        BIRTHDAY -> "aniversário"
        FROM_DOCUMENT -> if (vaccine) "carteira de vacinação" else "validade do documento"
        else -> null
    }

private fun originIcon(origin: String): Int =
    when (origin) {
        FROM_EVENT -> R.drawable.ms_calendar_month
        FROM_TASK -> R.drawable.ms_task_alt
        BIRTHDAY -> R.drawable.ms_cake
        FROM_DOCUMENT -> R.drawable.ms_description
        FROM_MEDICATION -> R.drawable.ms_medication
        else -> R.drawable.ms_notifications
    }

@Composable
private fun Section(
    state: HomeState,
    title: String,
    lines: List<ReminderLine>,
    zone: ZoneId,
    dated: Boolean,
    open: (ReminderLine) -> Unit,
) {
    if (lines.isEmpty()) return
    Column(verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
        Text(title, style = MaterialTheme.typography.titleMedium)
        LarCard {
            lines.forEachIndexed { index, line ->
                if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                val at = line.firing.at.atZone(zone)
                val day = at.toLocalDate()
                val time = clock(at.toLocalTime())
                val moment = if (dated) "${weekdayName(day)}, ${fullDate(day)} às $time" else time
                val person = state.people.find { it.id == line.firing.subjectId }
                val support =
                    listOfNotNull(
                        moment,
                        person?.let(::shownName),
                        line.reminder?.let { warnsText(it.recipients(), state.userId, state.users, state.people) },
                        originText(line.firing.origin, line.reminder?.text("linked_kind") == "vaccination"),
                        line.status ?: "esquecida".takeIf { line.missed },
                    ).joinToString(" · ")
                ListRow(
                    line.firing.title,
                    Modifier.fillMaxWidth().clickable(
                        enabled = line.reminder != null,
                        onClickLabel = "Abrir",
                        role = Role.Button,
                    ) {
                        open(line)
                    },
                    support = support,
                    done = line.status != null,
                    leading = {
                        LarIcon(
                            originIcon(line.firing.origin),
                            null,
                            Modifier.size(24.dp),
                            MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    },
                    trailing = {
                        if (person != null) {
                            val name = shownName(person)
                            Avatar(person.text("color"), name.take(1).uppercase(), person.text(PHOTO), 32.dp)
                        }
                    },
                )
            }
        }
    }
}

@Composable
private fun Paused(
    state: HomeState,
    reminders: List<LocalRow>,
    open: (LocalRow) -> Unit,
) {
    if (reminders.isEmpty()) return
    Column(verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
        Text("Pausados", style = MaterialTheme.typography.titleMedium)
        LarCard {
            reminders.forEach { reminder ->
                ListRow(
                    title(state, reminder),
                    Modifier.fillMaxWidth().clickable(onClickLabel = "Abrir", role = Role.Button) { open(reminder) },
                    support = warnsText(reminder.recipients(), state.userId, state.users, state.people),
                )
            }
        }
    }
}

@Composable
private fun ReminderDetail(
    state: HomeState,
    reminder: LocalRow,
    line: ReminderLine?,
    item: Firing?,
    now: Instant,
    actions: ReminderActions,
    edit: () -> Unit,
    close: () -> Unit,
) {
    var confirming by remember { mutableStateOf(false) }
    val name = title(state, reminder)
    if (confirming) {
        ConfirmDialog(
            title = "Apagar “$name”?",
            text = "O lembrete deixa de tocar em todos os celulares.",
            action = "Apagar",
            onConfirm = {
                actions.saveAll(listOf(Operation(REMINDER, reminder.id, null)))
                close()
            },
            onDismiss = { confirming = false },
        )
        return
    }
    val manual = reminder.origin() == MANUAL
    val adult = !isChild(state.role)
    // O de remédio não se pausa nem se apaga: some junto com o remédio.
    val remedy = reminder.origin() == FROM_MEDICATION
    LarDialog(
        title = name,
        onDismiss = close,
        confirm = { if (manual && adult) LarButton("Editar", edit) },
        dismiss = { LarButton("Fechar", close, variant = LarButtonVariant.Ghost) },
        // O de validade sai junto com o documento.
        delete =
            if (adult && reminder.origin() != FROM_DOCUMENT && !remedy) {
                { LarButton("Apagar", { confirming = true }, variant = LarButtonVariant.Danger) }
            } else {
                null
            },
    ) {
        Column(
            Modifier.verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
            horizontalAlignment = Alignment.Start,
        ) {
            val expiry = reminder.origin() == FROM_DOCUMENT
            if (expiry) {
                val dose = state.vaccinations.find { it.id == reminder.text("linked_id") }
                if (reminder.text("linked_kind") == "vaccination") {
                    Muted("O dia do aviso vem da carteira de vacinação.")
                    dose?.let {
                        LarButton(
                            "Abrir a carteira",
                            {
                                close()
                                actions.openDocument(it.id)
                            },
                            variant = LarButtonVariant.Secondary,
                        )
                    }
                } else {
                    Muted("O dia do aviso vem da validade do documento.")
                    LarButton(
                        "Abrir o documento",
                        {
                            close()
                            reminder.text("linked_id")?.let(actions.openDocument)
                        },
                        variant = LarButtonVariant.Secondary,
                    )
                }
            } else {
                originText(reminder.origin())?.let { Muted("Vem $it. O horário muda lá.") }
            }
            if (line != null && line.status == null && line.firing.at <= now) {
                val medicationId = reminder.text("linked_id").orEmpty()
                LarButton(if (remedy) "Tomei" else "Feito", {
                    if (remedy) {
                        actions.saveAll(
                            doseOperations(medicationId, line.firing.key, TAKEN, state.userId.orEmpty(), Instant.now()),
                        )
                    } else {
                        actions.done(line.firing)
                    }
                    close()
                })
                LarButton(if (remedy) "Não tomou" else "Dispensar", {
                    if (remedy) {
                        actions.saveAll(
                            doseOperations(
                                medicationId,
                                line.firing.key,
                                SKIPPED,
                                state.userId.orEmpty(),
                                Instant.now(),
                            ),
                        )
                    } else {
                        actions.dismiss(line.firing)
                    }
                    close()
                }, variant = LarButtonVariant.Secondary)
            }
            if (remedy) {
                LarButton(
                    "Abrir o remédio",
                    {
                        close()
                        reminder.text("linked_id")?.let(actions.openDocument)
                    },
                    variant = LarButtonVariant.Secondary,
                )
            }
            if (!manual && !expiry && !remedy && item != null) {
                LarButton(
                    if (reminder.origin() == FROM_EVENT) "Abrir na agenda" else "Abrir em Tarefas",
                    {
                        close()
                        actions.openItem(item)
                    },
                    variant = LarButtonVariant.Secondary,
                )
            }
            Text("Avisados", style = MaterialTheme.typography.labelLarge)
            if (adult) {
                val only =
                    if (remedy) {
                        val medication = state.medications.find { it.id == reminder.text("linked_id") }
                        val patient = state.people.find { it.id == medication?.text("person_id") }
                        patient
                            ?.let {
                                medicationRecipients(
                                    it,
                                    state.users,
                                    now.atZone(HOME_ZONE).toLocalDate(),
                                ).toSet()
                            }.orEmpty()
                    } else {
                        vaccineViewers(state, reminder)
                    }
                RecipientChips(state, reminder.recipients(), only) { chosen ->
                    // Pelo menos um continua avisado.
                    if (chosen.isNotEmpty()) {
                        val fields = mapOf("recipient_user_ids" to JsonArray(chosen.map(::JsonPrimitive)))
                        actions.saveAll(listOf(Operation(REMINDER, reminder.id, fields)))
                    }
                }
                if (!remedy && (reminder.values["recurrence"] != null || !manual)) {
                    LarButton(
                        if (reminder.active()) "Pausar" else "Retomar",
                        {
                            val fields = mapOf("active" to JsonPrimitive(!reminder.active()))
                            actions.saveAll(listOf(Operation(REMINDER, reminder.id, fields)))
                        },
                        variant = LarButtonVariant.Secondary,
                    )
                }
            } else {
                Muted(warnsText(reminder.recipients(), state.userId, state.users, state.people))
            }
            reminder.rejection?.let { Rejection(it) }
        }
    }
}
