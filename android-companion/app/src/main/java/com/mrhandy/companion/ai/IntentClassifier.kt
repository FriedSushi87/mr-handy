package com.mrhandy.companion.ai

import java.util.concurrent.ConcurrentHashMap

enum class ClassifiedIntent(val id: String) {
  FAST("fast"),
  BALANCED("balanced"),
  DEEP("deep"),
  DESKTOP("desktop"),
  VISION("vision"),
  SEARCH("search"),
  IMAGE("image")
}

data class ClassificationResult(
  val intent: ClassifiedIntent,
  val confidence: Double,
  val scores: Map<ClassifiedIntent, Double>,
  val reason: String
)

/**
 * Pure-Kotlin <2ms Local Intent Classifier for Android (0 MB weights, $0 API cost).
 * Mirrors the Windows PC classifier across all 7 roles (Fast, Balanced/Hydrogen, Deep/Carbon,
 * Desktop/Neon, Vision, Search, Image) and self-tunes in-memory when the user clicks
 * "Answer Now (Faster)" or "Retry Smarter".
 */
object IntentClassifier {
  private val stopwords = setOf(
    "the", "and", "for", "that", "this", "with", "from", "have", "what", "when", "where",
    "your", "you", "can", "could", "would", "please", "just", "into", "about", "some",
    "more", "very", "like", "make", "want", "need", "how", "why", "are", "was", "were",
    "will", "should", "there", "their", "them", "then", "than", "hey", "handy", "mr"
  )

  private val prototypes: Map<ClassifiedIntent, List<Pair<String, Double>>> = mapOf(
    ClassifiedIntent.FAST to listOf(
      "hello" to 3.0, "hi" to 3.0, "hey" to 2.2, "thanks" to 3.0, "thank" to 2.4,
      "joke" to 3.0, "riddle" to 2.4, "define" to 2.2, "meaning" to 2.0, "translate" to 2.4,
      "summarize briefly" to 2.5, "tldr" to 2.8, "quick" to 1.8, "who are" to 2.6,
      "how are" to 2.6, "good morning" to 3.0, "good night" to 3.0
    ),
    ClassifiedIntent.BALANCED to listOf(
      "stats" to 3.2, "statistics" to 3.2, "chart" to 3.4, "graph" to 3.4, "plot" to 3.0,
      "table" to 2.6, "compare" to 3.0, "comparison" to 3.0, "versus" to 2.6, "pros" to 2.5,
      "cons" to 2.5, "research" to 2.8, "summarize" to 2.4, "explain" to 2.2, "breakdown" to 2.8,
      "widget" to 3.0, "html" to 2.6, "code" to 2.6, "script" to 2.8, "function" to 2.5,
      "debug" to 2.8, "typescript" to 3.0, "python" to 3.0, "kotlin" to 3.0,
      "javascript" to 3.0, "sql" to 3.0, "regex" to 3.0, "plan" to 2.2, "outline" to 2.5,
      "draft" to 2.5, "email" to 2.0, "report" to 2.6, "dashboard" to 3.0,
      "hydrogen" to 5.0, "balanced" to 4.0, "medium" to 2.4
    ),
    ClassifiedIntent.DEEP to listOf(
      "think deeper" to 7.0, "deep think" to 7.0, "use carbon" to 8.0, "gemini carbon" to 8.0,
      "deep research" to 5.5, "architecture" to 4.0, "comprehensive" to 3.8, "audit" to 3.6,
      "prove" to 4.2, "theorem" to 4.5, "mathematical" to 3.8, "calculus" to 3.8,
      "differential" to 3.8, "security review" to 4.5, "tradeoffs" to 3.4, "refactor entire" to 4.5,
      "multi-file" to 4.0, "formal" to 3.2, "rigorous" to 3.8,
      "step by step proof" to 5.0, "root cause analysis" to 4.2, "use opus" to 6.0, "use o3" to 6.0
    ),
    ClassifiedIntent.DESKTOP to listOf(
      "click" to 3.8, "tap" to 3.4, "swipe" to 3.4, "press" to 3.0, "hotkey" to 3.8,
      "scroll" to 3.2, "type into" to 4.2, "fill out" to 4.0, "automate" to 4.2,
      "control my pc" to 5.0, "control pc" to 4.8, "home pc" to 3.8,
      "use neon" to 7.0, "gemini neon" to 7.0, "mcp" to 4.5,
      "photocraft" to 4.2, "vectorcraft" to 4.2, "artcraft" to 4.2, "blender" to 4.2,
      "figma" to 4.0, "canva" to 4.0, "gimp" to 4.2, "photoshop" to 4.0, "ffmpeg" to 4.0,
      "home assistant" to 4.5, "lights" to 3.0, "thermostat" to 3.2
    ),
    ClassifiedIntent.VISION to listOf(
      "look at my screen" to 6.5, "on my screen" to 5.5, "see my screen" to 6.0,
      "screenshot" to 5.0, "what am i looking at" to 6.0, "inspect screen" to 5.5,
      "highlight" to 4.5, "ocr" to 4.5, "this picture" to 4.2, "this image" to 4.0
    ),
    ClassifiedIntent.SEARCH to listOf(
      "latest" to 3.4, "news" to 3.4, "today" to 2.8, "yesterday" to 2.8, "current" to 2.8,
      "price" to 3.2, "prices" to 3.2, "deal" to 3.8, "deals" to 3.8, "slickdeals" to 5.5,
      "score" to 3.0, "scores" to 3.0, "rating" to 3.4, "ratings" to 3.4,
      "release date" to 4.2, "weather" to 3.5, "forecast" to 3.5, "imdb" to 4.0,
      "rotten tomatoes" to 4.5, "stock" to 3.2, "crypto" to 3.2, "who won" to 4.2,
      "search the web" to 5.0, "look up" to 3.6
    ),
    ClassifiedIntent.IMAGE to listOf(
      "generate an image" to 7.0, "generate image" to 7.0, "create an image" to 6.5,
      "draw a" to 5.5, "draw me" to 5.5, "paint a" to 5.5, "make a picture" to 6.0,
      "generate art" to 6.0, "nano banana" to 7.5, "wallpaper" to 4.2, "illustration of" to 5.0,
      "photorealistic" to 5.0
    )
  )

  private val tokenBoosts = ConcurrentHashMap<String, MutableMap<ClassifiedIntent, Double>>()

  private fun tokenize(text: String): List<String> {
    return text.lowercase()
      .replace(Regex("[^a-z0-9\\s-]"), " ")
      .split(Regex("\\s+"))
      .filter { it.length >= 2 && it !in stopwords }
  }

  fun recordCorrection(prompt: String, preferred: ClassifiedIntent) {
    val tokens = tokenize(prompt).distinct().take(12)
    for (tok in tokens) {
      if (tok.length < 3) continue
      val map = tokenBoosts.computeIfAbsent(tok) { ConcurrentHashMap() }
      val cur = map[preferred] ?: 0.0
      map[preferred] = (cur + 0.65).coerceAtMost(4.5)
    }
  }

  fun clearCorrections() {
    tokenBoosts.clear()
  }

  fun classify(prompt: String, intelligencePreset: String = "auto"): ClassificationResult {
    val clean = prompt.trim()
    val lower = clean.lowercase()
    val tokens = tokenize(clean)
    val tokenSet = tokens.toHashSet()

    val scores = EnumMapLike()
    scores[ClassifiedIntent.FAST] = 0.4

    for ((intent, pairs) in prototypes) {
      var s = scores[intent]
      for ((phrase, weight) in pairs) {
        if (' ' in phrase) {
          if (lower.contains(phrase)) s += weight
        } else if (phrase in tokenSet) {
          s += weight
        }
      }
      scores[intent] = s
    }

    for (tok in tokens) {
      val boosts = tokenBoosts[tok] ?: continue
      for ((intent, delta) in boosts) {
        scores[intent] = scores[intent] + delta
      }
    }

    if (clean.length > 260) scores[ClassifiedIntent.BALANCED] = scores[ClassifiedIntent.BALANCED] + 2.6
    if (clean.length > 650) scores[ClassifiedIntent.DEEP] = scores[ClassifiedIntent.DEEP] + 2.2
    if (clean.length <= 55 &&
      scores[ClassifiedIntent.BALANCED] < 2.0 &&
      scores[ClassifiedIntent.DESKTOP] < 2.0 &&
      scores[ClassifiedIntent.SEARCH] < 2.0 &&
      scores[ClassifiedIntent.VISION] < 2.0 &&
      scores[ClassifiedIntent.IMAGE] < 2.0 &&
      scores[ClassifiedIntent.DEEP] < 2.0
    ) {
      scores[ClassifiedIntent.FAST] = scores[ClassifiedIntent.FAST] + 2.2
    }

    var bestIntent = ClassifiedIntent.FAST
    var bestScore = -1.0
    var secondScore = 0.0
    for (intent in ClassifiedIntent.entries) {
      val v = scores[intent]
      if (v > bestScore) {
        secondScore = bestScore
        bestScore = v
        bestIntent = intent
      } else if (v > secondScore) {
        secondScore = v
      }
    }

    val preset = intelligencePreset.lowercase().ifBlank { "auto" }
    if (preset == "fast" && bestIntent == ClassifiedIntent.DEEP &&
      !Regex("\\b(use carbon|think deeper|deep think)\\b").containsMatchIn(lower)
    ) {
      bestIntent = ClassifiedIntent.BALANCED
    } else if (preset == "fast" && bestIntent == ClassifiedIntent.BALANCED && scores[ClassifiedIntent.BALANCED] < 4.5) {
      bestIntent = ClassifiedIntent.FAST
    } else if (preset == "max" && bestIntent == ClassifiedIntent.FAST && clean.length > 36) {
      bestIntent = ClassifiedIntent.BALANCED
    }

    val totalPos = (bestScore + secondScore.coerceAtLeast(0.0)).coerceAtLeast(1.0)
    val conf = (bestScore / totalPos).coerceIn(0.35, 0.99)
    val scoreMap = ClassifiedIntent.entries.associateWith { scores[it] }
    return ClassificationResult(
      intent = bestIntent,
      confidence = conf,
      scores = scoreMap,
      reason = "Local classifier -> ${bestIntent.id} (${(conf * 100).toInt()}%)"
    )
  }

  private class EnumMapLike {
    private val arr = DoubleArray(ClassifiedIntent.entries.size)
    operator fun get(k: ClassifiedIntent): Double = arr[k.ordinal]
    operator fun set(k: ClassifiedIntent, v: Double) { arr[k.ordinal] = v }
  }
}
