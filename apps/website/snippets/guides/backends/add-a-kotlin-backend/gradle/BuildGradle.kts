@file:OptIn(org.jetbrains.kotlin.gradle.ExperimentalWasmDsl::class)

plugins {
  kotlin("multiplatform") version "2.4.21"
}

layout.buildDirectory = file(".primate/kotlin-build")

kotlin {
  wasmJs {
    nodejs()
    binaries.executable()
  }

  sourceSets.wasmJsMain {
    kotlin.srcDir("routes")
    kotlin.srcDir(".primate-kotlin/src")
    dependencies {
      implementation("run.primate:kotlin:0.14.0")
      implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.11.0")
    }
  }
}
