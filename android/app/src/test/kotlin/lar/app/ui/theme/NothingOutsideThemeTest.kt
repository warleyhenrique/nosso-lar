package lar.app.ui.theme

import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse

/** Nenhuma cor nem biblioteca de ícones ou de letras fora do sistema (ADR 0039). */
class NothingOutsideThemeTest {
    @Test
    fun `cor so existe dentro do tema`() {
        val offenders =
            File("src/main/kotlin")
                .walkTopDown()
                .filter { it.extension == "kt" && !it.invariantSeparatorsPath.contains("/ui/theme/") }
                .filter { Regex("Color\\(\\s*0x").containsMatchIn(it.readText()) }
                .map { it.name }
                .toList()
        assertEquals(emptyList(), offenders, "cor escrita fora de ui/theme")
    }

    @Test
    fun `sem google fonts nem icones estendidos`() {
        val gradle = File("build.gradle.kts").readText()
        assertFalse("material-icons-extended" in gradle)
        assertFalse("ui-text-google-fonts" in gradle)
    }
}
