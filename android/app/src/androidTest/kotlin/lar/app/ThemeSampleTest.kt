package lar.app

import android.graphics.Bitmap
import android.graphics.Paint
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.platform.io.PlatformTestStorageRegistry
import lar.app.ui.Avatar
import lar.app.ui.theme.LarIcon
import lar.app.ui.theme.LarTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * Desenha o tema num Android de verdade e guarda o PNG para o Warley conferir:
 * as letras empacotadas carregam e os vetores dos ícones aparecem.
 */
@RunWith(AndroidJUnit4::class)
class ThemeSampleTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun letrasEmpacotadasTemOsAcentosDoPortugues() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        for (font in listOf(
            R.font.nunito_700,
            R.font.nunito_800,
            R.font.figtree_400,
            R.font.figtree_600,
            R.font.figtree_700,
        )) {
            val typeface = assertNotNull(context.resources.getFont(font))
            val paint = Paint().apply { this.typeface = typeface }
            "ãçéÂ".forEach { assertTrue(paint.hasGlyph(it.toString()), "a letra não tem o $it") }
        }
        assertTrue(Paint().apply { typeface = context.resources.getFont(R.font.source_code_pro_400) }.hasGlyph("0"))
    }

    @Test
    fun amostraDoTemaSaiEmPng() = sample(dark = false, file = "tema.png")

    @Test
    fun amostraDoTemaEscuroSaiEmPng() = sample(dark = true, file = "tema-escuro.png")

    private fun sample(
        dark: Boolean,
        file: String,
    ) {
        compose.setContent {
            LarTheme(dark) {
                Column(
                    Modifier.background(MaterialTheme.colorScheme.background).padding(24.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Text("Nosso Lar", style = MaterialTheme.typography.displayLarge)
                    Text("Listas da casa", style = MaterialTheme.typography.headlineMedium)
                    Text("Compras do mês, à vista: ação e coração", style = MaterialTheme.typography.bodyLarge)
                    Text("192.168.0.10:8443", style = LarTheme.mono)
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        listOf("person.1", "person.2", "person.3", "person.4", "person.5").forEachIndexed {
                            index,
                            token,
                            ->
                            Avatar(token, "ABCDE"[index].toString(), size = 48.dp)
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        LarIcon(R.drawable.ms_shopping_cart, null)
                        LarIcon(R.drawable.ms_checklist, null)
                        LarIcon(R.drawable.ms_group, null)
                        LarIcon(R.drawable.ms_star, null)
                        LarIcon(R.drawable.ms_star_fill, null)
                        LarIcon(R.drawable.ms_cottage, null)
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        val c = LarTheme.colors
                        listOf(
                            c.pastelButter,
                            c.pastelSky,
                            c.pastelSage,
                            c.pastelPeach,
                            c.pastelLavender,
                            c.accent,
                        ).forEach {
                            Box(Modifier.size(40.dp).background(it, RoundedCornerShape(12.dp)))
                        }
                    }
                }
            }
        }
        val bitmap = compose.onRoot().captureToImage().asAndroidBitmap()
        // O AGP recolhe os arquivos de saída dos testes e o CI publica o PNG.
        val storage = PlatformTestStorageRegistry.getInstance()
        val size = storage.openOutputFile(file).use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        assertTrue(size)
    }
}
