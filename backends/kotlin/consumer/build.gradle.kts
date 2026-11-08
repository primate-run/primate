@file:OptIn(org.jetbrains.kotlin.gradle.ExperimentalWasmDsl::class)

plugins {
  kotlin("multiplatform") version "2.4.21"
}

kotlin {
  wasmJs {
    nodejs()
  }

  sourceSets.wasmJsMain.dependencies {
    implementation("run.primate:kotlin:0.14.0-SNAPSHOT")
  }
}
