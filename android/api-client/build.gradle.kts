plugins {
    kotlin("jvm") version "2.4.20"
    kotlin("plugin.serialization") version "2.4.20"
    id("org.openapi.generator") version "7.28.0"
    id("org.jlleitschuh.gradle.ktlint") version "14.2.0"
}

kotlin {
    jvmToolchain(21)
}

openApiGenerate {
    generatorName.set("kotlin")
    library.set("jvm-okhttp4")
    inputSpec.set(rootDir.resolve("../contract/openapi.yaml").absolutePath)
    outputDir.set(layout.buildDirectory.dir("generated/openapi").map { it.asFile.absolutePath })
    packageName.set("lar.api")
    apiPackage.set("lar.api.client")
    modelPackage.set("lar.api.model")
    cleanupOutput.set(true)
    configOptions.set(
        mapOf(
            "serializationLibrary" to "kotlinx_serialization",
            "dateLibrary" to "java8",
        ),
    )
}

sourceSets {
    main {
        kotlin.srcDir(tasks.openApiGenerate.map { file(it.outputDir.get()).resolve("src/main/kotlin") })
    }
}

ktlint {
    filter {
        exclude { it.file.path.contains("generated") }
    }
}

dependencies {
    api("com.squareup.okhttp3:okhttp:5.4.0")
    api("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")

    testImplementation(kotlin("test"))
    testImplementation("com.squareup.okhttp3:mockwebserver:5.4.0")
}

tasks.test {
    useJUnitPlatform()
}
