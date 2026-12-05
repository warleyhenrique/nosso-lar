package lar.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import lar.api.model.Device
import lar.app.network.HouseException
import lar.app.people.accessMessage
import lar.app.people.shownName
import lar.app.sync.LocalRow
import java.time.ZoneId
import java.time.format.DateTimeFormatter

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
    if (account == null) {
        Text("Sem acesso")
        Button(onClick = {
            login = ""
            newRole = "member"
            asking = Ask.Give
        }) { Text("Dar acesso") }
    } else {
        val role = account.text("role")
        val about = listOfNotNull(account.text("login"), role?.let(::roleName), "Desativado".takeUnless { active })
        Text(about.joinToString(" · "))
        if (active) {
            TextButton(enabled = !busy, onClick = {
                // Quem tira o próprio papel não consegue desfazer sozinho.
                if (role == "admin" && account.id == selfId) {
                    asking = Ask.Demote
                } else {
                    run { api.update(account.id, role = if (role == "admin") "member" else "admin") }
                }
            }) { Text(if (role == "admin") "Tornar membro" else "Tornar admin") }
            // A própria senha e o próprio acesso não se mexem por aqui.
            // Sem saber quem é este usuário (antes do primeiro sync), não oferece.
            if (selfId != null && account.id != selfId) {
                TextButton(onClick = { asking = Ask.Reset }) { Text("Redefinir senha") }
                TextButton(onClick = { asking = Ask.Deactivate }) { Text("Desativar acesso") }
            }
        } else {
            TextButton(enabled = !busy, onClick = { run { api.update(account.id, active = true) } }) {
                Text("Reativar acesso")
            }
        }
    }
    if (asking == null && error.isNotEmpty()) Text(error, color = MaterialTheme.colorScheme.error)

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
                OutlinedTextField(
                    value = login,
                    onValueChange = { login = it.take(64) },
                    label = { Text("Login") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("member", "admin").forEach { option ->
                        FilterChip(
                            selected = option == newRole,
                            onClick = { newRole = option },
                            label = { Text(roleName(option)) },
                        )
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
        AlertDialog(
            // Só fecha no botão: a senha não aparece de novo.
            onDismissRequest = {},
            title = { Text("Senha temporária de $name") },
            text = { Text("$password\n\nAnote agora: ela não aparece de novo.") },
            confirmButton = { TextButton(onClick = { password = "" }) { Text("Já anotei") } },
        )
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
        Text(error, color = MaterialTheme.colorScheme.error)
        TextButton(onClick = { round++ }) { Text("Tentar de novo") }
    }
    if (devices?.isEmpty() == true) Text("Nenhum celular conectado.")
    devices?.forEach { device ->
        Column {
            Text(if (device.current) "${device.name} (este)" else device.name)
            val seen = device.lastSeenAt.atZoneSameInstant(ZoneId.systemDefault())
            val about =
                listOfNotNull(
                    "Último acesso: ${DateTimeFormatter.ofPattern("dd/MM HH:mm").format(seen)}",
                    device.appVersion?.let { "versão $it" },
                    "Avisos na hora".takeIf { device.push },
                )
            Text(about.joinToString(" · "), style = MaterialTheme.typography.bodySmall)
            TextButton(onClick = { asking = device }) { Text("Desconectar") }
        }
    }
    asking?.let { device ->
        AlertDialog(
            onDismissRequest = { asking = null },
            title = { Text(if (device.current) "Sair deste celular?" else "Desconectar o ${device.name}?") },
            text = {
                Text(
                    if (device.current) {
                        "Os dados da casa são apagados deste celular agora, inclusive o que ainda não foi enviado."
                    } else {
                        "Na próxima conexão, o app apaga os dados da casa desse celular. Para voltar, só com a senha."
                    },
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    asking = null
                    scope.launch {
                        try {
                            api.disconnect(device)
                            round++
                        } catch (problem: HouseException) {
                            error = accessMessage(problem)
                        }
                    }
                }) { Text("Desconectar") }
            },
            dismissButton = { TextButton(onClick = { asking = null }) { Text("Cancelar") } },
        )
    }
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
    AlertDialog(
        onDismissRequest = onCancel,
        title = { Text(title) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                content()
                if (error.isNotEmpty()) Text(error, color = MaterialTheme.colorScheme.error)
            }
        },
        confirmButton = { TextButton(enabled = enabled, onClick = onConfirm) { Text(action) } },
        dismissButton = { TextButton(onClick = onCancel) { Text("Cancelar") } },
    )
}
