// As versões ficam aqui, para o build todo usar um plugin Kotlin só.
plugins {
    id("com.android.application") version "9.5.3" apply false
    kotlin("jvm") version "2.5.0" apply false
    kotlin("plugin.serialization") version "2.5.0" apply false
    id("org.jetbrains.kotlin.plugin.compose") version "2.5.0" apply false
    id("com.google.devtools.ksp") version "2.3.15" apply false
    id("org.openapi.generator") version "7.28.0" apply false
    id("org.jlleitschuh.gradle.ktlint") version "14.2.0" apply false
}
