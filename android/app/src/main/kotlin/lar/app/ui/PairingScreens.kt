package lar.app.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardType
import lar.api.model.HelloUser
import lar.app.R
import lar.app.flow.Screen
import lar.app.security.PinPolicy
import lar.app.ui.kit.EntryFrame
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.kit.LarTextField
import lar.app.ui.kit.ListRow
import lar.app.ui.kit.Notice
import lar.app.ui.kit.NoticeTone
import lar.app.ui.kit.PersonAvatar
import lar.app.ui.kit.heading
import lar.app.ui.theme.LarIcon

/** O que as telas de pareamento pedem para fora; sem o modelo, dá para desenhá-las no teste. */
internal class PairingActions(
    val connect: (String) -> Unit,
    val choose: (Screen.Who, HelloUser) -> Unit,
    val back: () -> Unit,
    val pair: (password: String, deviceName: String) -> Unit,
    val createPin: (pin: String, repeated: String) -> Unit,
    val chooseBiometric: (Boolean) -> Unit,
)

@Composable
internal fun ConnectContent(
    screen: Screen.Connect,
    busy: Boolean,
    actions: PairingActions,
) {
    var address by rememberSaveable { mutableStateOf("") }
    EntryFrame {
        Heading("Conectar à casa", "Ligue a VPN e digite o endereço da casa.")
        Field(
            "Endereço da casa",
            address,
            { address = it },
            icon = R.drawable.ms_dns,
            keyboard = KeyboardType.Uri,
            isError = screen.error.isNotEmpty(),
        )
        ErrorNotice(screen.error)
        LarButton("Conectar", { actions.connect(address) }, Modifier.fillMaxWidth(), enabled = !busy)
    }
}

@Composable
internal fun WhoContent(
    screen: Screen.Who,
    actions: PairingActions,
) {
    EntryFrame(screen.homeName) {
        Heading("Quem está usando este celular?")
        if (screen.users.isEmpty()) {
            Notice("Ninguém tem acesso ainda. Peça ao admin para criar seu usuário.")
        } else {
            Column {
                screen.users.forEach { user ->
                    ListRow(
                        title = user.name,
                        modifier =
                            Modifier
                                .clip(MaterialTheme.shapes.large)
                                .clickable(role = Role.Button) { actions.choose(screen, user) },
                        support = roleName(user.role.value),
                        leading = { PersonAvatar(user.initial, user.color, null) },
                        trailing = { LarIcon(R.drawable.ms_chevron_right, null) },
                    )
                }
            }
        }
        BackButton(actions.back)
    }
}

@Composable
internal fun PasswordContent(
    screen: Screen.Password,
    busy: Boolean,
    actions: PairingActions,
) {
    // A senha não vai para o estado salvo do Android.
    var password by remember { mutableStateOf("") }
    var name by rememberSaveable { mutableStateOf("Celular de ${screen.user.name}") }
    EntryFrame(screen.who.homeName) {
        Heading("Senha de ${screen.user.name}")
        Field(
            "Senha",
            password,
            { password = it },
            icon = R.drawable.ms_lock,
            keyboard = KeyboardType.Password,
            secret = true,
            revealable = true,
            isError = screen.error.isNotEmpty(),
        )
        Field("Nome deste celular", name, { name = it.take(60) }, icon = R.drawable.ms_smartphone)
        ErrorNotice(screen.error)
        LarButton("Conectar", { actions.pair(password, name) }, Modifier.fillMaxWidth(), enabled = !busy)
        BackButton(actions.back)
    }
}

@Composable
internal fun CreatePinContent(
    screen: Screen.CreatePin,
    actions: PairingActions,
) {
    var pin by remember(screen) { mutableStateOf("") }
    var repeated by remember(screen) { mutableStateOf("") }
    EntryFrame {
        Heading("Crie um PIN", "São 6 números, só deste celular, para abrir o app.")
        PinField("PIN", pin, screen.error.isNotEmpty()) { pin = it }
        PinField("Repetir o PIN", repeated, screen.error.isNotEmpty()) { repeated = it }
        ErrorNotice(screen.error)
        LarButton(
            "Salvar PIN",
            { actions.createPin(pin, repeated) },
            Modifier.fillMaxWidth(),
            enabled = pin.length == PinPolicy.LENGTH && repeated.length == PinPolicy.LENGTH,
        )
    }
}

@Composable
internal fun OfferBiometricContent(
    canUseBiometric: Boolean,
    actions: PairingActions,
) {
    if (!canUseBiometric) {
        LaunchedEffect(Unit) { actions.chooseBiometric(false) }
        Surface(Modifier.fillMaxSize()) {}
        return
    }
    EntryFrame {
        Heading("Usar a digital para abrir?", "O PIN continua valendo.")
        LarButton("Usar a digital", { actions.chooseBiometric(true) }, Modifier.fillMaxWidth())
        LarButton("Só o PIN", { actions.chooseBiometric(false) }, Modifier.fillMaxWidth(), LarButtonVariant.Ghost)
    }
}

@Composable
private fun Heading(
    title: String,
    support: String? = null,
) {
    Text(title, Modifier.heading(), style = MaterialTheme.typography.headlineMedium)
    if (support != null) {
        Text(
            support,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun ErrorNotice(text: String) {
    if (text.isNotEmpty()) Notice(text, tone = NoticeTone.Error)
}

@Composable
private fun BackButton(onClick: () -> Unit) {
    LarButton("Voltar", onClick, Modifier.fillMaxWidth(), LarButtonVariant.Ghost)
}

@Composable
private fun Field(
    label: String,
    value: String,
    onChange: (String) -> Unit,
    icon: Int,
    keyboard: KeyboardType = KeyboardType.Text,
    secret: Boolean = false,
    revealable: Boolean = false,
    isError: Boolean = false,
) {
    LarTextField(
        value = value,
        onValueChange = onChange,
        label = label,
        modifier = Modifier.fillMaxWidth(),
        keyboardOptions = KeyboardOptions(keyboardType = keyboard, autoCorrectEnabled = false),
        secret = secret,
        revealable = revealable,
        leadingIcon = icon,
        isError = isError,
    )
}

@Composable
private fun PinField(
    label: String,
    value: String,
    isError: Boolean,
    onChange: (String) -> Unit,
) {
    Field(
        label,
        value,
        { typed -> onChange(typed.filter { it in '0'..'9' }.take(PinPolicy.LENGTH)) },
        icon = R.drawable.ms_lock,
        keyboard = KeyboardType.NumberPassword,
        secret = true,
        isError = isError,
    )
}
