plugins {
    kotlin("jvm") version "2.4.21"
    kotlin("plugin.spring") version "2.4.21"
    id("org.springframework.boot") version "4.2.0"
    id("io.spring.dependency-management") version "1.1.7"
}

group = "io.github.ling71671"
version = "0.1.0-SNAPSHOT"
description = "Robin local REST service"

java {
    toolchain {
        languageVersion = JavaLanguageVersion.of(21)
    }
}

repositories {
    mavenCentral()
}

dependencies {
    implementation("org.springframework.boot:spring-boot-starter-webmvc")
    implementation("org.springframework.boot:spring-boot-starter-validation")
    implementation("org.springframework.boot:spring-boot-starter-jdbc")
    implementation("org.springframework.boot:spring-boot-starter-flyway")
    implementation("org.jetbrains.kotlin:kotlin-reflect")
    implementation("tools.jackson.module:jackson-module-kotlin")
    implementation("net.java.dev.jna:jna-platform:5.17.0")
    implementation("com.google.zxing:core:3.5.4")
    implementation("com.hivemq:hivemq-mqtt-client:1.4.2")
    implementation(platform("com.hivemq:hivemq-mqtt-client-websocket:1.4.2"))
    runtimeOnly("org.xerial:sqlite-jdbc")

    testImplementation("org.springframework.boot:spring-boot-starter-webmvc-test")
    testImplementation("org.springframework.boot:spring-boot-starter-validation-test")
    testImplementation("org.springframework.boot:spring-boot-starter-jdbc-test")
    testImplementation("org.springframework.boot:spring-boot-starter-flyway-test")
    testImplementation("org.jetbrains.kotlin:kotlin-test-junit5")
    // The loopback MQTT broker compiles against Netty's HTTP upgrade and TLS APIs.
    testImplementation("io.netty:netty-codec-http")
    testImplementation("io.netty:netty-handler")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

kotlin {
    compilerOptions {
        freeCompilerArgs.addAll("-Xjsr305=strict", "-Xemit-jvm-type-annotations")
        // Keep parameter names for @RequestParam and Jackson; Spring 7 no longer infers them from bytecode.
        javaParameters = true
    }
}

tasks.withType<Test> {
    useJUnitPlatform()
}

// The CLI launches this archive by name, so keep it stable across versions.
tasks.bootJar {
    archiveFileName = "robin-server.jar"
}
