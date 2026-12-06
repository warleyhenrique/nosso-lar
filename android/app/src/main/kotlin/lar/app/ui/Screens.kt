package lar.app.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import lar.app.HomeState
import lar.app.LarViewModel
import lar.app.flow.Screen
import lar.app.security.PinPolicy

@Composable
fun LarScreen(
    screen: Screen,
    busy: Boolean,
    model: LarViewModel,
    canUseBiometric: Boolean,
    askBiometric: () -> Unit,
    home: HomeState?,
    refreshing: Boolean,
) {
    // A Família tem a própria rolagem, para dar para puxar e atualizar.
    if (screen is Screen.Home) {
        if (home != null) MainScreen(home, refreshing, model) { LeaveButton(model) }
        return
    }
    Surface(Modifier.fillMaxSize()) {
        Column(
            Modifier
                .safeDrawingPadding()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            when (screen) {
                Screen.Loading -> Unit
                is Screen.Connect -> Connect(screen, busy, model)
                is Screen.Who -> Who(screen, model)
                is Screen.Password -> Password(screen, busy, model)
                is Screen.CreatePin -> CreatePin(screen, model)
                Screen.OfferBiometric -> OfferBiometric(model, canUseBiometric)
                is Screen.Locked -> Locked(screen, model, canUseBiometric, askBiometric)
                is Screen.Home -> Unit
                is Screen.Disconnected -> {
                    Title(screen.message)
                    Primary("Conectar de novo") { model.flow.reconnect() }
                }
            }
        }
    }
}

@Composable
private fun Connect(
    screen: Screen.Connect,
    busy: Boolean,
    model: LarViewModel,
) {
    var address by rememberSaveable { mutableStateOf("") }
    Title("Conectar à casa")
    Text("Ligue a VPN e digite o endereço da casa.")
    Field("Endereço da casa", address, { address = it }, KeyboardType.Uri)
    ErrorText(screen.error)
    Primary("Conectar", !busy) { model.run { connect(address) } }
}

@Composable
private fun Who(
    screen: Screen.Who,
    model: LarViewModel,
) {
    Title("Quem está usando este celular?")
    Text(screen.homeName)
    if (screen.users.isEmpty()) Text("Ninguém tem acesso ainda. Peça ao admin para criar seu usuário.")
    screen.users.forEach { user ->
        Row(
            Modifier
                .fillMaxWidth()
                .clickable { model.flow.choose(screen, user) }
                .padding(vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Avatar(user.color, user.initial)
            Column {
                Text(user.name, style = MaterialTheme.typography.titleMedium)
                Text(roleName(user.role.value))
            }
        }
    }
    TextButton(onClick = { model.flow.back() }) { Text("Voltar") }
}

@Composable
private fun Password(
    screen: Screen.Password,
    busy: Boolean,
    model: LarViewModel,
) {
    // A senha não vai para o estado salvo do Android.
    var password by remember { mutableStateOf("") }
    var name by rememberSaveable { mutableStateOf("Celular de ${screen.user.name}") }
    Title("Senha de ${screen.user.name}")
    Field("Senha", password, { password = it }, KeyboardType.Password, secret = true)
    Field("Nome deste celular", name, { name = it.take(60) })
    ErrorText(screen.error)
    Primary("Conectar", !busy) { model.run { pair(password, name) } }
    TextButton(onClick = { model.flow.back() }) { Text("Voltar") }
}

@Composable
private fun CreatePin(
    screen: Screen.CreatePin,
    model: LarViewModel,
) {
    var pin by remember(screen) { mutableStateOf("") }
    var repeated by remember(screen) { mutableStateOf("") }
    Title("Crie um PIN")
    Text("São 6 números, só deste celular, para abrir o app.")
    PinField("PIN", pin) { pin = it }
    PinField("Repetir o PIN", repeated) { repeated = it }
    ErrorText(screen.error)
    Primary("Salvar PIN", pin.length == PinPolicy.LENGTH && repeated.length == PinPolicy.LENGTH) {
        model.flow.createPin(pin, repeated)
    }
}

@Composable
private fun OfferBiometric(
    model: LarViewModel,
    canUseBiometric: Boolean,
) {
    fun choose(use: Boolean) {
        model.flow.chooseBiometric(use)
        model.run { checkDevice() }
    }
    if (!canUseBiometric) {
        LaunchedEffect(Unit) { choose(false) }
        return
    }
    Title("Usar a digital para abrir?")
    Text("O PIN continua valendo.")
    Primary("Usar a digital") { choose(true) }
    TextButton(onClick = { choose(false) }) { Text("Só o PIN") }
}

@Composable
private fun Locked(
    screen: Screen.Locked,
    model: LarViewModel,
    canUseBiometric: Boolean,
    askBiometric: () -> Unit,
) {
    var pin by remember { mutableStateOf("") }
    var leaving by remember { mutableStateOf(false) }
    val biometric = screen.biometric && canUseBiometric
    if (biometric) LaunchedEffect(Unit) { askBiometric() }

    Title("Desbloquear")
    PinField("PIN", pin) {
        pin = it
        if (it.length == PinPolicy.LENGTH) {
            pin = ""
            model.flow.unlock(it)
            model.run { checkDevice() }
        }
    }
    ErrorText(screen.error)
    if (biometric) TextButton(onClick = askBiometric) { Text("Usar a digital") }
    if (screen.offerExit) Text("Muitos erros. Você pode sair deste celular e conectar de novo com sua senha.")
    TextButton(onClick = { leaving = true }) { Text(if (screen.offerExit) "Sair deste celular" else "Esqueci o PIN") }
    if (leaving) LeaveDialog(model) { leaving = false }
}

@Composable
private fun LeaveButton(model: LarViewModel) {
    var leaving by remember { mutableStateOf(false) }
    TextButton(onClick = { leaving = true }) { Text("Sair deste celular") }
    if (leaving) LeaveDialog(model) { leaving = false }
}

@Composable
private fun LeaveDialog(
    model: LarViewModel,
    onDismiss: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Sair deste celular?") },
        text = { Text("Os dados da casa saem deste celular. Para voltar, conecte de novo com sua senha.") },
        confirmButton = {
            TextButton(onClick = {
                onDismiss()
                model.leave()
            }) { Text("Sair deste celular", color = MaterialTheme.colorScheme.error) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancelar") } },
    )
}

@Composable
private fun Title(text: String) {
    Text(text, style = MaterialTheme.typography.headlineSmall)
}

@Composable
private fun ErrorText(text: String) {
    if (text.isNotEmpty()) Text(text, color = MaterialTheme.colorScheme.error)
}

@Composable
private fun Primary(
    text: String,
    enabled: Boolean = true,
    onClick: () -> Unit,
) {
    Button(onClick = onClick, enabled = enabled) { Text(text) }
}

@Composable
private fun Field(
    label: String,
    value: String,
    onChange: (String) -> Unit,
    keyboard: KeyboardType = KeyboardType.Text,
    secret: Boolean = false,
) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(label) },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = keyboard, autoCorrectEnabled = false),
        visualTransformation = if (secret) PasswordVisualTransformation() else VisualTransformation.None,
        modifier = Modifier.fillMaxWidth(),
    )
}

@Composable
private fun PinField(
    label: String,
    value: String,
    onChange: (String) -> Unit,
) {
    Field(
        label,
        value,
        { typed -> onChange(typed.filter { it in '0'..'9' }.take(PinPolicy.LENGTH)) },
        KeyboardType.NumberPassword,
        secret = true,
    )
}

/** Cores das pessoas: anel, fundo e inicial (docs/design/tokens.md). */
private val personColors =
    mapOf(
        "person.1" to Triple(Color(0xFFC9821F), Color(0xFFFBEBCB), Color(0xFF7A4A0E)),
        "person.2" to Triple(Color(0xFF3F78A6), Color(0xFFDCE8F2), Color(0xFF23506F)),
        "person.3" to Triple(Color(0xFF5E8A3A), Color(0xFFE2EDD6), Color(0xFF3B5A22)),
        "person.4" to Triple(Color(0xFFB0476C), Color(0xFFF6DDE6), Color(0xFF7E2848)),
        "person.5" to Triple(Color(0xFF8B8178), Color(0xFFECE7E1), Color(0xFF4A433C)),
    )

@Composable
internal fun Avatar(
    color: String?,
    letter: String,
    photo: String? = null,
    size: Dp = 64.dp,
) {
    val (ring, container, initial) = personColors[color] ?: personColors.getValue("person.1")
    Box(
        Modifier
            .size(size)
            .border(size / 32, ring, CircleShape)
            .padding(size / 16)
            .background(container, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        val image = photoImage(photo)
        if (image == null) {
            Text(letter, color = initial, fontSize = (size.value * 3 / 8).sp)
        } else {
            val shape = Modifier.fillMaxSize().clip(CircleShape)
            Image(image, null, shape, contentScale = ContentScale.Crop)
        }
    }
}

internal fun roleName(role: String) =
    when (role) {
        "admin" -> "Admin"
        "member" -> "Membro"
        else -> "Criança"
    }
