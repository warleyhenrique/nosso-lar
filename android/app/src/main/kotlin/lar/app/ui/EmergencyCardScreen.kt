package lar.app.ui

import android.content.Intent
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import lar.app.R
import lar.app.health.EmergencyContactLine
import lar.app.health.EmergencyEntry
import lar.app.health.EmergencyFiles
import lar.app.health.EmergencyOpening
import lar.app.health.bloodText
import lar.app.health.today
import lar.app.people.age
import lar.app.sync.uuidV7
import lar.app.ui.kit.LarCard
import lar.app.ui.kit.LarIconButton
import lar.app.ui.kit.ListRow
import lar.app.ui.kit.PersonAvatar
import lar.app.ui.kit.heading
import lar.app.ui.theme.LarIcon
import lar.app.ui.theme.LarTheme
import java.time.Instant
import java.time.LocalDate

/** O texto de uma ficha sem o plano: o de dentro do app diz o que fazer; o da tela de PIN, só o fato. */
internal const val NO_PLAN_IN_APP = "Sem plano ligado. Guarde a carteirinha em Documentos e escolha aqui."
internal const val NO_PLAN_LOCKED = "Sem plano de saúde registrado."
internal const val NO_ALLERGY = "Nenhuma alergia registrada."
internal const val NO_CONDITION = "Nenhuma condição registrada."

/**
 * A ficha de emergência (docs/modulos/saude.md): só estes campos, nunca exames, consultas, documentos
 * nem anotações. A de dentro do app e a da tela de PIN usam a mesma.
 */
@Composable
internal fun EmergencyCardView(
    entry: EmergencyEntry,
    photo: ImageBitmap?,
    color: String?,
    today: LocalDate,
    noPlan: String,
) {
    val context = LocalContext.current
    Row(
        horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.md),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        PersonAvatar(entry.name.take(1).uppercase(), color, photo, size = 64.dp)
        Column {
            Text(entry.name, Modifier.heading(), style = MaterialTheme.typography.headlineMedium)
            entry.birthDate?.let {
                Text(
                    age(it, today),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
    LarCard {
        ListRow(entry.bloodType?.let(::bloodText) ?: "Não informado", support = "Tipo sanguíneo")
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        ListRow(entry.allergies ?: NO_ALLERGY, support = "Alergias")
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        ListRow(entry.conditions ?: NO_CONDITION, support = "Condições")
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        val medications = entry.medications.joinToString("\n") { listOfNotNull(it.name, it.dose).joinToString(" · ") }
        ListRow(medications.ifEmpty { "—" }, support = "Remédios em uso")
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        if (entry.insuranceName == null) {
            ListRow(noPlan, support = "Plano de saúde")
        } else {
            ListRow(
                entry.insuranceName,
                support = listOfNotNull("Plano de saúde", entry.insuranceNumber).joinToString(" · "),
            )
        }
    }
    Text("Contatos de emergência", style = MaterialTheme.typography.titleMedium)
    if (entry.contacts.isEmpty()) {
        Muted("Nenhum contato registrado.")
    } else {
        LarCard {
            entry.contacts.forEachIndexed { index, contact ->
                if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                ContactRow(contact) { context.dial(it) }
            }
        }
    }
}

@Composable
private fun ContactRow(
    contact: EmergencyContactLine,
    call: (String) -> Unit,
) {
    val phone = contact.phone
    ListRow(
        contact.name,
        if (phone == null) Modifier else Modifier.clickable(onClickLabel = "Ligar", role = Role.Button) { call(phone) },
        support = phone,
        trailing = {
            if (phone !=
                null
            ) {
                LarIcon(R.drawable.ms_smartphone, null, Modifier.size(24.dp), MaterialTheme.colorScheme.primary)
            }
        },
    )
}

/** Abre o discador com o número; quem toca em "Ligar" confirma lá. */
private fun android.content.Context.dial(phone: String) {
    val number = phone.filter { it.isDigit() || it == '+' }
    if (number.isEmpty()) return
    runCatching {
        startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$number")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
}

/** A foto que veio dentro da cópia: a tela de PIN não abre o armazém de fotos. */
@Composable
private fun copyPhoto(entry: EmergencyEntry): ImageBitmap? =
    remember(entry.personId, entry.photo) {
        entry
            .photoBytes()
            ?.let { BitmapFactory.decodeByteArray(it, 0, it.size) }
            ?.asImageBitmap()
    }

/** Uma tela por cima da de PIN: a lista de quem está na cópia e a ficha de cada um. Só lê o arquivo. */
@Composable
internal fun EmergencyLockedContent(
    entries: List<EmergencyEntry>,
    today: LocalDate,
    opened: (EmergencyEntry) -> Unit,
    back: () -> Unit,
) {
    GuardScreen()
    var chosen by rememberSaveable { mutableStateOf<String?>(entries.singleOrNull()?.personId) }
    val entry = entries.find { it.personId == chosen }
    // Cada vez que uma ficha aparece, a abertura fica anotada.
    // Girar a tela refaz o efeito; quem já foi anotado nesta abertura não é anotado de novo.
    var logged by rememberSaveable { mutableStateOf<String?>(null) }
    LaunchedEffect(entry?.personId) {
        val id = entry?.personId
        if (entry != null && id != logged) {
            logged = id
            opened(entry)
        }
    }
    BackHandler { if (entry != null && entries.size > 1) chosen = null else back() }
    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
        Column(
            Modifier
                .safeDrawingPadding()
                .imePadding()
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(LarTheme.spacing.md),
            verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.md),
        ) {
            LarIconButton(R.drawable.ms_arrow_back, "Voltar", {
                if (entry != null &&
                    entries.size > 1
                ) {
                    chosen = null
                } else {
                    back()
                }
            })
            if (entry == null) {
                Text("Ficha de emergência", Modifier.heading(), style = MaterialTheme.typography.headlineLarge)
                LarCard {
                    entries.forEachIndexed { index, each ->
                        if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                        ListRow(
                            each.name,
                            Modifier.clickable(onClickLabel = "Abrir", role = Role.Button) { chosen = each.personId },
                            trailing = {
                                LarIcon(
                                    R.drawable.ms_chevron_right,
                                    null,
                                    Modifier.size(24.dp),
                                    MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            },
                        )
                    }
                }
            } else {
                EmergencyCardView(entry, copyPhoto(entry), null, today, NO_PLAN_LOCKED)
            }
        }
    }
}

/** Lê a cópia (fora da tela principal) e anota as aberturas no arquivo de saída. */
@Composable
internal fun EmergencyLockedScreen(back: () -> Unit) {
    val context = LocalContext.current.applicationContext
    val entries by produceState<List<EmergencyEntry>?>(null) {
        value = withContext(Dispatchers.IO) { EmergencyFiles.of(context).read() }
    }
    val list = entries ?: return
    if (list.isEmpty()) {
        // A cópia sumiu (a ficha foi desligada): volta para o PIN.
        LaunchedEffect(Unit) { back() }
        return
    }
    EmergencyLockedContent(
        list,
        today(),
        opened = { entry ->
            val opening = EmergencyOpening(uuidV7().toString(), entry.personId, Instant.now().toString())
            // Fora da thread da tela; falhar aqui não pode derrubar a ficha.
            Thread { runCatching { EmergencyFiles.of(context).addOpening(opening) } }.start()
        },
        back = back,
    )
}
