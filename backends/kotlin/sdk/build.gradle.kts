@file:OptIn(org.jetbrains.kotlin.gradle.ExperimentalWasmDsl::class)

plugins {
  kotlin("multiplatform")
  `maven-publish`
  signing
  id("org.jlleitschuh.gradle.ktlint")
}

group = "run.primate"
version =
  providers
    .gradleProperty("primateKotlinVersion")
    .orElse("0.7.0")
    .get()

kotlin {
  wasmJs {
    nodejs()
    binaries.library()
    generateTypeScriptDefinitions()
  }

  sourceSets {
    wasmJsMain.dependencies {
      implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.11.0")
    }
    wasmJsTest.dependencies {
      implementation(kotlin("test"))
    }
  }
}

val javadocJar by tasks.registering(Jar::class) {
  archiveClassifier = "javadoc"
  from("docs")
}

val wasmJsJavadocJar by tasks.registering(Jar::class) {
  archiveBaseName = "kotlin-wasm-js"
  archiveClassifier = "javadoc"
  from("docs")
}

val releaseRevision =
  providers.environmentVariable("PRIMATE_RELEASE_REVISION").orElse("HEAD")

publishing {
  publications.withType<MavenPublication>().configureEach {
    artifact(if (name == "wasmJs") wasmJsJavadocJar else javadocJar)
    pom {
      name = "Primate Kotlin SDK"
      description = "Kotlin/Wasm backend SDK for Primate"
      url = "https://primate.run/docs/kotlin"
      licenses {
        license {
          name = "MIT License"
          url = "https://opensource.org/license/mit"
        }
      }
      developers {
        developer {
          id = "primate"
          name = "Primate maintainers"
          url = "https://primate.run"
        }
      }
      withXml {
        val scm = asNode().appendNode("scm")
        scm.appendNode(
          "connection",
          "scm:git:ssh://git@repopack.com/primate",
        )
        scm.appendNode(
          "developerConnection",
          "scm:git:ssh://git@repopack.com/primate",
        )
        scm.appendNode("url", "https://repopack.com/project/primate")
        scm.appendNode("tag", releaseRevision.get())
      }
    }
  }
  repositories {
    maven {
      name = "test"
      url = uri(layout.buildDirectory.dir("repository"))
    }
    providers
      .environmentVariable("PRIMATE_MAVEN_USERNAME")
      .orNull
      ?.let {
        maven {
          name = "release"
          url = uri("https://ossrh-staging-api.central.sonatype.com/service/local/staging/deploy/maven2/")
          credentials {
            username =
              providers
                .environmentVariable("PRIMATE_MAVEN_USERNAME")
                .orNull
            password =
              providers
                .environmentVariable("PRIMATE_MAVEN_TOKEN")
                .orNull
          }
        }
      }
  }
}

val signingKey = providers.environmentVariable("PRIMATE_MAVEN_SIGNING_KEY")
val signingPassword =
  providers.environmentVariable(
    "PRIMATE_MAVEN_SIGNING_PASSWORD",
  )

signing {
  if (signingKey.isPresent) {
    useInMemoryPgpKeys(signingKey.get(), signingPassword.orNull)
    sign(publishing.publications)
  }
}
