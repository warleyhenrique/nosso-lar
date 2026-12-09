package lar.app

import android.content.Context
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import lar.app.settings.Appearance
import lar.app.settings.AppearanceStore
import org.junit.Test
import org.junit.runner.RunWith
import kotlin.test.assertEquals

/** Critério 10 de docs/modulos/ajustes.md: a escolha guardada vale na próxima abertura. */
@RunWith(AndroidJUnit4::class)
class AppearanceStoreTest {
    @Test
    fun aPrimeiraVezEIgualAoCelularEAEscolhaGuardadaVolta() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        // Escreve direto nas preferências: `choose` mudaria o modo do app no meio dos outros testes.
        val preferences = context.getSharedPreferences("lar.appearance", Context.MODE_PRIVATE)
        preferences.edit().clear().commit()
        assertEquals(Appearance.System, AppearanceStore(context).read())
        preferences.edit().putString("choice", "Dark").commit()
        assertEquals(Appearance.Dark, AppearanceStore(context).read())
        preferences.edit().clear().commit()
    }
}
