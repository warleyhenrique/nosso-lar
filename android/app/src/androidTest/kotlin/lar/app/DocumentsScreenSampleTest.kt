package lar.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.test.assertIsDisplayed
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
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import lar.app.data.LocalFile
import lar.app.people.idList
import lar.app.sync.LocalRow
import lar.app.ui.AppBottomBar
import lar.app.ui.DocumentActions
import lar.app.ui.DocumentsContent
import lar.app.ui.theme.LarTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.time.LocalDate
import kotlin.test.assertTrue

private val TODAY = LocalDate.parse("2027-06-10")

private fun row(
    id: String,
    vararg values: Pair<String, Any>,
) = LocalRow(
    id,
    values.associate { (field, value) ->
        val json: JsonElement =
            if (value is List<*>) {
                idList(
                    value.map { it.toString() },
                )
            } else {
                JsonPrimitive(value.toString())
            }
        field to json
    },
)

private fun type(
    id: String,
    name: String,
    days: Int,
) = LocalRow(
    id,
    mapOf("name" to JsonPrimitive(name), "notice_days" to JsonPrimitive(days), "builtin" to JsonPrimitive(true)),
)

private val family =
    HomeState(
        people =
            listOf(
                row("p-ana", "name" to "Ana Souza", "color" to "person-coral"),
                row("p-davi", "name" to "Davi Souza", "color" to "person-sky"),
                row("p-bruno", "name" to "Bruno Souza", "color" to "person-green"),
            ),
        groups = emptyList(),
        users = emptyList(),
        role = "admin",
        userId = "u-ana",
        pending = 0,
        lastOk = 0,
        failed = false,
        notice = null,
        firstSync = false,
        pushHint = null,
        documentTypes = listOf(type("rg", "RG", 30), type("cnh", "CNH", 60), type("plan", "Carteirinha", 30)),
        documents =
            listOf(
                row(
                    "d-cnh",
                    "person_ids" to listOf("p-ana"),
                    "type_id" to "cnh",
                    "number" to "00123456789",
                    "expires_on" to "2027-07-20",
                ),
                row("d-rg", "person_ids" to listOf("p-davi"), "type_id" to "rg", "number" to "12.345.678-9"),
                row(
                    "d-plan",
                    "person_ids" to listOf("p-davi"),
                    "type_id" to "plan",
                    "title" to "Plano de saúde",
                    "expires_on" to "2028-01-31",
                ),
            ),
    )

/** Uma "folha" desenhada, no lugar da miniatura de um arquivo. */
private fun sheet() =
    Bitmap
        .createBitmap(200, 200, Bitmap.Config.ARGB_8888)
        .also { bitmap ->
            val canvas = Canvas(bitmap)
            canvas.drawColor(android.graphics.Color.LTGRAY)
            val line = Paint().apply { color = android.graphics.Color.DKGRAY }
            (1..5).forEach { canvas.drawRect(30f, it * 30f, 170f, it * 30f + 8f, line) }
        }.asImageBitmap()

private val withFile =
    family.copy(
        attachments =
            listOf(
                row(
                    "a-plan",
                    "owner_id" to "d-plan",
                    "blob_id" to "abc",
                    "name" to "Carteirinha, frente",
                    "mime" to "application/pdf",
                    "size" to "1258291",
                    "previous_blob_id" to "def",
                    "replaced_at" to "2027-06-01T12:00:00Z",
                ),
            ),
        keepOffline = listOf(row("m-plan", "attachment_id" to "a-plan")),
        localFiles = mapOf("abc" to LocalFile("abc", "application/pdf", 1_258_291, 0, 0)),
    )

/** Desenha as telas de Documentos num Android de verdade e guarda os PNGs para o Warley conferir. */
@RunWith(AndroidJUnit4::class)
class DocumentsScreenSampleTest {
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

    private fun documents(state: HomeState) = show { DocumentsContent(state, false, TODAY, DocumentActions()) }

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
    fun listaEDocumento() {
        documents(family)
        compose.onNodeWithText("Vencendo").assertIsDisplayed()
        // No "Vencendo" e de novo embaixo da dona.
        compose.onAllNodesWithText("vence em 40 dias").onFirst().assertIsDisplayed()
        png("documentos.png")
        compose.onAllNodesWithText("CNH").onFirst().assertExists()
        compose.onNodeWithText("RG").performScrollTo().performClick()
        compose.onNodeWithText("Copiar").assertIsDisplayed()
        png("documento.png")
        compose.onNodeWithText("Apagar documento").performScrollTo().performClick()
        compose.onNodeWithText("Some do servidor e dos celulares. Não dá para desfazer.").assertIsDisplayed()
        png("documento-apagar.png", dialog = true)
    }

    @Test
    fun novoDocumento() {
        documents(family)
        compose.onNodeWithText("Novo documento").performClick()
        compose.onNodeWithText("De quem").assertIsDisplayed()
        png("documento-novo.png")
        compose.onNodeWithText("Criar ou mudar").performScrollTo().performClick()
        compose.onNodeWithText("Tipos de documento").assertIsDisplayed()
        png("documento-tipos.png", dialog = true)
    }

    @Test
    fun documentoComArquivo() {
        show { DocumentsContent(withFile, false, TODAY, DocumentActions(thumb = { _, _ -> sheet() })) }
        compose.onNodeWithText("Plano de saúde").performScrollTo().performClick()
        compose.onNodeWithText("Carteirinha, frente").assertIsDisplayed()
        compose.onNodeWithText("PDF · 1,2 MB").assertIsDisplayed()
        compose.onNodeWithText("Manter offline").assertIsDisplayed()
        compose.onNodeWithText("Versão anterior").performScrollTo().assertIsDisplayed()
        png("documento-arquivo.png")
        // Sem a casa e sem o arquivo: o aviso, não um erro.
        compose.onNodeWithText("Carteirinha, frente").performClick()
        compose.onNodeWithText("Esse arquivo não está neste celular.", substring = true).assertIsDisplayed()
        png("documento-arquivo-sem-rede.png")
    }

    @Test
    fun vazio() {
        documents(family.copy(documents = emptyList()))
        compose.onNodeWithText("Nenhum documento ainda.").assertIsDisplayed()
        png("documentos-vazio.png")
    }

    @Test
    fun aCriancaNaoVe() {
        documents(family.copy(role = "child"))
        compose.onNodeWithText("Documentos são só dos adultos.").assertIsDisplayed()
        compose.onNodeWithText("12.345.678-9").assertDoesNotExist()
    }

    @Test
    fun documentoNoEscuro() {
        dark = true
        documents(family)
        png("documentos-escuro.png")
        compose.onNodeWithText("RG").performScrollTo().performClick()
        png("documento-escuro.png")
    }
}
