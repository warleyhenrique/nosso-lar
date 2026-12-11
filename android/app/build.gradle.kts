plugins {
    // O AGP 9 já traz o Kotlin: o plugin org.jetbrains.kotlin.android não entra.
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
    kotlin("plugin.serialization")
    id("com.google.devtools.ksp")
    id("org.jlleitschuh.gradle.ktlint")
}

val build = System.getenv("GITHUB_RUN_NUMBER")?.toInt() ?: 1
val commit = System.getenv("LAR_COMMIT")?.take(7) ?: "local"

android {
    namespace = "lar.app"
    compileSdk {
        version =
            release(37) {
                minorApiLevel = 1
            }
    }

    defaultConfig {
        applicationId = "br.app.quintaldigital.nossolar"
        minSdk = 34
        targetSdk = 37
        // O Android só instala por cima com um número maior e a mesma assinatura (ADR 0035).
        versionCode = build
        versionName = "0.14.0-$commit"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    buildTypes {
        release {
            // Sem R8 por enquanto: as pilhas de erro ficam legíveis no logcat.
            // A assinatura é feita no CI, fora do Gradle (ADR 0035).
            isMinifyEnabled = false
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }
}

kotlin {
    jvmToolchain(21)
}

ksp {
    arg("room.schemaLocation", "$projectDir/schemas")
}

// As duas variantes gravam o mesmo esquema. Em paralelo, num esquema novo, uma o lê pela metade.
tasks.matching { it.name == "kspReleaseKotlin" }.configureEach {
    mustRunAfter("kspDebugKotlin")
}

ktlint {
    filter {
        exclude { it.file.path.contains("generated") }
    }
}

// Os testes do tema leem as tabelas de docs/design/tokens.md e conferem os recursos.
tasks.withType<Test>().configureEach {
    val tokens = rootProject.projectDir.resolve("../docs/design/tokens.md")
    systemProperty("lar.tokens", tokens.path)
    inputs.file(tokens)
    // Os casos de repetição são os mesmos da web.
    val recurrence = rootProject.projectDir.resolve("../contract/fixtures/recurrence.json")
    systemProperty("lar.recurrence", recurrence.path)
    inputs.file(recurrence)
    val reminders = rootProject.projectDir.resolve("../contract/fixtures/reminders.json")
    systemProperty("lar.reminders", reminders.path)
    inputs.file(reminders)
    val vaccines = rootProject.projectDir.resolve("../contract/fixtures/vaccines.json")
    systemProperty("lar.vaccines", vaccines.path)
    inputs.file(vaccines)
    val todayHealth = rootProject.projectDir.resolve("../contract/fixtures/today-health.json")
    systemProperty("lar.todayHealth", todayHealth.path)
    inputs.file(todayHealth)
    inputs.dir("src/main/res")
    inputs.dir("src/main/assets")
}

dependencies {
    implementation(project(":api-client"))
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")

    implementation(platform("androidx.compose:compose-bom:2026.12.00"))
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.activity:activity-compose:1.13.0")
    implementation("androidx.fragment:fragment-ktx:1.9.1")
    implementation("androidx.core:core-ktx:1.19.1")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")
    implementation("androidx.lifecycle:lifecycle-process:2.11.1")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.11.1")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.11.1")
    implementation("androidx.biometric:biometric:1.4.0")

    implementation("androidx.room:room-runtime:2.8.5")
    ksp("androidx.room:room-compiler:2.8.5")
    implementation("net.zetetic:sqlcipher-android:4.21.0")
    implementation("androidx.work:work-runtime-ktx:2.12.0")
    // Só o conector: o distribuidor é o app ntfy. O de FCM nunca entra.
    implementation("org.unifiedpush.android:connector:3.3.6")

    testImplementation(kotlin("test-junit"))
    testImplementation("junit:junit:4.13.2")
    testImplementation("com.squareup.okhttp3:mockwebserver:5.5.1")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.11.0")

    androidTestImplementation(kotlin("test"))
    androidTestImplementation("androidx.test:runner:1.7.0")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
    // Desenhar o tema num aparelho de verdade e guardar o PNG (mesmo grupo e BOM do Compose).
    androidTestImplementation(platform("androidx.compose:compose-bom:2026.12.00"))
    androidTestImplementation("androidx.compose.ui:ui-test-junit4")
    debugImplementation("androidx.compose.ui:ui-test-manifest")
}
