package lar.app

import android.graphics.Bitmap
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.io.PlatformTestStorageRegistry
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import lar.app.flow.Screen
import lar.app.health.Contact
import lar.app.health.EmergencyContactLine
import lar.app.health.EmergencyEntry
import lar.app.health.HealthLock
import lar.app.health.cardId
import lar.app.health.contactsJson
import lar.app.people.idList
import lar.app.sync.EMERGENCY_CARD
import lar.app.sync.LocalRow
import lar.app.ui.AppBottomBar
import lar.app.ui.EmergencyLockedContent
import lar.app.ui.EntryActions
import lar.app.ui.HealthActions
import lar.app.ui.HealthContent
import lar.app.ui.LockedContent
import lar.app.ui.MedicationPage
import lar.app.ui.MedicationsPage
import lar.app.ui.theme.LarTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant
import java.time.LocalDate
import kotlin.test.assertEquals
import kotlin.test.assertTrue

private val TODAY = LocalDate.parse("2027-06-10")

private fun row(
    id: String,
    vararg values: Pair<String, JsonElement>,
) = LocalRow(id, values.toMap())

private fun text(value: String) = JsonPrimitive(value)

private fun person(
    id: String,
    name: String,
    born: String,
    vararg more: Pair<String, JsonElement>,
) = row(id, "name" to text(name), "birth_date" to text(born), "color" to text("person-coral"), *more)

private fun dose(
    id: String,
    vaccine: String,
    label: String,
    vararg fields: Pair<String, String>,
) = row(
    id,
    "person_id" to text("p-davi"),
    "vaccine" to text(vaccine),
    "dose_label" to text(label),
    "calendar_key" to text(id),
    *fields.map { it.first to text(it.second) }.toTypedArray(),
)

private val family =
    HomeState(
        people =
            listOf(
                person("p-ana", "Ana Souza", "1990-03-02"),
                person("p-bruno", "Bruno Souza", "1988-08-08"),
                person(
                    "p-davi",
                    "Davi Souza",
                    "2019-05-01",
                    "guardian_user_ids" to idList(listOf("u-ana", "u-bruno")),
                ),
                person("p-clara", "Clara Souza", "2017-02-03", "guardian_user_ids" to idList(listOf("u-ana"))),
                person("p-helena", "Helena Souza", "1950-01-01"),
            ),
        groups = emptyList(),
        users =
            listOf(
                row("u-ana", "person_id" to text("p-ana"), "role" to text("admin"), "active" to JsonPrimitive(true)),
                row(
                    "u-bruno",
                    "person_id" to text("p-bruno"),
                    "role" to text("member"),
                    "active" to JsonPrimitive(true),
                ),
            ),
        role = "admin",
        userId = "u-ana",
        pending = 0,
        lastOk = 0,
        failed = false,
        notice = null,
        firstSync = false,
        pushHint = null,
        documentTypes = listOf(row("plan", "name" to text("Carteirinha do plano de saúde"))),
        documents =
            listOf(
                row(
                    "d-plano",
                    "person_ids" to idList(listOf("p-davi")),
                    "type_id" to text("plan"),
                    "title" to text("Plano Saúde Mais"),
                    "number" to text("0099 8877"),
                ),
            ),
        vaccinations =
            listOf(
                dose("v-bcg", "BCG", "dose única", "due_on" to "2019-05-01", "applied_on" to "2019-05-02"),
                dose("v-hpv", "HPV", "dose única", "due_on" to "2020-05-01"),
                dose("v-d1", "Dengue", "1ª dose", "due_on" to "2029-05-01"),
            ),
        emergencyCards =
            listOf(
                row(
                    cardId("p-davi"),
                    "person_id" to text("p-davi"),
                    "blood_type" to text("O+"),
                    "allergies" to text("dipirona"),
                    "insurance_document_id" to text("d-plano"),
                    "without_login" to JsonPrimitive(true),
                    "emergency_contacts" to
                        contactsJson(listOf(Contact.Member("p-bruno"), Contact.Typed("Vó Lúcia", "(11) 97777-0000"))),
                ),
            ),
        professionals =
            listOf(
                row(
                    "m-marta",
                    "name" to text("Dra. Marta Lima"),
                    "specialty" to text("Pediatra"),
                    "phone" to text("(11) 3000-0000"),
                    "person_ids" to idList(listOf("p-davi")),
                ),
            ),
    )

/** Desenha a Saúde num Android de verdade e guarda os PNGs para o Warley conferir. */
@RunWith(AndroidJUnit4::class)
class HealthScreenSampleTest {
    @get:Rule
    val compose = createComposeRule()

    private var dark = false
    private val saved = mutableListOf<Triple<String?, Map<String, JsonElement>, String>>()
    private val unlocked = HealthLock({ 0L }).also { it.confirm() }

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

    private fun health(
        state: HomeState = family,
        lock: HealthLock = unlocked,
        actions: HealthActions = HealthActions(save = { id, fields, entity -> saved += Triple(id, fields, entity) }),
    ) = show { HealthContent(state, false, TODAY, lock, actions, watch = false) }

    private fun png(name: String) {
        val bitmap = compose.onRoot().captureToImage().asAndroidBitmap()
        val storage = PlatformTestStorageRegistry.getInstance()
        assertTrue(storage.openOutputFile(name).use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) })
    }

    @Test
    fun listaDePessoas() {
        health()
        compose.onNodeWithText("Saúde").assertIsDisplayed()
        compose.onNodeWithText("Davi").assertIsDisplayed()
        // Quem o admin não vê leva só a ficha: Bruno, Ana vê ela mesma, Helena.
        compose.onAllNodesWithText("Ficha de emergência").onFirst().assertIsDisplayed()
        png("saude-lista.png")
    }

    @Test
    fun perfilEFichaDoDavi() {
        health()
        compose.onNodeWithText("Davi").performClick()
        compose.onNodeWithText("Dra. Marta Lima").assertIsDisplayed()
        compose.onNodeWithText("dipirona").assertIsDisplayed()
        png("saude-perfil.png")
        compose.onNodeWithText("Ver ficha").performClick()
        compose.onNodeWithText("Plano Saúde Mais").assertIsDisplayed()
        compose.onNodeWithText("Vó Lúcia").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Nenhuma condição registrada.").assertIsDisplayed()
        // Os remédios vêm na F2.4; até lá, um traço.
        compose.onNodeWithText("Remédios em uso").assertIsDisplayed()
        png("saude-ficha.png")
    }

    @Test
    fun perfilNovoDizOQueFazer() {
        health()
        compose.onNodeWithText("Clara").performClick()
        compose
            .onNodeWithText("Nada guardado da saúde de Clara ainda. Comece pelas alergias e pelo plano.")
            .assertIsDisplayed()
        png("saude-perfil-novo.png")
    }

    @Test
    fun pessoaSemResponsavelSoTemAFicha() {
        health()
        compose.onNodeWithText("Helena").performClick()
        compose
            .onNodeWithText("Ninguém responde pela saúde de Helena. Peça a um admin para definir em Família.")
            .assertIsDisplayed()
        compose.onNodeWithText("Nenhuma alergia registrada.").assertIsDisplayed()
        compose
            .onNodeWithText("Sem plano ligado. Guarde a carteirinha em Documentos e escolha aqui.")
            .assertIsDisplayed()
        png("saude-ficha-sem-responsavel.png")
    }

    @Test
    fun bruno_vaiSoNaFichaDaAna() {
        health(family.copy(role = "member", userId = "u-bruno"))
        compose.onNodeWithText("Ana").performClick()
        // Sem o perfil: só os campos da ficha.
        compose.onNodeWithText("Editar ficha").assertDoesNotExistCompat()
        compose.onNodeWithText("Tipo sanguíneo").assertIsDisplayed()
    }

    @Test
    fun carteiraDeVacinacaoDoDavi() {
        health()
        compose.onNodeWithText("Davi").performClick()
        compose.onNodeWithText("Carteira de vacinação de Davi").performScrollTo().performClick()
        compose.onNodeWithText("Vacinas de Davi").assertIsDisplayed()
        png("saude-vacinas.png")
        compose.onNodeWithText("atrasada · era para", substring = true).performScrollTo().performClick()
        compose.onNodeWithText("Registrar aplicação").assertIsDisplayed()
        png("saude-vacina-registrar.png")
    }

    @Test
    fun formularioDaFichaGravaSoOQueMudou() {
        health()
        compose.onNodeWithText("Davi").performClick()
        compose.onNodeWithText("Editar ficha").performClick()
        compose.onNodeWithText("Ficha de Davi").assertIsDisplayed()
        // A criança tem o interruptor; o adulto não.
        compose.onNodeWithText("Abrir a ficha sem PIN neste celular").performScrollTo().assertIsDisplayed()
        png("saude-ficha-form.png")
        // Os campos de texto, de cima para baixo: alergias, condições.
        compose.onAllNodes(hasSetTextAction())[1].performScrollTo().performTextInput("asma")
        // Com o teclado subindo, o toque às vezes cai fora do botão: aciona o clique direto.
        compose.onNodeWithText("Salvar").performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
        compose.runOnIdle {
            assertEquals(1, saved.size, "gravações: $saved")
            val (id, fields, entity) = saved.single()
            assertEquals(cardId("p-davi"), id)
            assertEquals(EMERGENCY_CARD, entity)
            assertEquals(setOf("conditions", "person_id"), fields.keys)
            assertEquals(JsonPrimitive("asma"), fields["conditions"])
        }
    }

    @Test
    fun fichaDeAdultoNaoTemOInterruptor() {
        health()
        compose.onNodeWithText("Ana").performClick()
        compose.onNodeWithText("Editar ficha").performClick()
        compose.onNodeWithText("Abrir a ficha sem PIN neste celular").assertDoesNotExistCompat()
    }

    @Test
    fun formularioDeProfissional() {
        health()
        compose.onNodeWithText("Clara").performClick()
        compose.onNodeWithText("Adicionar profissional").performScrollTo().performClick()
        compose.onNodeWithText("Procurar quem já está cadastrado").assertIsDisplayed()
        png("saude-profissional-novo.png")
        compose.onNodeWithText("Salvar").performScrollTo().performClick()
        // Sem nome, não grava.
        compose.onNodeWithText("Escreva o nome do profissional.").assertIsDisplayed()
        assertTrue(saved.isEmpty())
    }

    @Test
    fun travadaPedeOPinEAbreComOCerto() {
        val lock = HealthLock({ 0L })
        val tried = mutableListOf<String>()
        val actions =
            HealthActions(
                confirmPin = {
                    tried += it
                    if (it == "123456") lock.confirm().let { null } else "PIN errado."
                },
            )
        health(lock = lock, actions = actions)
        compose.onNodeWithText("Confirme para abrir a saúde.").assertIsDisplayed()
        png("saude-travada.png")
        compose.onNode(hasSetTextAction()).performTextInput("000000")
        compose.onNodeWithText("PIN errado.").assertIsDisplayed()
        compose.onNode(hasSetTextAction()).performTextInput("123456")
        compose.onNodeWithText("Davi").assertIsDisplayed()
        compose.runOnIdle { assertEquals(listOf("000000", "123456"), tried) }
    }

    @Test
    fun aCriancaNaoVe() {
        health(family.copy(role = "child"))
        compose.onNodeWithText("A saúde é só dos adultos.").assertIsDisplayed()
        compose.onNodeWithText("Davi").assertDoesNotExistCompat()
    }

    @Test
    fun saudeNoEscuro() {
        dark = true
        health()
        png("saude-lista-escuro.png")
        compose.onNodeWithText("Davi").performClick()
        png("saude-perfil-escuro.png")
    }

    @Test
    fun remediosDoDavi() {
        val remedy =
            row(
                "r-amox",
                "person_id" to text("p-davi"),
                "name" to text("Amoxicilina"),
                "dose" to text("250 mg"),
                "times" to JsonArray(listOf(text("08:00"), text("15:00"), text("22:00"))),
                "starts_on" to text("2027-06-09"),
                "ends_on" to text("2027-06-16"),
            )
        val taken =
            row(
                "dose-1",
                "medication_id" to text("r-amox"),
                "scheduled_at" to text("2027-06-10T11:00:00Z"),
                "status" to text("taken"),
                "at" to text("2027-06-10T11:05:00Z"),
                "by_user_id" to text("u-bruno"),
            )
        val state = family.copy(medications = listOf(remedy), doses = listOf(taken))
        // 16:00 em São Paulo: a das 15:00 ficou para trás.
        val now = Instant.parse("2027-06-10T19:00:00Z")
        var open by mutableStateOf(false)
        show {
            val davi = state.people.single { it.id == "p-davi" }
            if (open) {
                MedicationPage(state, davi, remedy, HealthActions(), {}, now)
            } else {
                MedicationsPage(state, davi, HealthActions(), {}, now)
            }
        }
        compose.onNodeWithText("Amoxicilina 250 mg").assertIsDisplayed()
        png("saude-remedios.png")
        open = true
        compose.onNodeWithText("Dose das 15:00 esquecida").performScrollTo().assertIsDisplayed()
        png("saude-remedio-doses.png")
    }

    // --- A ficha sem login, na tela de PIN ---------------------------------------------------

    private val entry =
        EmergencyEntry(
            personId = "p-davi",
            name = "Davi Souza",
            birthDate = "2019-05-01",
            bloodType = "O+",
            allergies = "dipirona",
            insuranceName = "Plano Saúde Mais",
            insuranceNumber = "0099 8877",
            contacts = listOf(EmergencyContactLine("Bruno Souza", "(11) 98888-0000")),
        )

    @Test
    fun oAtalhoSoApareceComAlguemNaCopia() {
        val actions = EntryActions(unlock = {}, askBiometric = {}, leave = {}, reconnect = {})
        compose.setContent {
            LarTheme {
                LockedContent(
                    Screen.Locked(biometric = false),
                    false,
                    actions,
                    emergency = true,
                )
            }
        }
        compose.onNodeWithText("Ficha de emergência").assertIsDisplayed()
        png("entrar-pin-com-ficha.png")
    }

    @Test
    fun semNinguemNaCopiaNaoHaAtalho() {
        val actions = EntryActions(unlock = {}, askBiometric = {}, leave = {}, reconnect = {})
        compose.setContent { LarTheme { LockedContent(Screen.Locked(biometric = false), false, actions) } }
        compose.onNodeWithText("Ficha de emergência").assertDoesNotExistCompat()
    }

    @Test
    fun fichaSemPinMostraSoOsCamposDaFichaERegistraAAbertura() {
        val opened = mutableListOf<String>()
        compose.setContent {
            LarTheme { EmergencyLockedContent(listOf(entry), TODAY, { opened += it.personId }, {}) }
        }
        compose.onNodeWithText("Davi Souza").assertIsDisplayed()
        compose.onNodeWithText("8 anos").assertIsDisplayed()
        compose.onNodeWithText("dipirona").assertIsDisplayed()
        compose.onNodeWithText("Bruno Souza").assertIsDisplayed()
        // Nunca exames, consultas, documentos nem restrições.
        compose.onNodeWithText("Restrições alimentares").assertDoesNotExistCompat()
        compose.onNodeWithText("Consultas").assertDoesNotExistCompat()
        compose.runOnIdle { assertEquals(listOf("p-davi"), opened) }
        png("ficha-sem-login.png")
    }

    @Test
    fun comMaisDeUmaCriancaEscolheAntesERegistraACadaAbertura() {
        val opened = mutableListOf<String>()
        val clara = entry.copy(personId = "p-clara", name = "Clara Souza", birthDate = "2017-02-03")
        compose.setContent {
            LarTheme { EmergencyLockedContent(listOf(entry, clara), TODAY, { opened += it.personId }, {}) }
        }
        compose.onNodeWithText("Clara Souza").performClick()
        compose.runOnIdle { assertEquals(listOf("p-clara"), opened) }
        compose.onNodeWithText("Clara Souza").assertIsDisplayed()
    }
}

private fun androidx.compose.ui.test.SemanticsNodeInteraction.assertDoesNotExistCompat() = assertDoesNotExist()
