package lar.api

import lar.api.client.HelloApi
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import kotlin.test.Test
import kotlin.test.assertEquals

class HelloApiTest {
    @Test
    fun `le a resposta de hello`() {
        val body =
            """{"home_name":"Casa Souza","users":[{"user_id":"019c0000-0000-7000-8000-000000000001",""" +
                """"name":"Ana","initial":"A","color":"person.1","role":"admin"}]}"""

        MockWebServer().use { server ->
            server.enqueue(MockResponse().setHeader("Content-Type", "application/json").setBody(body))
            server.start()

            val hello = HelloApi(basePath = server.url("/api/v1").toString()).getHello()

            assertEquals("/api/v1/hello", server.takeRequest().path)
            assertEquals("Casa Souza", hello.homeName)
            val user = hello.users.single()
            assertEquals("admin", user.role.value)
            assertEquals("019c0000-0000-7000-8000-000000000001", user.userId.toString())
        }
    }
}
