plugins {
    // Download the JDK toolchain required by server/build.gradle.kts when it is not installed locally.
    id("org.gradle.toolchains.foojay-resolver-convention") version "1.0.0"
}

rootProject.name = "robin"

include("server")
