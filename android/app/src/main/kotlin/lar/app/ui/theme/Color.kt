package lar.app.ui.theme

import androidx.compose.material3.ColorScheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Immutable
import androidx.compose.ui.graphics.Color

/** docs/design/tokens.md, coluna Claro. */
internal val lightScheme: ColorScheme =
    lightColorScheme(
        primary = Color(0xFF6B4226),
        onPrimary = Color(0xFFFFFDF9),
        primaryContainer = Color(0xFF845433),
        onPrimaryContainer = Color(0xFFFFFDF9),
        inversePrimary = Color(0xFFE6B89C),
        secondary = Color(0xFF8A5410),
        onSecondary = Color(0xFFFFFDF9),
        secondaryContainer = Color(0xFFFBEBCB),
        onSecondaryContainer = Color(0xFF5E3706),
        tertiary = Color(0xFF4E6A45),
        onTertiary = Color(0xFFFFFDF9),
        tertiaryContainer = Color(0xFFE2EDD6),
        onTertiaryContainer = Color(0xFF22381C),
        error = Color(0xFFB42318),
        onError = Color(0xFFFFFDF9),
        errorContainer = Color(0xFFFDE8E6),
        onErrorContainer = Color(0xFF7A160E),
        background = Color(0xFFFBF8F3),
        onBackground = Color(0xFF2A241D),
        surface = Color(0xFFFBF8F3),
        onSurface = Color(0xFF2A241D),
        surfaceVariant = Color(0xFFEFE8DC),
        onSurfaceVariant = Color(0xFF6A5F52),
        surfaceTint = Color(0xFFFBF8F3),
        inverseSurface = Color(0xFF2A241D),
        inverseOnSurface = Color(0xFFFBF8F3),
        outline = Color(0xFF8C7F70),
        outlineVariant = Color(0xFFE2D8C8),
        scrim = Color(0xFF000000),
        surfaceBright = Color(0xFFFFFDF9),
        surfaceDim = Color(0xFFEDE5D8),
        surfaceContainerLowest = Color(0xFFFFFDF9),
        surfaceContainerLow = Color(0xFFF5F0E6),
        surfaceContainer = Color(0xFFEFE8DC),
        surfaceContainerHigh = Color(0xFFE8DFD1),
        surfaceContainerHighest = Color(0xFFE2D8C8),
    )

/** docs/design/tokens.md, coluna Escuro. */
internal val darkScheme: ColorScheme =
    darkColorScheme(
        primary = Color(0xFFE6B89C),
        onPrimary = Color(0xFF3D210E),
        primaryContainer = Color(0xFF54331C),
        onPrimaryContainer = Color(0xFFFBE8DA),
        inversePrimary = Color(0xFF6B4226),
        secondary = Color(0xFFF2C57C),
        onSecondary = Color(0xFF422700),
        secondaryContainer = Color(0xFF5E3905),
        onSecondaryContainer = Color(0xFFFBEBCB),
        tertiary = Color(0xFFB4CFA9),
        onTertiary = Color(0xFF1E3317),
        tertiaryContainer = Color(0xFF324B29),
        onTertiaryContainer = Color(0xFFE2EDD6),
        error = Color(0xFFFFB4AB),
        onError = Color(0xFF690005),
        errorContainer = Color(0xFF93000A),
        onErrorContainer = Color(0xFFFFDAD6),
        background = Color(0xFF181411),
        onBackground = Color(0xFFEFE8DC),
        surface = Color(0xFF181411),
        onSurface = Color(0xFFEFE8DC),
        surfaceVariant = Color(0xFF473D35),
        onSurfaceVariant = Color(0xFFC9BEB0),
        surfaceTint = Color(0xFF181411),
        inverseSurface = Color(0xFFEFE8DC),
        inverseOnSurface = Color(0xFF2A241D),
        outline = Color(0xFF968A7C),
        outlineVariant = Color(0xFF473D35),
        scrim = Color(0xFF000000),
        surfaceBright = Color(0xFF38302A),
        surfaceDim = Color(0xFF14100E),
        surfaceContainerLowest = Color(0xFF120F0C),
        surfaceContainerLow = Color(0xFF1F1A16),
        surfaceContainer = Color(0xFF26201B),
        surfaceContainerHigh = Color(0xFF302923),
        surfaceContainerHighest = Color(0xFF3B332C),
    )

/** Fundo pastel, inicial escura e anel de uma pessoa (`person.1` a `person.5`). */
@Immutable
class PersonColors(
    val background: Color,
    val initial: Color,
    val ring: Color,
)

/** Os módulos que têm cor fixa (ADR 0045, docs/design/tokens.md). */
enum class LarModule { Shopping, Agenda, Tasks, Documents, Health, Reminders }

/** O que o Material 3 não conhece: estados, pastéis, a luz âmbar e as cores das pessoas. */
@Immutable
class LarColors(
    val accent: Color,
    val success: Color,
    val onSuccess: Color,
    val successContainer: Color,
    val onSuccessContainer: Color,
    val warning: Color,
    val onWarning: Color,
    val warningContainer: Color,
    val onWarningContainer: Color,
    val pastelButter: Color,
    val onPastelButter: Color,
    val pastelSky: Color,
    val onPastelSky: Color,
    val pastelSage: Color,
    val onPastelSage: Color,
    val pastelPeach: Color,
    val onPastelPeach: Color,
    val pastelLavender: Color,
    val onPastelLavender: Color,
    val memberOchre: Color,
    val memberRiver: Color,
    val memberSage: Color,
    val memberPlum: Color,
    val memberApricot: Color,
) {
    /** Fundo e texto de uma etiqueta; o que não for conhecido cai no `pastel-butter`. */
    fun pastel(token: String?): Pair<Color, Color> =
        when (token) {
            "pastel-sky" -> pastelSky to onPastelSky
            "pastel-sage" -> pastelSage to onPastelSage
            "pastel-peach" -> pastelPeach to onPastelPeach
            "pastel-lavender" -> pastelLavender to onPastelLavender
            else -> pastelButter to onPastelButter
        }

    /** Fundo e ícone do quadradinho de um módulo: a cor pastel fixa dele (ADR 0045). */
    fun module(module: LarModule): Pair<Color, Color> =
        when (module) {
            LarModule.Shopping -> pastelButter to onPastelButter
            LarModule.Agenda -> pastelSky to onPastelSky
            LarModule.Tasks -> pastelSage to onPastelSage
            LarModule.Documents -> pastelPeach to onPastelPeach
            LarModule.Health, LarModule.Reminders -> pastelLavender to onPastelLavender
        }

    /** Token de `person.color`; o que não for conhecido cai em `person.1`. */
    fun person(token: String?): PersonColors =
        when (token) {
            "person.2" -> PersonColors(pastelSky, onPastelSky, memberRiver)
            "person.3" -> PersonColors(pastelSage, onPastelSage, memberSage)
            "person.4" -> PersonColors(pastelLavender, onPastelLavender, memberPlum)
            "person.5" -> PersonColors(pastelPeach, onPastelPeach, memberApricot)
            else -> PersonColors(pastelButter, onPastelButter, memberOchre)
        }
}

internal val larColors =
    LarColors(
        accent = Color(0xFFE9A23B),
        success = Color(0xFF2E6F4E),
        onSuccess = Color(0xFFFFFDF9),
        successContainer = Color(0xFFE2EDD6),
        onSuccessContainer = Color(0xFF22381C),
        warning = Color(0xFF8A5410),
        onWarning = Color(0xFFFFFDF9),
        warningContainer = Color(0xFFFBEBCB),
        onWarningContainer = Color(0xFF5E3706),
        pastelButter = Color(0xFFFBEBCB),
        onPastelButter = Color(0xFF5E3706),
        pastelSky = Color(0xFFDCE8F2),
        onPastelSky = Color(0xFF183B56),
        pastelSage = Color(0xFFE2EDD6),
        onPastelSage = Color(0xFF22381C),
        pastelPeach = Color(0xFFF6DFD6),
        onPastelPeach = Color(0xFF5C2212),
        pastelLavender = Color(0xFFF6DDE6),
        onPastelLavender = Color(0xFF5A2036),
        memberOchre = Color(0xFFB38036),
        memberRiver = Color(0xFF4E7491),
        memberSage = Color(0xFF4B6D43),
        memberPlum = Color(0xFF9B5B72),
        memberApricot = Color(0xFFD98A4E),
    )

/** Pastéis, pessoas e a luz âmbar são iguais nos dois modos; só os estados mudam. */
internal val larDarkColors =
    LarColors(
        accent = Color(0xFFE9A23B),
        success = Color(0xFFB4CFA9),
        onSuccess = Color(0xFF1E3317),
        successContainer = Color(0xFF324B29),
        onSuccessContainer = Color(0xFFE2EDD6),
        warning = Color(0xFFF2C57C),
        onWarning = Color(0xFF422700),
        warningContainer = Color(0xFF5E3905),
        onWarningContainer = Color(0xFFFBEBCB),
        pastelButter = Color(0xFFFBEBCB),
        onPastelButter = Color(0xFF5E3706),
        pastelSky = Color(0xFFDCE8F2),
        onPastelSky = Color(0xFF183B56),
        pastelSage = Color(0xFFE2EDD6),
        onPastelSage = Color(0xFF22381C),
        pastelPeach = Color(0xFFF6DFD6),
        onPastelPeach = Color(0xFF5C2212),
        pastelLavender = Color(0xFFF6DDE6),
        onPastelLavender = Color(0xFF5A2036),
        memberOchre = Color(0xFFB38036),
        memberRiver = Color(0xFF4E7491),
        memberSage = Color(0xFF4B6D43),
        memberPlum = Color(0xFF9B5B72),
        memberApricot = Color(0xFFD98A4E),
    )
