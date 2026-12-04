pluginManagement {
    repositories {
        gradlePluginPortal()
        mavenCentral()
    }
}

dependencyResolutionManagement {
    repositories {
        mavenCentral()
    }
}

rootProject.name = "nosso-lar-android"

// Só o cliente da API por enquanto. O módulo do app entra na F0.4.
include(":api-client")
