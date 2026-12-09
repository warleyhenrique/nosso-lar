package lar.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import kotlinx.coroutines.launch
import lar.api.model.Device
import lar.app.R
import lar.app.network.HouseException
import lar.app.people.accessMessage
import lar.app.people.shownName
import lar.app.sync.LocalRow
import lar.app.ui.kit.ConfirmDialog
import lar.app.ui.kit.DescriptionItem
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonSize
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.kit.LarCard
import lar.app.ui.kit.LarDialog
import lar.app.ui.kit.LarFilterChip
import lar.app.ui.kit.LarTextField
import lar.app.ui.kit.ListRow
import lar.app.ui.kit.Notice
import lar.app.ui.kit.NoticeTone
import lar.app.ui.kit.ghostEdge
import lar.app.ui.theme.LarIcon
import lar.app.ui.theme.LarTheme

/** O que só funciona falando com a casa na hora. Tudo lança `HouseException`. */
interface AccessApi {
    /** Devolve a senha temporária. */
    suspend fun create(
        personId: String,
        login: String,
        role: String,
    ): String

    suspend fun update(
        userId: String,
        role: String? = null,
        active: Boolean? = null,
    )

    /** Devolve a senha temporária. */
    suspend fun resetPassword(userId: String): String

    suspend fun devices(userId: String): List<Device>

    suspend fun disconnect(device: Device)
}

private enum class Ask { Give, Deactivate, Reset, Demote }

/** O acesso de uma pessoa (só o admin vê): dar, mudar o papel, desativar e redefinir a senha. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun AccessSection(
    person: LocalRow,
    account: LocalRow?,
    active: Boolean,
    selfId: String?,
    api: AccessApi,
) {
    var asking by remember(person.id) { mutableStateOf<Ask?>(null) }
    var password by remember(person.id) { mutableStateOf("") }
    var error by remember(person.id) { mutableStateOf("") }
    var busy by remember(person.id) { mutableStateOf(false) }
    var login by remember(person.id) { mutableStateOf("") }
    var newRole by remember(person.id) { mutableStateOf("member") }
    val scope = rememberCoroutineScope()
    val name = shownName(person)

    fun run(action: suspend () -> Unit) {
        if (busy) return
        busy = true
        error = ""
        scope.launch {
            try {
                action()
                asking = null
            } catch (problem: HouseException) {
                error = accessMessage(problem)
            } finally {
                busy = false
            }
        }
    }

    val close = {
        asking = null
        error = ""
    }

    Text("Acesso", style = MaterialTheme.typography.titleMedium)
    LarCard {
        if (account == null) {
            DescriptionItem("Situação", "Sem acesso")
        } else {
            DescriptionItem("Login", accessAbout(account.text("login"), account.text("role"), active))
        }
        FlowRow(
            Modifier.padding(horizontal = LarTheme.spacing.md, vertical = LarTheme.spacing.sm),
            horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
        ) {
            if (account == null) {
                Small("Dar acesso") {
                    login = ""
                    newRole = "member"
                    asking = Ask.Give
                }
            } else if (active) {
                val role = account.text("role")
                Small(if (role == "admin") "Tornar membro" else "Tornar admin", enabled = !busy) {
                    // Quem tira o próprio papel não consegue desfazer sozinho.
                    if (role == "admin" && account.id == selfId) {
                        asking = Ask.Demote
                    } else {
                        run { api.update(account.id, role = if (role == "admin") "member" else "admin") }
                    }
                }
                // A própria senha e o próprio acesso não se mexem por aqui.
                // Sem saber quem é este usuário (antes do primeiro sync), não oferece.
                if (selfId != null && account.id != selfId) {
                    Small("Redefinir senha") { asking = Ask.Reset }
                    Small("Desativar acesso", variant = LarButtonVariant.Danger) { asking = Ask.Deactivate }
                }
            } else {
                Small("Reativar acesso", enabled = !busy) { run { api.update(account.id, active = true) } }
            }
        }
    }
    if (asking == null && error.isNotEmpty()) Notice(error, tone = NoticeTone.Error)

    when (asking) {
        Ask.Give -> {
            Question(
                title = "Dar acesso a $name",
                action = "Dar acesso",
                enabled = !busy && login.isNotBlank(),
                error = error,
                onCancel = close,
                onConfirm = { run { password = api.create(person.id, login.trim(), newRole) } },
            ) {
                LarTextField(
                    value = login,
                    onValueChange = { login = it.take(64) },
                    label = "Login",
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
                    listOf("member", "admin").forEach { option ->
                        LarFilterChip(roleName(option), option == newRole, { newRole = option })
                    }
                }
                if (person.values["lives_here"]?.toString() == "false") {
                    Text(
                        "Como não mora na casa, $name não aparece em \"Quem está usando?\" no celular. " +
                            "O acesso é só pelo site.",
                    )
                }
            }
        }

        Ask.Deactivate -> {
            Question(
                title = "Desativar o acesso de $name?",
                action = "Desativar",
                enabled = !busy,
                error = error,
                onCancel = close,
                onConfirm = { account?.let { run { api.update(it.id, active = false) } } },
            ) {
                Text("Não entra mais, e os celulares dessa pessoa são desconectados. O cadastro continua.")
            }
        }

        Ask.Reset -> {
            Question(
                title = "Redefinir a senha de $name?",
                action = "Redefinir",
                enabled = !busy,
                error = error,
                onCancel = close,
                onConfirm = { account?.let { run { password = api.resetPassword(it.id) } } },
            ) {
                Text("A senha atual deixa de valer. Os celulares conectados continuam.")
            }
        }

        Ask.Demote -> {
            Question(
                title = "Deixar de ser admin?",
                action = "Tornar membro",
                enabled = !busy,
                error = error,
                onCancel = close,
                onConfirm = { account?.let { run { api.update(it.id, role = "member") } } },
            ) {
                Text("Você não consegue desfazer sozinho: outro admin precisa devolver o papel.")
            }
        }

        null -> {
            Unit
        }
    }
    if (password.isNotEmpty()) {
        LarDialog(
            title = "Senha temporária de $name",
            // Só fecha no botão: a senha não aparece de novo.
            onDismiss = {},
            confirm = { LarButton("Já anotei", { password = "" }) },
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
                Text(password, style = LarTheme.mono)
                Text("Anote agora: ela não aparece de novo.")
            }
        }
    }
}

/** Os celulares de uma pessoa. Precisa da casa: a lista não fica no celular. */
@Composable
fun DevicesSection(
    userId: String,
    api: AccessApi,
) {
    var devices by remember(userId) { mutableStateOf<List<Device>?>(null) }
    var error by remember(userId) { mutableStateOf("") }
    var asking by remember(userId) { mutableStateOf<Device?>(null) }
    var round by remember(userId) { mutableIntStateOf(0) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(userId, round) {
        try {
            devices = api.devices(userId)
            error = ""
        } catch (problem: HouseException) {
            error = accessMessage(problem)
        }
    }

    Text("Celulares", style = MaterialTheme.typography.titleMedium)
    if (error.isNotEmpty()) {
        Notice(error, tone = NoticeTone.Error) { Small("Tentar de novo", variant = LarButtonVariant.Ghost) { round++ } }
    }
    if (devices?.isEmpty() == true) Text("Nenhum celular conectado.")
    val connected = devices.orEmpty()
    if (connected.isNotEmpty()) {
        LarCard {
            connected.forEach { device ->
                ListRow(
                    title = if (device.current) "${device.name} (este)" else device.name,
                    support = deviceAbout(device.lastSeenAt, device.appVersion, device.push),
                    leading = { LarIcon(R.drawable.ms_smartphone, null) },
                    trailing = {
                        Small(
                            "Desconectar",
                            Modifier.ghostEdge(atEnd = true),
                            LarButtonVariant.Ghost,
                        ) { asking = device }
                    },
                )
            }
        }
    }
    asking?.let { device ->
        ConfirmDialog(
            title = if (device.current) "Sair deste celular?" else "Desconectar o ${device.name}?",
            text =
                if (device.current) {
                    "Os dados da casa são apagados deste celular agora, inclusive o que ainda não foi enviado."
                } else {
                    "Na próxima conexão, o app apaga os dados da casa desse celular. Para voltar, só com a senha."
                },
            action = "Desconectar",
            onConfirm = {
                asking = null
                scope.launch {
                    try {
                        api.disconnect(device)
                        round++
                    } catch (problem: HouseException) {
                        error = accessMessage(problem)
                    }
                }
            },
            onDismiss = { asking = null },
        )
    }
}

@Composable
private fun Small(
    text: String,
    modifier: Modifier = Modifier,
    variant: LarButtonVariant = LarButtonVariant.Secondary,
    enabled: Boolean = true,
    onClick: () -> Unit,
) {
    LarButton(text, onClick, modifier, variant = variant, size = LarButtonSize.Sm, enabled = enabled)
}

@Composable
private fun Question(
    title: String,
    action: String,
    enabled: Boolean,
    error: String,
    onCancel: () -> Unit,
    onConfirm: () -> Unit,
    content: @Composable () -> Unit,
) {
    // Tirar o acesso é vermelho; dar acesso e redefinir não apagam nada.
    val variant = if (action == "Desativar") LarButtonVariant.Danger else LarButtonVariant.Primary
    LarDialog(
        title = title,
        onDismiss = onCancel,
        confirm = { LarButton(action, onConfirm, variant = variant, enabled = enabled) },
        dismiss = { LarButton("Cancelar", onCancel, variant = LarButtonVariant.Ghost) },
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            content()
            if (error.isNotEmpty()) Text(error, color = MaterialTheme.colorScheme.error)
        }
    }
}
