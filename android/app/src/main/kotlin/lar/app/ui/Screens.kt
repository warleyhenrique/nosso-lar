package lar.app.ui

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import lar.app.HomeState
import lar.app.LarViewModel
import lar.app.R
import lar.app.flow.Screen
import lar.app.ui.kit.ConfirmDialog
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonVariant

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
    val entry =
        EntryActions(
            unlock = {
                model.flow.unlock(it)
                model.run { checkDevice() }
            },
            askBiometric = askBiometric,
            leave = { model.leave() },
            reconnect = { model.flow.reconnect() },
        )
    val pairing =
        PairingActions(
            connect = { address -> model.run { connect(address) } },
            choose = { who, user -> model.flow.choose(who, user) },
            back = { model.flow.back() },
            pair = { password, name -> model.run { pair(password, name) } },
            createPin = { pin, repeated -> model.flow.createPin(pin, repeated) },
            chooseBiometric = { use ->
                model.flow.chooseBiometric(use)
                model.run { checkDevice() }
            },
        )
    when (screen) {
        Screen.Loading -> Surface(Modifier.fillMaxSize()) {}
        is Screen.Connect -> ConnectContent(screen, busy, pairing)
        is Screen.Who -> WhoContent(screen, pairing)
        is Screen.Password -> PasswordContent(screen, busy, pairing)
        is Screen.CreatePin -> CreatePinContent(screen, pairing)
        Screen.OfferBiometric -> OfferBiometricContent(canUseBiometric, pairing)
        is Screen.Locked -> LockedContent(screen, canUseBiometric, entry)
        is Screen.Disconnected -> DisconnectedContent(screen, entry)
        is Screen.Home -> Unit
    }
}

@Composable
private fun LeaveButton(model: LarViewModel) {
    var leaving by remember { mutableStateOf(false) }
    LarButton(
        "Sair deste celular",
        { leaving = true },
        variant = LarButtonVariant.Ghost,
        icon = R.drawable.ms_logout,
    )
    if (leaving) LeaveDialog({ model.leave() }) { leaving = false }
}

@Composable
internal fun LeaveDialog(
    leave: () -> Unit,
    onDismiss: () -> Unit,
) {
    ConfirmDialog(
        title = "Sair deste celular?",
        text = "Os dados da casa saem deste celular. Para voltar, conecte de novo com sua senha.",
        action = "Sair deste celular",
        onConfirm = {
            onDismiss()
            leave()
        },
        onDismiss = onDismiss,
    )
}

internal fun roleName(role: String) =
    when (role) {
        "admin" -> "Admin"
        "member" -> "Membro"
        else -> "Criança"
    }
