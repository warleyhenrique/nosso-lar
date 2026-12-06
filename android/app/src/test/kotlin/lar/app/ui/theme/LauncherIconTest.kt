package lar.app.ui.theme

import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** O ícone do app é a placa da casa: casa branca sobre `primary-container` (tokens.md, Marca). */
class LauncherIconTest {
    private val res = File("src/main/res")

    @Test
    fun `fundo e a cor da marca e ha versao monocromatica`() {
        val icon = File(res, "mipmap-anydpi-v26/ic_launcher.xml").readText()
        assertTrue("@color/lar_primary_container" in icon)
        assertTrue("<monochrome" in icon)
        assertTrue("<foreground" in icon)
        val colors = File(res, "values/colors.xml").readText()
        assertTrue(Regex("lar_primary_container\">#(FF)?845433<", RegexOption.IGNORE_CASE).containsMatchIn(colors))
        assertTrue(Regex("lar_background\">#(FF)?FBF8F3<", RegexOption.IGNORE_CASE).containsMatchIn(colors))
    }

    @Test
    fun `a casa e branca e cabe na zona segura de 66 dp`() {
        val foreground = File(res, "drawable/ic_launcher_foreground.xml").readText()
        assertTrue("#FFFFFF" in foreground.uppercase())
        assertEquals(108, Regex("viewportWidth=\"(\\d+)").find(foreground)!!.groupValues[1].toInt())
    }
}
