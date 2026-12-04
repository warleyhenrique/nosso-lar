package lar.api

import lar.api.client.SessionApi
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import kotlin.test.Test
import kotlin.test.assertEquals

class SessionApiTest {
    @Test
    fun `le a resposta de quem esta na sessao`() {
        val body =
            """{"user_id":"019c0000-0000-7000-8000-000000000001",""" +
                """"person_id":"019c0000-0000-7000-8000-000000000002","login":"ana","name":"Ana",""" +
                """"initial":"A","color":"person.1","role":"admin","must_change_password":true}"""

        MockWebServer().use { server ->
            server.enqueue(MockResponse().setHeader("Content-Type", "application/json").setBody(body))
            server.start()

            val me = SessionApi(basePath = server.url("/api/v1").toString()).getSession()

            assertEquals("/api/v1/session", server.takeRequest().path)
            assertEquals("ana", me.login)
            assertEquals(true, me.mustChangePassword)
        }
    }
}
