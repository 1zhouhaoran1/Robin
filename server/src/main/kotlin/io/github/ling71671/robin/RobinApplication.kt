package io.github.ling71671.robin

import io.github.ling71671.robin.bootstrap.ServiceHandshake
import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.runApplication

@SpringBootApplication
class RobinApplication

fun main(args: Array<String>) {
    if (ServiceHandshake.isEnabled(args)) {
        ServiceHandshake.launchFromSystemStreams(args)
        return
    }
    runApplication<RobinApplication>(*args)
}
