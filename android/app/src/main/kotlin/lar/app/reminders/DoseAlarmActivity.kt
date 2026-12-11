package lar.app.reminders

import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.theme.LarTheme

/**
 * O alarme da dose sobre a tela de bloqueio. Só "Tomei" e "Adiar 10 min": daqui não se entra no app
 * sem o PIN. O texto é o mesmo que a notificação pode mostrar ali.
 */
class DoseAlarmActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setShowWhenLocked(true)
        setTurnScreenOn(true)
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        show()
    }

    override fun onNewIntent(intent: android.content.Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        show()
    }

    private fun show() {
        val tag = intent.getStringExtra(EXTRA_TAG) ?: return finish()
        val title = intent.getStringExtra(EXTRA_TITLE).orEmpty()
        val text = intent.getStringExtra(EXTRA_TEXT)
        val warning = intent.getStringExtra(EXTRA_WARNING)
        setContent {
            LarTheme {
                DoseAlarmScreen(
                    title = title,
                    text = text,
                    warning = warning,
                    taken = { act(ACTION_TAKEN, tag) },
                    snooze = { act(ACTION_SNOOZE, tag) },
                )
            }
        }
    }

    private fun act(
        action: String,
        tag: String,
    ) {
        val app = applicationContext
        CoroutineScope(Dispatchers.IO).launch { runCatching { AlarmCenter.act(app, action, tag) } }
        finish()
    }
}

@Composable
fun DoseAlarmScreen(
    title: String,
    text: String?,
    warning: String?,
    taken: () -> Unit,
    snooze: () -> Unit,
) {
    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.surface) {
        Column(
            Modifier.verticalScroll(rememberScrollState()).padding(LarTheme.spacing.lg),
            verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.md, Alignment.CenterVertically),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(title, style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center)
            text?.let { Text(it, style = MaterialTheme.typography.bodyLarge, textAlign = TextAlign.Center) }
            warning?.let {
                Text(
                    it,
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.error,
                    textAlign = TextAlign.Center,
                )
            }
            LarButton("Tomei", taken, Modifier.fillMaxWidth())
            LarButton("Adiar 10 min", snooze, Modifier.fillMaxWidth(), variant = LarButtonVariant.Secondary)
        }
    }
}
