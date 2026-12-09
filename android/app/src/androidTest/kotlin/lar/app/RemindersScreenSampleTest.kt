package lar.app

import android.graphics.Bitmap
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.io.PlatformTestStorageRegistry
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import lar.app.settings.Appearance
import lar.app.settings.BackupSummary
import lar.app.settings.packBackup
import lar.app.sync.LocalRow
import lar.app.today.AdminAlert
import lar.app.today.packAlerts
import lar.app.ui.AlarmHealth
import lar.app.ui.AppBottomBar
import lar.app.ui.MoreContent
import lar.app.ui.ReminderActions
import lar.app.ui.RemindersContent
import lar.app.ui.SettingsContent
import lar.app.ui.theme.LarTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant
import java.time.ZoneId
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** Quinta, 10/06/2027, 12:00 na casa. */
private val NOW = Instant.parse("2027-06-10T15:00:00Z")

private fun row(
    id: String,
    vararg values: Pair<String, String>,
) = LocalRow(id, values.associate { (field, value) -> field to JsonPrimitive(value) })

private fun both() = JsonArray(listOf(JsonPrimitive("u-ana"), JsonPrimitive("u-bruno")))

private fun reminder(
    id: String,
    vararg values: Pair<String, JsonElement>,
) = LocalRow(id, mapOf<String, JsonElement>("recipient_user_ids" to both()) + values)

private fun user(
    id: String,
    person: String,
) = row(id, "person_id" to person).let { it.copy(values = it.values + ("active" to JsonPrimitive(true))) }

/** A família de exemplo (docs/familia-de-exemplo.md). */
private val family =
    HomeState(
        people =
            listOf(
                row("p-ana", "nickname" to "Ana", "color" to "person.5"),
                row("p-bruno", "nickname" to "Bruno", "color" to "person.2"),
                row("p-clara", "nickname" to "Clara", "color" to "person.4", "birth_date" to "2017-06-12"),
            ),
        groups = emptyList(),
        users = listOf(user("u-ana", "p-ana"), user("u-bruno", "p-bruno")),
        role = "admin",
        userId = "u-ana",
        pending = 0,
        lastOk = 0,
        failed = false,
        notice = null,
        firstSync = false,
        pushHint = null,
        tasks = listOf(row("t-agenda", "title" to "Assinar a agenda escolar", "due_date" to "2027-06-11")),
        reminders =
            listOf(
                reminder(
                    "r-natacao",
                    "origin" to JsonPrimitive("manual"),
                    "title" to JsonPrimitive("Natação: levar touca"),
                    "subject_person_id" to JsonPrimitive("p-clara"),
                    "time_of_day" to JsonPrimitive("16:30"),
                    "start_date" to JsonPrimitive("2027-06-09"),
                    "recurrence" to
                        JsonObject(
                            mapOf(
                                "freq" to JsonPrimitive("weekly"),
                                "byweekday" to JsonArray(listOf(JsonPrimitive("th"), JsonPrimitive("fr"))),
                            ),
                        ),
                ),
                reminder(
                    "r-agenda",
                    "origin" to JsonPrimitive("task"),
                    "linked_id" to JsonPrimitive("t-agenda"),
                    "lead_minutes" to JsonPrimitive(0),
                ),
            ),
    )

/** Desenha as telas de Lembretes num Android de verdade e guarda os PNGs para o Warley conferir. */
@RunWith(AndroidJUnit4::class)
class RemindersScreenSampleTest {
    @get:Rule
    val compose = createComposeRule()

    private var dark = false

    private fun show(content: @Composable () -> Unit) {
        compose.setContent {
            LarTheme(dark) {
                Surface(Modifier.fillMaxSize()) {
                    Column {
                        Box(Modifier.weight(1f)) { content() }
                        AppBottomBar("more") {}
                    }
                }
            }
        }
    }

    private fun reminders(
        state: HomeState,
        health: AlarmHealth = AlarmHealth(),
    ) = show { RemindersContent(state, false, NOW, ZoneId.of("America/Sao_Paulo"), ReminderActions(), health) }

    /** Com um diálogo aberto há duas raízes: a imagem é a do diálogo. */
    private fun png(
        name: String,
        dialog: Boolean = false,
    ) {
        val node = if (dialog) compose.onNode(isDialog()) else compose.onRoot()
        val bitmap = node.captureToImage().asAndroidBitmap()
        val storage = PlatformTestStorageRegistry.getInstance()
        assertTrue(storage.openOutputFile(name).use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) })
    }

    @Test
    fun listaEDetalhe() {
        reminders(family)
        // A barra de baixo também tem "Hoje".
        compose.onAllNodesWithText("Hoje").onFirst().assertExists()
        compose.onNodeWithText("Amanhã").assertExists()
        png("lembretes.png")
        compose.onNodeWithText("Assinar a agenda escolar").performScrollTo().performClick()
        compose.onNodeWithText("Vem da tarefa. O horário muda lá.").assertIsDisplayed()
        compose.onNodeWithText("Abrir em Tarefas").assertExists()
        png("lembretes-detalhe.png", dialog = true)
    }

    @Test
    fun vazioComNotificacoesDesligadas() {
        reminders(family.copy(reminders = emptyList(), people = emptyList()), AlarmHealth(notifications = false))
        compose.onNodeWithText("Nenhum lembrete nos próximos 7 dias.").assertExists()
        compose.onNodeWithText("Ligar").assertIsDisplayed()
        png("lembretes-vazio.png")
    }

    @Test
    fun novoLembrete() {
        reminders(family)
        compose.onNodeWithText("Novo lembrete").performClick()
        compose.onNodeWithText("O que lembrar").assertExists()
        compose.onNodeWithText("Você").assertExists()
        png("lembretes-novo.png")
    }

    @Test
    fun maisEAjustes() {
        show { MoreContent {} }
        compose.onNodeWithText("Lembretes").assertIsDisplayed()
        png("mais.png")
    }

    @Test
    fun ajustes() {
        show { SettingsContent(family, AlarmHealth()) {} }
        compose.onNodeWithText("Avisar aniversários").performScrollTo().assertIsDisplayed()
        png("ajustes-lembretes.png")
    }

    // Critérios 2 e 3 de docs/modulos/ajustes.md.
    @Test
    fun ajustesDaAdmin() {
        val state =
            family.copy(
                serverStatus = packAlerts(listOf(AdminAlert("hd_stale", days = 9))),
                serverStatusAt = Instant.parse("2027-06-10T10:40:00Z").toEpochMilli(),
                serverBackup =
                    packBackup(
                        BackupSummary(
                            finishedAt = "2027-06-10T06:07:12Z",
                            ok = true,
                            b2Ok = true,
                            b2SizeBytes = 3_221_225_472,
                            hdLastOkAt = "2027-06-01T06:07:02Z",
                            restoreTestedOn = "2027-04-02",
                            diskUsedPct = 41,
                        ),
                    ),
                published = "0.14.0 (57)",
            )
        show { SettingsContent(state, AlarmHealth(), host = "casa.exemplo.com.br", now = NOW) {} }
        compose.onNodeWithText("Situação de hoje, 07:40").assertExists()
        compose.onNodeWithText("0.14.0 (57)").assertExists()
        png("ajustes-admin.png")
        compose.onNodeWithText("3,2 GB de 10 GB grátis").performScrollTo().assertIsDisplayed()
        png("ajustes-admin-backup.png")
    }

    // Critério 6: sem o arquivo de situação, só a frase; nenhum dado inventado.
    @Test
    fun ajustesSemArquivoDeSituacao() {
        val state = family.copy(serverStatus = packAlerts(listOf(AdminAlert("status_missing"))), serverStatusAt = 1)
        show { SettingsContent(state, AlarmHealth()) {} }
        compose
            .onNodeWithText("Não encontrei a situação do backup. Confira o serviço de backup no servidor.")
            .assertExists()
        compose.onNodeWithText("Backup").assertDoesNotExist()
        compose.onNodeWithText("Disco de dados").assertDoesNotExist()
    }

    // Critério 8: a versão nova aparece para quem não é admin também.
    @Test
    fun ajustesComVersaoNova() {
        show { SettingsContent(family.copy(role = "member", update = "0.15.0"), AlarmHealth()) {} }
        compose.onNodeWithText("Tem uma versão nova do app").assertIsDisplayed()
        compose.onNodeWithText("Atualizar").assertIsDisplayed()
    }

    // Critério 4: o membro não vê o que é do servidor, mesmo com algo guardado.
    @Test
    fun ajustesDoMembro() {
        val state = family.copy(role = "member", userId = "u-bruno", serverStatusAt = 1, published = "0.14.0 (57)")
        show { SettingsContent(state, AlarmHealth()) {} }
        compose.onNodeWithText("Este celular").assertIsDisplayed()
        compose.onNodeWithText("Servidor da casa").assertDoesNotExist()
        compose.onNodeWithText("0.14.0 (57)").assertDoesNotExist()
        png("ajustes-membro.png")
    }

    // Critérios 10 e 16 de docs/modulos/ajustes.md: o membro também escolhe.
    @Test
    fun aparenciaNoEscuro() {
        dark = true
        val chosen = mutableListOf<Appearance>()
        show {
            SettingsContent(
                family.copy(role = "member"),
                AlarmHealth(),
                appearance = Appearance.Dark,
                chooseAppearance = { chosen += it },
            ) {}
        }
        png("ajustes-escuro.png")
        compose.onNodeWithText("Igual ao celular").performScrollTo().performClick()
        compose.onNodeWithText("Escuro").assertIsSelected()
        png("ajustes-aparencia-escuro.png")
        assertEquals(listOf(Appearance.System), chosen)
    }
}
