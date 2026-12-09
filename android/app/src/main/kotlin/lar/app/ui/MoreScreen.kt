package lar.app.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import lar.app.HomeState
import lar.app.R
import lar.app.files.LocalCopy
import lar.app.files.keptOverLimit
import lar.app.files.pinnedFiles
import lar.app.files.sizeText
import lar.app.lists.isChild
import lar.app.settings.Appearance
import lar.app.settings.backupLines
import lar.app.settings.diskText
import lar.app.settings.unpackBackup
import lar.app.sync.appVersion
import lar.app.today.adminText
import lar.app.today.statusAge
import lar.app.today.unpackAlerts
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonSize
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.kit.LarCard
import lar.app.ui.kit.LarCheckbox
import lar.app.ui.kit.LarFilterChip
import lar.app.ui.kit.ListRow
import lar.app.ui.kit.Notice
import lar.app.ui.kit.NoticeTone
import lar.app.ui.theme.LarIcon
import lar.app.ui.theme.LarTheme
import lar.app.update.UpdateStatus
import lar.app.update.Updater
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** O menu "Mais": Família, Documentos, Lembretes e Ajustes. A criança não vê Documentos. */
@Composable
internal fun MoreContent(
    role: String? = null,
    open: (String) -> Unit,
) {
    Column(
        Modifier.safeDrawingPadding().fillMaxSize().padding(LarTheme.spacing.md),
        verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.md),
    ) {
        Text("Mais", style = MaterialTheme.typography.headlineLarge)
        LarCard {
            Entry(R.drawable.ms_group, "Família") { open("family") }
            if (!isChild(role)) {
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                Entry(R.drawable.ms_description, "Documentos") { open("documents") }
            }
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            Entry(R.drawable.ms_notifications, "Lembretes") { open("reminders") }
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            Entry(R.drawable.ms_settings, "Ajustes") { open("settings") }
        }
    }
}

@Composable
private fun Entry(
    symbol: Int,
    name: String,
    open: () -> Unit,
) {
    ListRow(
        name,
        Modifier.fillMaxWidth().clickable(onClick = open),
        leading = {
            LarIcon(symbol, null, Modifier.padding(LarTheme.spacing.sm).size(24.dp), MaterialTheme.colorScheme.primary)
        },
        trailing = {
            LarIcon(R.drawable.ms_chevron_right, null, Modifier.size(24.dp), MaterialTheme.colorScheme.onSurfaceVariant)
        },
    )
}

/** As escolhas de limite de espaço (docs/05-sync.md: 250 MB a 5 GB). */
private val LIMITS =
    listOf(
        "250 MB" to (250L shl 20),
        "500 MB" to (500L shl 20),
        "1 GB" to (1L shl 30),
        "2 GB" to (2L shl 30),
        "5 GB" to (5L shl 30),
    )

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FileSpace(
    state: HomeState,
    choose: (Long) -> Unit,
) {
    val copies = state.localFiles.values.map { LocalCopy(it.sha256, it.size, it.savedAt, it.openedAt) }
    val used = if (copies.isEmpty()) "nada" else sizeText(copies.sumOf { it.size })
    Text("Arquivos dos documentos", style = MaterialTheme.typography.titleMedium)
    Muted("Usando $used neste celular. Limite:")
    FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
        LIMITS.forEach { (name, bytes) ->
            LarFilterChip(name, state.fileLimit == bytes, { choose(bytes) })
        }
    }
    val kept = pinnedFiles(state.attachments, state.keepOffline, emptyList())
    if (keptOverLimit(copies, kept, state.fileLimit)) {
        Notice("Só os arquivos em Manter offline já passam do limite. Eles continuam todos no celular.")
    }
}

/** Ajustes (docs/modulos/ajustes.md): este celular, o servidor para o admin, lembretes, arquivos e Aparência. */
@Composable
internal fun SettingsContent(
    state: HomeState,
    health: AlarmHealth,
    fileLimit: (Long) -> Unit = {},
    host: String? = null,
    now: Instant = Instant.now(),
    update: () -> Unit = {},
    appearance: Appearance = Appearance.System,
    chooseAppearance: (Appearance) -> Unit = {},
    birthdays: (Boolean) -> Unit,
) {
    val context = LocalContext.current
    Column(
        Modifier
            .safeDrawingPadding()
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(LarTheme.spacing.md),
        verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.md),
    ) {
        Text("Ajustes", style = MaterialTheme.typography.headlineLarge)
        ThisPhone(state, update)
        if (state.role == "admin") HomeServer(state, host, now)
        Text("Lembretes", style = MaterialTheme.typography.titleMedium)
        AlarmWarnings(health)
        LarCard {
            ListRow("Notificações", inset(), support = if (health.notifications) "Ligadas" else "Desligadas")
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            ListRow("Alarmes exatos", inset(), support = if (health.exact) "Liberados" else "Bloqueados")
            if (!isChild(state.role)) {
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                ListRow("Avisos de validade", inset(), support = "Sem som, no canal Avisos do Android")
            }
            if (!isChild(state.role)) {
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                ListRow(
                    "Avisar aniversários",
                    Modifier
                        .toggleable(state.birthdaysOn, role = Role.Checkbox, onValueChange = birthdays)
                        .then(inset()),
                    support = "1 dia antes, às 09:00, neste celular",
                    trailing = { LarCheckbox(state.birthdaysOn, birthdays) },
                )
            }
        }
        LarButton(
            "Notificações no Android",
            { context.openNotificationSettings() },
            variant = LarButtonVariant.Secondary,
            icon = R.drawable.ms_settings,
        )
        if (!isChild(state.role)) FileSpace(state, fileLimit)
        AppearanceChoice(appearance, chooseAppearance)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AppearanceChoice(
    chosen: Appearance,
    choose: (Appearance) -> Unit,
) {
    Text("Aparência", style = MaterialTheme.typography.titleMedium)
    Muted("Vale só para este celular.")
    FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
        Appearance.entries.forEach { LarFilterChip(it.label, chosen == it, { choose(it) }) }
    }
}

/** A folga das linhas dentro dos cartões, que não têm espaço por dentro. */
@Composable
private fun inset(): Modifier = Modifier.padding(horizontal = LarTheme.spacing.md)

@Composable
private fun ThisPhone(
    state: HomeState,
    update: () -> Unit,
) {
    val updating by Updater.status.collectAsState()
    Text("Este celular", style = MaterialTheme.typography.titleMedium)
    if (state.failed && state.pending > 0) Notice(waiting(state.pending), tone = NoticeTone.Offline)
    LarCard {
        ListRow("Versão do app", inset(), support = appVersion)
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        ListRow(state.lastOk?.let { "Sincronizado às ${clockTime(it)}" } ?: "Ainda não sincronizou", inset())
        if (state.update != null) {
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            ListRow(
                "Tem uma versão nova do app",
                inset(),
                support = updateText(updating),
                trailing = {
                    LarButton(
                        "Atualizar",
                        update,
                        variant = LarButtonVariant.Ghost,
                        size = LarButtonSize.Sm,
                        enabled = updating != UpdateStatus.Downloading,
                    )
                },
            )
        }
    }
}

/** A última situação que a casa mandou: vale sem conexão, com a hora dela. */
@Composable
private fun HomeServer(
    state: HomeState,
    host: String?,
    now: Instant,
) {
    Text("Servidor da casa", style = MaterialTheme.typography.titleMedium)
    val at = state.serverStatusAt
    if (at == null) {
        Muted("Ainda não recebi a situação do servidor.")
        return
    }
    Muted(statusAge(at, now))
    val alerts = unpackAlerts(state.serverStatus).mapNotNull(::adminText)
    val backup = unpackBackup(state.serverBackup)
    alerts.forEach { Notice(it, tone = NoticeTone.Attention) }
    LarCard {
        ListRow("Situação", inset(), support = if (alerts.isEmpty()) "Em dia" else "Precisa de atenção")
        host?.let {
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            ListRow(
                "Endereço",
                inset(),
                extra = { Text(it, style = LarTheme.mono, color = MaterialTheme.colorScheme.onSurfaceVariant) },
            )
        }
        backup?.let { diskText(it, now) }?.let {
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            ListRow("Disco de dados", inset(), support = it)
        }
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        ListRow("Versão do app publicada", inset(), support = state.published ?: "Nenhuma versão publicada ainda")
    }
    if (backup != null) {
        Text("Backup", style = MaterialTheme.typography.titleMedium)
        LarCard {
            backupLines(backup, now).forEachIndexed { index, (name, detail) ->
                if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                ListRow(name, inset(), support = detail)
            }
        }
    }
}

private fun clockTime(millis: Long): String =
    DateTimeFormatter.ofPattern("HH:mm").format(Instant.ofEpochMilli(millis).atZone(ZoneId.systemDefault()))
