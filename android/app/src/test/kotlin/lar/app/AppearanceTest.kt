package lar.app

import android.app.UiModeManager
import lar.app.settings.Appearance
import lar.app.settings.nightModeOf
import kotlin.test.Test
import kotlin.test.assertEquals

class AppearanceTest {
    @Test
    fun `cada escolha vira o modo do Android, e a primeira do menu e Claro`() {
        assertEquals(UiModeManager.MODE_NIGHT_NO, nightModeOf(Appearance.Light))
        assertEquals(UiModeManager.MODE_NIGHT_YES, nightModeOf(Appearance.Dark))
        assertEquals(UiModeManager.MODE_NIGHT_AUTO, nightModeOf(Appearance.System))
        assertEquals(listOf("Claro", "Escuro", "Igual ao celular"), Appearance.entries.map { it.label })
    }
}
