package com.mrhandy.companion

import com.mrhandy.companion.ai.AiProviderRouter
import com.mrhandy.companion.ai.ClassifiedIntent
import com.mrhandy.companion.ai.IntentClassifier
import com.mrhandy.companion.automation.DeviceExecutor
import com.mrhandy.companion.data.CompanionConfig
import com.mrhandy.companion.voice.PiperOfflineTtsEngine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class Alpha7FeatureTests {

  @Test
  fun smartToolGatingSkipsHeavyToolsForGeneralKnowledgeAndWebQuestions() {
    assertFalse(AiProviderRouter.promptNeedsDeviceOrPcTools("Why is the sky blue?"))
    assertFalse(AiProviderRouter.promptNeedsDeviceOrPcTools("What are the ratings per season for Severance?"))
    assertFalse(AiProviderRouter.promptNeedsDeviceOrPcTools("Tell me a brief British joke"))

    assertTrue(AiProviderRouter.promptNeedsDeviceOrPcTools("Play Ott on Spotify"))
    assertTrue(AiProviderRouter.promptNeedsDeviceOrPcTools("Mute Discord on my PC"))
    assertTrue(AiProviderRouter.promptNeedsDeviceOrPcTools("Set an alarm for 7am"))
    assertTrue(AiProviderRouter.promptNeedsDeviceOrPcTools("Look at my screen"))
    assertTrue(AiProviderRouter.promptNeedsDeviceOrPcTools("Turn off the living room lights via Home Assistant"))
    assertTrue(AiProviderRouter.promptNeedsDeviceOrPcTools("Blur the top layer in PhotoCraft"))
  }

  @Test
  fun spotifyDeepLinkResolverExtractsArtistAndTrackUrisCleanly() {
    val artistJson = """
      {"entities":{"Q123":{"claims":{"P1902":[{"mainsnak":{"datavalue":{"value":"4ptP0tV3C4F8cJMkWzdtXv"}}}]}}}}
    """.trimIndent()
    assertEquals(
      "spotify:artist:4ptP0tV3C4F8cJMkWzdtXv",
      DeviceExecutor.parseSpotifyUriFromWikidataJson(artistJson, listOf("Q123"))
    )

    val trackJson = """
      {"entities":{"Q999":{"claims":{"P2207":[{"mainsnak":{"datavalue":{"value":"abc123track"}}}]}}}}
    """.trimIndent()
    assertEquals(
      "spotify:track:abc123track",
      DeviceExecutor.parseSpotifyUriFromWikidataJson(trackJson, listOf("Q999"))
    )

    assertEquals("spotify:collection:tracks", DeviceExecutor.buildFallbackSpotifyUri("my liked songs"))
    assertEquals("spotify:search:Ott", DeviceExecutor.buildFallbackSpotifyUri("Ott"))
    assertEquals(
      "https://open.spotify.com/artist/4ptP0tV3C4F8cJMkWzdtXv",
      DeviceExecutor.toSpotifyWebUrl("spotify:artist:4ptP0tV3C4F8cJMkWzdtXv", "Ott")
    )
    assertEquals(
      "https://open.spotify.com/search/Ott",
      DeviceExecutor.toSpotifyWebUrl("spotify:search:Ott", "Ott")
    )
  }

  @Test
  fun sevenRoleOpenRouterParitySelectsDedicatedSlotsIncludingBalancedAndForceFaster() {
    IntentClassifier.clearCorrections()
    val cfg = CompanionConfig(
      openRouterFastModel = "google/gemini-3.5-flash-lite",
      openRouterBalancedModel = "google/gemini-4-hydrogen",
      openRouterSmartModel = "anthropic/claude-sonnet-4",
      openRouterDesktopModel = "openai/gpt-5",
      openRouterVisionModel = "google/gemini-3.8-flash",
      openRouterSearchModel = "perplexity/sonar"
    )
    assertEquals("Fast" to "google/gemini-3.5-flash-lite", AiProviderRouter.selectOpenRouterRoleAndModel("Hi there!", cfg))
    assertEquals("Balanced" to "google/gemini-4-hydrogen", AiProviderRouter.selectOpenRouterRoleAndModel("Show me stats and a chart comparing GPU benchmarks", cfg))
    assertEquals("Smart" to "anthropic/claude-sonnet-4", AiProviderRouter.selectOpenRouterRoleAndModel("Think deeper and prove this mathematical theorem", cfg))
    assertEquals("Vision" to "google/gemini-3.8-flash", AiProviderRouter.selectOpenRouterRoleAndModel("Look at my screen and explain it", cfg))
    assertEquals("Desktop" to "openai/gpt-5", AiProviderRouter.selectOpenRouterRoleAndModel("Control my PC and click mute", cfg))
    assertEquals("Search" to "perplexity/sonar", AiProviderRouter.selectOpenRouterRoleAndModel("What is the latest news today?", cfg))
    assertEquals("Fast" to "google/gemini-3.5-flash-lite", AiProviderRouter.selectOpenRouterRoleAndModel("Think deeper and prove this theorem", cfg, forceFaster = true))
  }

  @Test
  fun localIntentClassifierSelfTunesAndRespectsPresets() {
    IntentClassifier.clearCorrections()
    assertEquals(ClassifiedIntent.BALANCED, IntentClassifier.classify("Compare specs in a chart and table").intent)
    assertEquals(ClassifiedIntent.DEEP, IntentClassifier.classify("Use Carbon for a formal security review").intent)
    assertEquals(ClassifiedIntent.FAST, IntentClassifier.classify("Tell me a quick joke").intent)

    IntentClassifier.recordCorrection("Review my quarterly rebalance spreadsheet", ClassifiedIntent.DEEP)
    IntentClassifier.recordCorrection("Review my quarterly rebalance spreadsheet", ClassifiedIntent.DEEP)
    IntentClassifier.recordCorrection("Review my quarterly rebalance spreadsheet", ClassifiedIntent.DEEP)
    assertEquals(ClassifiedIntent.DEEP, IntentClassifier.classify("Review my quarterly rebalance spreadsheet").intent)
    IntentClassifier.clearCorrections()
  }

  @Test
  fun sentenceChunkerSplitsLongRepliesIntoFastSpeakableChunks() {
    val longText = "Good day, sir! I have checked the forecast for Tallahassee tonight. Temperatures will drop into the low forties by midnight. A light jacket is strongly advised before heading out."
    val chunks = PiperOfflineTtsEngine.splitIntoSpeakableSentences(longText)
    assertTrue("Expected >= 2 chunks for streaming TTS, got ${chunks.size}", chunks.size >= 2)
    assertTrue(chunks.first().startsWith("Good day, sir!"))
  }
}
