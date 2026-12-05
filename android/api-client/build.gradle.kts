plugins {
    kotlin("jvm")
    kotlin("plugin.serialization")
    id("org.openapi.generator")
    id("org.jlleitschuh.gradle.ktlint")
}

kotlin {
    jvmToolchain(21)
}

openApiGenerate {
    generatorName.set("kotlin")
    library.set("jvm-okhttp4")
    inputSpec.set(rootDir.resolve("../contract/openapi.yaml").absolutePath)
    outputDir.set(layout.buildDirectory.dir("generated/openapi"))
    packageName.set("lar.api")
    apiPackage.set("lar.api.client")
    modelPackage.set("lar.api.model")
    cleanupOutput.set(true)
    // Mapas de campos do sync: `null` (apagar o valor) e ausente (não mudou) têm de chegar diferentes.
    schemaMappings.set(
        mapOf(
            "FieldMap" to "kotlinx.serialization.json.JsonObject",
            "VersionMap" to "kotlinx.serialization.json.JsonObject",
            // Mudança parcial: o app manda só o que mudou, sem `null` no lugar do resto.
            "UserFields" to "kotlinx.serialization.json.JsonObject",
        ),
    )
    configOptions.set(
        mapOf(
            "serializationLibrary" to "kotlinx_serialization",
            "dateLibrary" to "java8",
            // Um valor novo de enum (uma entidade nova no sync) não pode quebrar um app antigo.
            "enumUnknownDefaultCase" to "true",
        ),
    )
}

sourceSets {
    main {
        kotlin.srcDir(tasks.openApiGenerate.flatMap { it.outputDir.dir("src/main/kotlin") })
    }
}

ktlint {
    filter {
        exclude { it.file.path.contains("generated") }
    }
}

dependencies {
    api("com.squareup.okhttp3:okhttp:5.5.1")
    api("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")

    testImplementation(kotlin("test"))
    testImplementation("com.squareup.okhttp3:mockwebserver:5.5.1")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

tasks.test {
    useJUnitPlatform()
}
