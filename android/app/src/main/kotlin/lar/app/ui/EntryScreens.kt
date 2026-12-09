package lar.app.ui

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import lar.app.R
import lar.app.flow.Screen
import lar.app.security.PinPolicy
import lar.app.ui.kit.EntryFrame
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.kit.LarTextField
import lar.app.ui.kit.Notice
import lar.app.ui.kit.NoticeTone
import lar.app.ui.kit.heading

/** O que as telas de entrada pedem para fora; sem o modelo, dá para desenhá-las no teste. */
internal class EntryActions(
    val unlock: (String) -> Unit,
    val askBiometric: () -> Unit,
    val leave: () -> Unit,
    val reconnect: () -> Unit,
    /** Abre a ficha de emergência das crianças com a opção ligada, sem PIN (ADR 0044). */
    val openEmergency: () -> Unit = {},
)

@Composable
internal fun LockedContent(
    screen: Screen.Locked,
    canUseBiometric: Boolean,
    actions: EntryActions,
    /** Há alguém na cópia da ficha: o atalho só aparece então. */
    emergency: Boolean = false,
) {
    // O PIN não vai para o estado salvo do Android.
    var pin by remember { mutableStateOf("") }
    var leaving by remember { mutableStateOf(false) }
    val biometric = screen.biometric && canUseBiometric
    if (biometric) LaunchedEffect(Unit) { actions.askBiometric() }

    EntryFrame {
        Text("Desbloquear", Modifier.heading(), style = MaterialTheme.typography.headlineMedium)
        LarTextField(
            value = pin,
            onValueChange = { typed ->
                val digits = typed.filter { it in '0'..'9' }.take(PinPolicy.LENGTH)
                if (digits.length == PinPolicy.LENGTH) {
                    pin = ""
                    actions.unlock(digits)
                } else {
                    pin = digits
                }
            },
            label = "PIN",
            modifier = Modifier.fillMaxWidth(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword, autoCorrectEnabled = false),
            secret = true,
            leadingIcon = R.drawable.ms_lock,
            isError = screen.error.isNotEmpty(),
        )
        if (screen.error.isNotEmpty()) Notice(screen.error, tone = NoticeTone.Error)
        if (biometric) {
            LarButton("Usar a digital", actions.askBiometric, Modifier.fillMaxWidth(), LarButtonVariant.Secondary)
        }
        if (screen.offerExit) {
            Text(
                "Muitos erros. Você pode sair deste celular e conectar de novo com sua senha.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        if (emergency) {
            LarButton(
                "Ficha de emergência",
                actions.openEmergency,
                Modifier.fillMaxWidth(),
                LarButtonVariant.Secondary,
                icon = R.drawable.ms_medication,
            )
        }
        LarButton(
            if (screen.offerExit) "Sair deste celular" else "Esqueci o PIN",
            { leaving = true },
            Modifier.fillMaxWidth(),
            LarButtonVariant.Ghost,
        )
    }
    if (leaving) LeaveDialog(actions.leave) { leaving = false }
}

@Composable
internal fun DisconnectedContent(
    screen: Screen.Disconnected,
    actions: EntryActions,
) {
    EntryFrame {
        Text(screen.message, Modifier.heading(), style = MaterialTheme.typography.headlineMedium)
        LarButton("Conectar de novo", actions.reconnect, Modifier.fillMaxWidth())
    }
}
