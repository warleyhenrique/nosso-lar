plugins {
    kotlin("jvm") version "2.5.0"
    kotlin("plugin.serialization") version "2.5.0"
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
    outputDir.set(layout.buildDirectory.dir("generated/openapi"))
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
