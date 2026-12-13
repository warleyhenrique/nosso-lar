package lar.app

import android.graphics.Bitmap
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.io.PlatformTestStorageRegistry
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import lar.app.sync.LocalRow
import lar.app.today.AdminAlert
import lar.app.today.packAlerts
import lar.app.ui.AlarmHealth
import lar.app.ui.AppBottomBar
import lar.app.ui.TodayActions
import lar.app.ui.TodayContent
import lar.app.ui.UpdateRequired
import lar.app.ui.theme.LarTheme
import lar.app.update.UpdateStatus
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant
import java.time.ZoneId
import kotlin.test.assertEquals
import kotlin.test.assertTrue

private val NOW = Instant.parse("2027-06-10T12:00:00Z")
private val ZONE = ZoneId.of("America/Sao_Paulo")

private fun row(
    id: String,
    vararg values: Pair<String, String>,
) = LocalRow(id, values.associate { (field, value) -> field to JsonPrimitive(value) })

private fun LocalRow.with(
    field: String,
    vararg ids: String,
) = copy(values = values + (field to JsonArray(ids.map(::JsonPrimitive))))

private val family =
    HomeState(
        people =
            listOf(
                row("p-ana", "name" to "Ana Souza", "color" to "person-coral"),
                row("p-bruno", "name" to "Bruno Souza", "color" to "person-green"),
            ),
        groups = emptyList(),
        users = listOf(row("u-ana", "person_id" to "p-ana")),
        role = "admin",
        userId = "u-ana",
        pending = 0,
        lastOk = 0,
        failed = false,
        notice = null,
        firstSync = false,
        pushHint = null,
        serverStatus = packAlerts(listOf(AdminAlert("backup_failed"), AdminAlert("disk_high", pct = 82))),
        events =
            listOf(
                row(
                    "e-reuniao",
                    "title" to "Reunião de pais",
                    "starts_at" to "2027-06-10T22:00:00Z",
                    "ends_at" to "2027-06-10T23:00:00Z",
                ).with("participant_ids", "p-ana", "p-bruno"),
            ),
        tasks =
            listOf(
                row(
                    "t-lixo",
                    "title" to "Levar o lixo reciclável",
                    "assignee_person_id" to "p-bruno",
                    "due_date" to "2027-06-10",
                ),
                row("t-luz", "title" to "Pagar a luz", "assignee_person_id" to "p-ana", "due_date" to "2027-06-08"),
            ),
        reminders =
            listOf(
                row("r-touca", "title" to "Natação: levar touca", "fires_at" to "2027-06-10T19:30:00Z")
                    .with("recipient_user_ids", "u-ana"),
                row("r-cnh", "origin" to "expiry", "linked_id" to "d-cnh").with("recipient_user_ids", "u-ana"),
            ),
        documentTypes = listOf(row("cnh", "name" to "CNH", "notice_days" to "60")),
        documents =
            listOf(
                row("d-cnh", "type_id" to "cnh", "expires_on" to "2027-07-20").with("person_ids", "p-ana"),
            ),
        lists = listOf(row("l-mercado", "name" to "Mercado", "kind" to "shopping")),
        items = listOf(row("i-1", "list_id" to "l-mercado", "text" to "Leite")),
    )

/** Desenha o Hoje num Android de verdade e guarda os PNGs para o Warley conferir. */
@RunWith(AndroidJUnit4::class)
class TodayScreenSampleTest {
    @get:Rule
    val compose = createComposeRule()

    private var dark = false

    private fun show(
        state: HomeState,
        actions: TodayActions = TodayActions(),
        health: AlarmHealth = AlarmHealth(),
    ) {
        compose.setContent {
            LarTheme(dark) {
                Surface(Modifier.fillMaxSize()) {
                    Column {
                        Box(Modifier.weight(1f)) { TodayContent(state, false, NOW, ZONE, actions, health) }
                        AppBottomBar("today") {}
                    }
                }
            }
        }
    }

    private fun png(name: String) {
        val bitmap = compose.onRoot().captureToImage().asAndroidBitmap()
        val storage = PlatformTestStorageRegistry.getInstance()
        assertTrue(storage.openOutputFile(name).use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) })
    }

    @Test
    fun oDiaEDesfazer() {
        val undone = mutableListOf<String>()
        show(family, TodayActions(undo = { undone += it.id }))
        compose.onNodeWithText("Bom dia, Ana").assertIsDisplayed()
        // A reunião das 19:00, o lixo do Bruno e a touca das 16:30 (ADR 0045).
        compose.onNodeWithText("3 coisas pra hoje.").assertIsDisplayed()
        compose.onNodeWithText("A seguir, às 16:30").assertIsDisplayed()
        compose.onNodeWithText("Sua CNH vence em 40 dias").assertIsDisplayed()
        compose.onNodeWithText("O backup de hoje falhou").assertIsDisplayed()
        compose.onNodeWithText("Agora").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Bom dia, Ana").performScrollTo()
        png("hoje.png")
        compose.onNodeWithContentDescription("Feita: Levar o lixo reciclável").performScrollTo().performClick()
        compose.onNodeWithText("Desfazer").performClick()
        assertEquals(listOf("t-lixo"), undone)
        compose.onNodeWithText("Mercado: 1 item").performScrollTo().assertIsDisplayed()
        png("hoje-fim.png")
        // Critério 6: sem saúde e sem alimentação na F1.
        compose.onNodeWithText("Remédios de hoje").assertDoesNotExist()
        compose.onNodeWithText("Alimentação").assertDoesNotExist()
    }

    private val remedies =
        family.copy(
            people =
                family.people +
                    row("p-davi", "name" to "Davi Souza", "birth_date" to "2020-03-15")
                        .with("guardian_user_ids", "u-ana"),
            medications =
                listOf(
                    row("m-amox", "person_id" to "p-davi", "name" to "Amoxicilina", "starts_on" to "2027-06-01")
                        .with("times", "08:00", "15:00"),
                ),
            vaccinations =
                listOf(
                    row(
                        "v-bcg",
                        "person_id" to "p-davi",
                        "vaccine" to "BCG",
                        "calendar_key" to "bcg",
                        "due_on" to "2026-06-01",
                    ),
                ),
        )

    @Test
    fun remediosEAvisoDeSaude() {
        val marked = mutableListOf<Pair<String, String>>()
        val drafts = mutableListOf<String>()
        show(
            remedies,
            TodayActions(
                markDose = { id, _, status -> marked += id to status },
                createTaskFrom = { drafts += it.title },
            ),
        )
        compose.onNodeWithText("Vacina BCG de Davi atrasada").performScrollTo().assertIsDisplayed()
        compose.onNodeWithContentDescription("Criar tarefa: Vacina BCG de Davi atrasada").performClick()
        // Só a Ana é adulta nesta casa de exemplo: todo adulto vê a saúde, o título vai detalhado.
        assertEquals(listOf("Dar a dose de BCG de Davi"), drafts)
        // Critério 2: às 09:00 a dose das 08:00 está esquecida e o "Tomei" a registra.
        compose.onNodeWithText("Davi · Dose das 08:00 esquecida").performScrollTo().assertIsDisplayed()
        png("hoje-remedios.png")
        compose.onNodeWithContentDescription("Tomei: Amoxicilina de Davi").performScrollTo().performClick()
        assertEquals(listOf("m-amox" to "taken"), marked)
    }

    @Test
    fun versaoNova() {
        var asked = 0
        show(family.copy(update = "0.14.0-abc"), TodayActions(update = { asked++ }))
        compose.onNodeWithText("Tem uma versão nova do app").assertIsDisplayed()
        png("hoje-versao-nova.png")
        compose.onNodeWithText("Atualizar").performClick()
        assertEquals(1, asked)
    }

    @Test
    fun atualizeOApp() {
        compose.setContent {
            LarTheme { Surface(Modifier.fillMaxSize()) { UpdateRequired(UpdateStatus.Idle, {}, {}) } }
        }
        compose.onNodeWithText("Atualize o app").assertIsDisplayed()
        png("atualize-o-app.png")
    }

    @Test
    fun agoraSoComCompromissoComHorario() {
        val holiday = row("e-feriado", "title" to "Feriado", "start_date" to "2027-06-10", "end_date" to "2027-06-10")
        val allDay = holiday.copy(values = holiday.values + ("all_day" to JsonPrimitive(true)))
        show(family.copy(events = listOf(allDay)))
        compose.onNodeWithText("Feriado").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Agora").assertDoesNotExist()
    }

    @Test
    fun adicionar() {
        val chosen = mutableListOf<String>()
        show(family, TodayActions(add = { chosen += it }))
        compose.onNodeWithContentDescription("Adicionar").performClick()
        compose.onNodeWithText("Item de compras").assertIsDisplayed()
        compose.onNodeWithText("Tarefa").performClick()
        assertEquals(listOf("task"), chosen)
    }

    @Test
    fun quemNaoEAdminNaoVeAAdministracao() {
        show(family.copy(role = "member"), health = AlarmHealth(notifications = false))
        compose.onNodeWithText("Administração").assertDoesNotExist()
        compose.onNodeWithText("As notificações do Nosso Lar estão desligadas.", substring = true).assertIsDisplayed()
    }

    private val quiet =
        family.copy(
            role = "member",
            events = emptyList(),
            tasks = emptyList(),
            reminders = emptyList(),
            documents = emptyList(),
            items = emptyList(),
        )

    @Test
    fun nadaParaHoje() {
        val chosen = mutableListOf<String>()
        show(quiet, TodayActions(add = { chosen += it }))
        compose.onNodeWithText("Nada para hoje. Aproveite a manhã.").assertIsDisplayed()
        compose.onNodeWithText("Nada pra hoje.").assertIsDisplayed()
        compose.onNodeWithText("A seguir", substring = true).assertDoesNotExist()
        compose.onNodeWithText("Nenhuma tarefa para hoje.").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Bom dia, Ana").performScrollTo()
        png("hoje-vazio.png")
        compose.onNodeWithText("Semana livre por enquanto.").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Nova tarefa").performScrollTo().performClick()
        assertEquals(listOf("task"), chosen)
    }

    @Test
    fun proximosDiasEProximasTarefas() {
        val meeting =
            row(
                "e-escola",
                "title" to "Reunião da escola",
                "starts_at" to "2027-06-15T22:00:00Z",
                "ends_at" to "2027-06-15T23:00:00Z",
            )
        val sign =
            row("t-agenda", "title" to "Assinar a agenda", "assignee_person_id" to "p-ana", "due_date" to "2027-06-11")
        val opened = mutableListOf<String>()
        show(
            quiet.copy(events = listOf(meeting), tasks = listOf(sign)),
            TodayActions(openAgenda = { day, _ -> opened += day }),
        )
        compose.onNodeWithText("Assinar a agenda").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("amanhã · Ana").assertIsDisplayed()
        compose.onNodeWithText("Reunião da escola").performScrollTo()
        compose.onNodeWithContentDescription("ter, 15/06", useUnmergedTree = true).assertIsDisplayed()
        png("hoje-proximos.png")
        compose.onNodeWithText("Reunião da escola").performClick()
        assertEquals(listOf("2027-06-15"), opened)
    }

    @Test
    fun aCriancaNaoTemBotaoDeCriar() {
        show(quiet.copy(role = "child"))
        compose.onNodeWithText("Nenhuma tarefa para hoje.").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Nova tarefa").assertDoesNotExist()
        compose.onNodeWithText("Novo evento").assertDoesNotExist()
    }

    @Test
    fun modulosETocar() {
        val opened = mutableListOf<String>()
        show(family, TodayActions(openModule = { opened += it }))
        // A grade é a última coisa da tela: rolar até a última linha mostra a grade toda.
        compose.onNodeWithText("Ajustes").performScrollTo()
        compose.onNodeWithText("Módulos").assertIsDisplayed()
        compose.onNodeWithText("1 guardado").assertIsDisplayed()
        compose.onNodeWithText("2 pessoas").assertIsDisplayed()
        compose.onNodeWithText("Nada marcado").assertIsDisplayed()
        png("hoje-modulos.png")
        compose.onNodeWithText("Documentos").performClick()
        compose.onNodeWithText("Ajustes").performClick()
        assertEquals(listOf("documents", "settings"), opened)
    }

    @Test
    fun aSeguirAbreOLembrete() {
        var reminders = 0
        show(family, TodayActions(openReminders = { reminders++ }))
        compose.onNodeWithText("A seguir, às 16:30").performClick()
        compose.runOnIdle { assertEquals(1, reminders) }
    }

    @Test
    fun aCriancaVeSoOsModulosDela() {
        show(quiet.copy(role = "child"))
        compose.onNodeWithText("Módulos").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Lembretes").assertExists()
        compose.onNodeWithText("Saúde").assertDoesNotExist()
        compose.onNodeWithText("Documentos").assertDoesNotExist()
    }

    @Test
    fun noPrimeiroSyncNaoHaCartoes() {
        show(quiet.copy(firstSync = true))
        compose.onNodeWithText("Nada pra hoje.").assertDoesNotExist()
        compose.onNodeWithText("Módulos").assertDoesNotExist()
        compose.onNodeWithText("Agenda de hoje").assertDoesNotExist()
        compose.onNodeWithText("Nenhuma tarefa para hoje.").assertDoesNotExist()
    }

    @Test
    fun hojeNoEscuro() {
        dark = true
        show(family)
        png("hoje-escuro.png")
    }
}
