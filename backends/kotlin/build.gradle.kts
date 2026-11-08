plugins {
  kotlin("multiplatform") version "2.4.21" apply false
  id("org.jlleitschuh.gradle.ktlint") version "14.2.0" apply false
}

tasks.register("primateToolingLifecycle") {
  doLast {
    val marker = layout.buildDirectory.file("tooling-lifecycle-active").get()
      .asFile
    marker.parentFile.mkdirs()
    marker.writeText("active")
    try {
      Thread.sleep(30_000)
    } finally {
      marker.delete()
    }
  }
}
