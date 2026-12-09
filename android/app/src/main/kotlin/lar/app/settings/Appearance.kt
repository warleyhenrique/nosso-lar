package lar.app.settings

import android.app.UiModeManager
import android.content.Context

/** A Aparência deste celular (docs/modulos/ajustes.md). Não sincroniza. */
enum class Appearance(
    val label: String,
) {
    Light("Claro"),
    Dark("Escuro"),
    System("Igual ao celular"),
}

/** O modo que o Android entende; `AUTO` num app é seguir o celular. */
fun nightModeOf(appearance: Appearance): Int =
    when (appearance) {
        Appearance.Light -> UiModeManager.MODE_NIGHT_NO
        Appearance.Dark -> UiModeManager.MODE_NIGHT_YES
        Appearance.System -> UiModeManager.MODE_NIGHT_AUTO
    }

/**
 * Fica fora do cofre: vale antes do PIN e não é dado da família, então desconectar não apaga.
 * O Android guarda o modo do app e já abre a tela de abertura nele; a cópia daqui é para a tela mostrar a escolha.
 */
class AppearanceStore(
    private val context: Context,
) {
    private val preferences = context.getSharedPreferences("lar.appearance", Context.MODE_PRIVATE)

    fun read(): Appearance =
        Appearance.entries.firstOrNull { it.name == preferences.getString(KEY, null) } ?: Appearance.System

    fun choose(appearance: Appearance) {
        preferences.edit().putString(KEY, appearance.name).apply()
        context.getSystemService(UiModeManager::class.java).setApplicationNightMode(nightModeOf(appearance))
    }

    private companion object {
        const val KEY = "choice"
    }
}
