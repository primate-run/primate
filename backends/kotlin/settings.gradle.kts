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

rootProject.name = "primate-kotlin-slice"
include(":kotlin", ":fixture")
project(":kotlin").projectDir = file("sdk")
project(":fixture").projectDir = file("../../apps/kotlin")
