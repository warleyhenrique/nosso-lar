package lar.app.ui.theme

import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** As letras e os ícones estão no app, nos formatos que o Android lê. */
class FontFilesTest {
    private val res = File("src/main/res")

    @Test
    fun `cada letra e um ttf de verdade`() {
        val names =
            listOf("nunito_700", "nunito_800", "figtree_400", "figtree_600", "figtree_700", "source_code_pro_400")
        for (name in names) {
            val file = File(res, "font/$name.ttf")
            assertTrue(file.isFile, "falta $file")
            val head = file.inputStream().use { it.readNBytes(4) }
            assertTrue(
                head.contentEquals(byteArrayOf(0, 1, 0, 0)) || String(head) == "true" || String(head) == "OTTO",
                "$name não é TrueType/OpenType",
            )
            assertTrue(file.length() > 10_000, "$name pequeno demais")
        }
        assertEquals(names.size, File(res, "font").listFiles()!!.count { it.extension == "ttf" })
    }

    @Test
    fun `todo simbolo da tabela de icones tem seu vetor`() {
        val symbols =
            TokensFile
                .rows("Ícones")
                .drop(1)
                .flatMap { Regex("`([a-z_]+)`").findAll(it[1]).map { match -> match.groupValues[1] }.toList() }
                .toSet()
        assertTrue(symbols.size > 25, "a tabela de ícones mudou de forma")
        for (symbol in symbols) {
            assertTrue(File(res, "drawable/ms_$symbol.xml").isFile, "falta o vetor de $symbol")
        }
        assertTrue(File(res, "drawable/ms_star_fill.xml").isFile, "falta a estrela cheia")
    }

    @Test
    fun `os vetores sao validos e de 24 dp`() {
        val files = File(res, "drawable").listFiles { f -> f.name.startsWith("ms_") }!!
        assertTrue(files.size > 30)
        for (file in files) {
            val doc =
                DocumentBuilderFactory.newInstance().apply { isNamespaceAware = true }.newDocumentBuilder().parse(
                    file,
                )
            val root = doc.documentElement
            assertEquals("vector", root.tagName, file.name)
            val ns = "http://schemas.android.com/apk/res/android"
            assertEquals("24dp", root.getAttributeNS(ns, "width"), file.name)
            assertEquals("960", root.getAttributeNS(ns, "viewportWidth"), file.name)
            val path = doc.getElementsByTagName("path").item(0) as org.w3c.dom.Element
            assertTrue(path.getAttributeNS(ns, "pathData").length > 20, "${file.name} sem desenho")
        }
    }

    @Test
    fun `licencas das fontes acompanham o app`() {
        for (name in listOf("nunito", "figtree", "source-code-pro", "material-symbols-outlined")) {
            val file = File("src/main/assets/licenses/$name-OFL.txt")
            assertTrue(file.isFile && file.readText().contains("SIL Open Font License"), "falta a licença de $name")
        }
    }
}
