pluginManagement {
  repositories {
    gradlePluginPortal()
    mavenCentral()
  }
}

dependencyResolutionManagement {
  repositories {
    maven { url = uri("../sdk/build/repository") }
    mavenCentral()
  }
}

rootProject.name = "primate-kotlin-consumer"
