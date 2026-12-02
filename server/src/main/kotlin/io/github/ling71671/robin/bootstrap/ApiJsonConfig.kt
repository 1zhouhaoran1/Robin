package io.github.ling71671.robin.bootstrap

import org.springframework.boot.jackson.autoconfigure.JsonMapperBuilderCustomizer
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import tools.jackson.databind.cfg.CoercionAction
import tools.jackson.databind.cfg.CoercionInputShape
import tools.jackson.databind.type.LogicalType

@Configuration(proxyBeanMethods = false)
class ApiJsonConfig {

    @Bean
    fun requireJsonStrings() = JsonMapperBuilderCustomizer { builder ->
        builder.withCoercionConfig(LogicalType.Textual) { config ->
            config.setCoercion(CoercionInputShape.Integer, CoercionAction.Fail)
            config.setCoercion(CoercionInputShape.Float, CoercionAction.Fail)
            config.setCoercion(CoercionInputShape.Boolean, CoercionAction.Fail)
        }
    }

    @Bean
    fun requireJsonBooleans() = JsonMapperBuilderCustomizer { builder ->
        builder.withCoercionConfig(LogicalType.Boolean) { config ->
            config.setCoercion(CoercionInputShape.Integer, CoercionAction.Fail)
            config.setCoercion(CoercionInputShape.Float, CoercionAction.Fail)
            config.setCoercion(CoercionInputShape.String, CoercionAction.Fail)
        }
    }
}
