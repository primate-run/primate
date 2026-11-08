@file:OptIn(org.jetbrains.kotlin.gradle.ExperimentalWasmDsl::class)

plugins {
  kotlin("multiplatform")
  id("org.jlleitschuh.gradle.ktlint")
}

layout.buildDirectory = file(".primate/kotlin-build")

kotlin {
  wasmJs {
    nodejs()
    binaries.executable()
    generateTypeScriptDefinitions()
  }

  sourceSets {
    wasmJsMain {
      kotlin.srcDir("routes")
      kotlin.srcDir(".primate-kotlin/src")
      dependencies {
        implementation(project(":kotlin"))
        implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.11.0")
      }
    }
  }
}
