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
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import lar.api.model.Device
import lar.app.people.idList
import lar.app.sync.LocalRow
import lar.app.ui.AccessApi
import lar.app.ui.AppBottomBar
import lar.app.ui.FamilyActions
import lar.app.ui.FamilyContent
import lar.app.ui.theme.LarTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.util.UUID
import kotlin.test.assertTrue

private fun row(
    id: String,
    vararg values: Pair<String, Any>,
) = LocalRow(
    id,
    values.associate { (field, value) ->
        val json: JsonElement =
            when (value) {
                is Boolean -> JsonPrimitive(value)
                is List<*> -> idList(value.map { it.toString() })
                else -> JsonPrimitive(value.toString())
            }
        field to json
    },
)

private fun person(
    id: String,
    name: String,
    nickname: String,
    birth: String,
    kinship: String,
    color: String,
    vararg more: Pair<String, Any>,
) = row(
    id,
    "name" to name,
    "nickname" to nickname,
    "birth_date" to birth,
    "kinship" to kinship,
    "color" to color,
    *more,
)

private val parents = "guardian_user_ids" to listOf("u-ana", "u-bruno")

/** A família de exemplo (docs/familia-de-exemplo.md), vista pelo celular da Ana. */
private val family =
    HomeState(
        people =
            listOf(
                person("p-ana", "Ana Souza", "Ana", "1989-03-14", "mãe", "person.5"),
                person("p-bruno", "Bruno Souza", "Bruno", "1987-09-02", "pai", "person.2"),
                person("p-clara", "Clara Souza", "Clara", "2017-07-21", "filha", "person.4", parents),
                person("p-davi", "Davi Souza", "Davi", "2022-11-05", "filho", "person.3", parents),
                person(
                    "p-helena",
                    "Helena Prado",
                    "Vó Helena",
                    "1959-01-30",
                    "avó materna",
                    "person.1",
                    "lives_here" to false,
                    "guardian_user_ids" to listOf("u-ana"),
                ),
            ),
        groups =
            listOf(
                row("g-pais", "name" to "pais", "member_person_ids" to listOf("p-ana", "p-bruno")),
                row("g-filhos", "name" to "filhos", "member_person_ids" to listOf("p-clara", "p-davi")),
                row("g-avos", "name" to "avós", "member_person_ids" to listOf("p-helena")),
            ),
        users =
            listOf(
                row("u-ana", "person_id" to "p-ana", "login" to "ana", "role" to "admin", "active" to true),
                row("u-bruno", "person_id" to "p-bruno", "login" to "bruno", "role" to "member", "active" to true),
            ),
        role = "admin",
        userId = "u-ana",
        pending = 0,
        lastOk = null,
        failed = false,
        notice = null,
        firstSync = false,
        pushHint = null,
    )

private fun phone(
    name: String,
    current: Boolean,
): Device {
    val at = OffsetDateTime.of(2027, 6, 10, 12, 0, 0, 0, ZoneOffset.UTC)
    return Device(
        id = UUID.randomUUID(),
        name = name,
        userId = UUID.randomUUID(),
        personName = "Ana",
        initial = "A",
        color = "person.5",
        pairedAt = at,
        lastSeenAt = at,
        current = current,
        push = true,
        appVersion = "0.9.0",
    )
}

private val house =
    object : AccessApi {
        override suspend fun create(
            personId: String,
            login: String,
            role: String,
        ): String = ""

        override suspend fun update(
            userId: String,
            role: String?,
            active: Boolean?,
        ) = Unit

        override suspend fun resetPassword(userId: String): String = ""

        override suspend fun devices(userId: String): List<Device> = listOf(phone("Celular da Ana", true))

        override suspend fun disconnect(device: Device) = Unit
    }

private val nothing =
    FamilyActions(
        refresh = {},
        dismissNotice = {},
        save = { _, _, _ -> },
        delete = { _, _ -> },
        setPhoto = { _, _ -> },
        access = house,
    )

/** Desenha a Família num Android de verdade e guarda os PNGs para o Warley conferir. */
@RunWith(AndroidJUnit4::class)
class FamilyScreenSampleTest {
    @get:Rule
    val compose = createComposeRule()

    private var dark = false

    private fun show(state: HomeState) {
        compose.setContent {
            LarTheme(dark) {
                Surface(Modifier.fillMaxSize()) {
                    Column {
                        Box(Modifier.weight(1f)) {
                            FamilyContent(
                                state,
                                false,
                                LocalDate.of(2027, 6, 10),
                                nothing,
                                // Quinta, 12:00 na casa.
                                now = Instant.parse("2027-06-10T15:00:00Z"),
                                zone = ZoneId.of("America/Sao_Paulo"),
                            ) {}
                        }
                        AppBottomBar("more") {}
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
    fun listaDaFamilia() {
        show(family)
        compose.onNodeWithText("Moram aqui").assertIsDisplayed()
        compose.onNodeWithText("filha · 9 anos").assertExists()
        compose.onNodeWithText("Admin").assertExists()
        compose.onNodeWithText("Vó Helena").assertExists()
        png("familia.png")
    }

    @Test
    fun filtroPorGrupo() {
        show(family)
        compose.onNodeWithText("filhos").performClick()
        compose.onNodeWithText("filha · 9 anos").assertExists()
        compose.onNodeWithText("Vó Helena").assertDoesNotExist()
        png("familia-grupo.png")
    }

    @Test
    fun adminVeAcessoECelulares() {
        show(family)
        compose.onNodeWithText("mãe · 38 anos").performClick()
        compose.onNodeWithText("Acesso").assertExists()
        // A própria senha não se redefine por aqui.
        compose.onNodeWithText("Redefinir senha").assertDoesNotExist()
        png("pessoa-ana.png")
        compose.onNodeWithText("Celular da Ana (este)").performScrollTo().assertIsDisplayed()
        png("pessoa-celulares.png")
    }

    @Test
    fun membroNaoVeAcessoNemCelulares() {
        val users =
            listOf(
                row("u-ana", "person_id" to "p-ana", "active" to true),
                row("u-bruno", "person_id" to "p-bruno", "active" to true),
            )
        show(family.copy(role = "member", userId = "u-bruno", users = users))
        compose.onNodeWithText("mãe · 38 anos").performClick()
        compose.onNodeWithText("Editar pessoa").assertExists()
        compose.onNodeWithText("Acesso").assertDoesNotExist()
        compose.onNodeWithText("Celulares").assertDoesNotExist()
        compose.onNodeWithText("Apagar").assertDoesNotExist()
        png("pessoa-membro.png")
    }

    @Test
    fun menorSemResponsavel() {
        val alone = person("p-clara", "Clara Souza", "Clara", "2017-07-21", "filha", "person.4")
        show(family.copy(people = family.people.map { if (it.id == "p-clara") alone else it }))
        compose.onNodeWithText("filha · 9 anos").performClick()
        compose
            .onNodeWithText("Clara ainda não tem responsável. Os avisos dela não chegam a ninguém.")
            .assertExists()
        compose.onNodeWithText("Escolher").assertExists()
        png("pessoa-sem-responsavel.png")
    }

    @Test
    fun proximosEventosDaClara() {
        val test =
            row(
                "ev-prova",
                "title" to "Prova de matemática",
                "all_day" to true,
                "start_date" to "2027-06-17",
                "end_date" to "2027-06-17",
                "participant_ids" to listOf("p-clara"),
            )
        show(family.copy(events = listOf(test)))
        compose.onNodeWithText("filha · 9 anos").performClick()
        compose.onNodeWithText("Aniversário de Clara · 10 anos").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Prova de matemática").assertExists()
        compose.onNodeWithText("qui, 17/06 · Dia todo").assertExists()
        png("pessoa-proximos-eventos.png")
    }

    @Test
    fun novaPessoa() {
        show(family)
        compose.onNodeWithContentDescription("Nova pessoa").performClick()
        compose.onNodeWithText("Nome").assertExists()
        compose.onNodeWithContentDescription("Âmbar").assertExists()
        png("nova-pessoa.png")
    }

    @Test
    fun semConexao() {
        show(family.copy(failed = true, pending = 2))
        compose.onNodeWithText("Sem conexão com a casa. 2 mudanças esperando a VPN.").assertIsDisplayed()
        png("familia-sem-conexao.png")
    }

    @Test
    fun familiaNoEscuro() {
        dark = true
        show(family)
        png("familia-escuro.png")
        compose.onNodeWithText("mãe · 38 anos").performClick()
        png("pessoa-ana-escuro.png")
    }
}
