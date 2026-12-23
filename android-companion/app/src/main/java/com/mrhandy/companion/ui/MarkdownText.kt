package com.mrhandy.companion.ui

import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.sp

/**
 * Lightweight Jetpack Compose Markdown renderer for Mr. Handy chat bubbles:
 * Renders headings, crisp bullets, numbered lists, **bold**, *italic*, `inline code`, and [links](url)
 * without ever displaying raw Markdown asterisks!
 */
@Composable
fun MarkdownText(
  text: String,
  modifier: Modifier = Modifier,
  color: Color = Color.White,
  fontSize: TextUnit = 13.5.sp,
  lineHeight: TextUnit = 19.sp
) {
  val styled = remember(text, color, fontSize) { parseMarkdown(text, color, fontSize) }
  Text(
    text = styled,
    modifier = modifier,
    color = color,
    fontSize = fontSize,
    lineHeight = lineHeight
  )
}

private fun parseMarkdown(raw: String, baseColor: Color, baseSize: TextUnit): AnnotatedString {
  val accentColor = Color(0xFF7DD3FC)
  val codeBg = Color(0xFF0F172A)
  val dimColor = Color(0xFF94A3B8)

  return buildAnnotatedString {
    val lines = raw.replace("\r\n", "\n").split('\n')
    var inCodeBlock = false

    lines.forEachIndexed { idx, originalLine ->
      val trimmed = originalLine.trim()
      if (trimmed.startsWith("```")) {
        inCodeBlock = !inCodeBlock
        if (idx < lines.lastIndex) append("\n")
        return@forEachIndexed
      }

      if (inCodeBlock) {
        withStyle(SpanStyle(fontFamily = FontFamily.Monospace, color = Color(0xFFBAE6FD), background = codeBg, fontSize = (baseSize.value - 1f).sp)) {
          append(originalLine)
        }
        if (idx < lines.lastIndex) append("\n")
        return@forEachIndexed
      }

      if (Regex("^---+$|^\\*\\*\\*+$").matches(trimmed)) {
        withStyle(SpanStyle(color = dimColor)) { append("──────────") }
        if (idx < lines.lastIndex) append("\n")
        return@forEachIndexed
      }

      val headingMatch = Regex("^(#{1,4})\\s+(.+)$").find(trimmed)
      val bulletMatch = Regex("^[-*•]\\s+(.+)$").find(trimmed)
      val numMatch = Regex("^(\\d+[.)])\\s+(.+)$").find(trimmed)

      when {
        headingMatch != null -> {
          val level = headingMatch.groupValues[1].length
          val delta = if (level <= 2) 1.5f else 0.5f
          withStyle(SpanStyle(fontWeight = FontWeight.Bold, color = accentColor, fontSize = (baseSize.value + delta).sp)) {
            appendInlineMarkdown(headingMatch.groupValues[2], accentColor, codeBg)
          }
        }
        bulletMatch != null -> {
          withStyle(SpanStyle(color = accentColor, fontWeight = FontWeight.Bold)) { append("  •  ") }
          appendInlineMarkdown(bulletMatch.groupValues[1], accentColor, codeBg)
        }
        numMatch != null -> {
          withStyle(SpanStyle(color = accentColor, fontWeight = FontWeight.SemiBold)) {
            append("  ${numMatch.groupValues[1]} ")
          }
          appendInlineMarkdown(numMatch.groupValues[2], accentColor, codeBg)
        }
        else -> {
          appendInlineMarkdown(originalLine, accentColor, codeBg)
        }
      }

      if (idx < lines.lastIndex) append("\n")
    }
  }
}

private fun AnnotatedString.Builder.appendInlineMarkdown(
  line: String,
  accentColor: Color,
  codeBg: Color
) {
  // Tokenize **bold**, *italic*, `code`, and [label](url)
  val tokenRe = Regex("(\\*\\*(.+?)\\*\\*)|(`([^`]+)`)|(\\[([^\\]]+)\\]\\(([^)]+)\\))|(\\*([^*\\n]+?)\\*)")
  var cursor = 0
  for (m in tokenRe.findAll(line)) {
    if (m.range.first > cursor) {
      append(line.substring(cursor, m.range.first))
    }
    when {
      m.groupValues[1].isNotEmpty() -> {
        withStyle(SpanStyle(fontWeight = FontWeight.Bold)) {
          append(m.groupValues[2])
        }
      }
      m.groupValues[3].isNotEmpty() -> {
        withStyle(SpanStyle(fontFamily = FontFamily.Monospace, color = accentColor, background = codeBg)) {
          append(" ${m.groupValues[4]} ")
        }
      }
      m.groupValues[5].isNotEmpty() -> {
        withStyle(SpanStyle(color = accentColor, textDecoration = TextDecoration.Underline)) {
          append(m.groupValues[6])
        }
      }
      m.groupValues[8].isNotEmpty() -> {
        withStyle(SpanStyle(fontStyle = FontStyle.Italic, color = Color(0xFFCBD5E1))) {
          append(m.groupValues[9])
        }
      }
    }
    cursor = m.range.last + 1
  }
  if (cursor < line.length) {
    append(line.substring(cursor))
  }
}
