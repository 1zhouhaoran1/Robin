package io.github.ling71671.robin.platforms.kugou

import io.github.ling71671.robin.platforms.ProviderRegistration
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration

@Configuration(proxyBeanMethods = false)
internal class KugouConfiguration {
    @Bean
    fun kugouHttp() = KugouHttp()

    @Bean
    fun kugouRegistration(http: KugouHttp) = ProviderRegistration.of(KugouProvider(http))
}
