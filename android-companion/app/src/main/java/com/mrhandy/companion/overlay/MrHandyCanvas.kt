package com.mrhandy.companion.overlay

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.withTransform
import com.mrhandy.companion.data.ButlerState
import com.mrhandy.companion.data.ThemePalette
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin

/**
 * Pure Jetpack Compose animated 3-armed hovering Mr. Handy butler robot.
 * Mirrors the desktop Canvas avatar (plasma hover jet + rising ember sparks,
 * 3 articulated arms, 3 async-blinking optical eye stalks, brushed-chrome rim +
 * collar rivets, glowing chest equalizer, velocity drag tilt, and state-aware aura).
 */
@Composable
fun MrHandyAvatar(
  state: ButlerState,
  audioLevel: Float,
  theme: ThemePalette = ThemePalette.SLATE,
  emoteTick: Int = 0,
  dragTiltDeg: Float = 0f,
  modifier: Modifier = Modifier
) {
  val inf = rememberInfiniteTransition(label = "handyLoop")
  val phase by inf.animateFloat(
    initialValue = 0f,
    targetValue = (2.0 * PI).toFloat(),
    animationSpec = infiniteRepeatable(
      animation = tween(durationMillis = 2800, easing = LinearEasing),
      repeatMode = RepeatMode.Restart
    ),
    label = "phase"
  )
  val slowCycle by inf.animateFloat(
    initialValue = 0f,
    targetValue = 1f,
    animationSpec = infiniteRepeatable(
      animation = tween(durationMillis = 9600, easing = LinearEasing),
      repeatMode = RepeatMode.Restart
    ),
    label = "slowCycle"
  )
  val smoothDragTilt by animateFloatAsState(
    targetValue = dragTiltDeg.coerceIn(-16f, 16f),
    animationSpec = spring(
      dampingRatio = Spring.DampingRatioMediumBouncy,
      stiffness = Spring.StiffnessMediumLow
    ),
    label = "dragTilt"
  )

  val accent = when (state) {
    ButlerState.LISTENING -> Color(0xFF38F5B8)
    ButlerState.THINKING -> Color(0xFFC084FC)
    ButlerState.SPEAKING -> Color(0xFF60A5FA)
    ButlerState.ACTING -> Color(0xFFFBBF24)
    ButlerState.ERROR -> Color(0xFFFF6B81)
    ButlerState.IDLE -> when (theme) {
      ThemePalette.EMERALD -> Color(0xFF3BE8B0)
      ThemePalette.NEBULA -> Color(0xFF6AA8FF)
      ThemePalette.SOLAR -> Color(0xFFFFB44D)
      ThemePalette.CRIMSON -> Color(0xFFFF6EA9)
      ThemePalette.SLATE -> Color(0xFFC7D8F2)
    }
  }

  val energy = audioLevel.coerceIn(0f, 1f)
  val busy = state == ButlerState.THINKING || state == ButlerState.ACTING

  // Asynchronous eye-blink curve (0 = open, 1 = fully blinked shut)
  fun blinkAmount(cycleOffset: Float): Float {
    val t = (slowCycle + cycleOffset) % 1f
    return when {
      t < 0.015f -> t / 0.015f
      t < 0.032f -> 1f - (t - 0.015f) / 0.017f
      else -> 0f
    }
  }

  Canvas(modifier = modifier) {
    val s = minOf(size.width, size.height) / 220f
    val bob = sin(phase * 1.5f) * 4.5f - energy * 4f
    val swayDeg = sin(phase) * 2.2f + smoothDragTilt + if (emoteTick > 0) sin(phase * 3f) * 6f else 0f

    withTransform({
      translate(left = size.width / 2f, top = size.height / 2f + bob * s)
      scale(scaleX = s, scaleY = s, pivot = Offset.Zero)
      rotate(degrees = swayDeg, pivot = Offset.Zero)
    }) {
      // 1. State Aura Halo
      val haloR = 96f + energy * 16f
      drawCircle(
        brush = Brush.radialGradient(
          colors = listOf(accent.copy(alpha = 0.42f + energy * 0.25f), accent.copy(alpha = 0.08f), Color.Transparent),
          center = Offset.Zero,
          radius = haloR
        ),
        radius = haloR,
        center = Offset.Zero
      )

      // Listening / Acting wave ring
      if (state == ButlerState.LISTENING || state == ButlerState.THINKING || state == ButlerState.ACTING || energy > 0.08f) {
        drawCircle(
          color = accent.copy(alpha = 0.72f),
          radius = 84f + sin(phase * 3f) * 3.5f + energy * 8f,
          center = Offset.Zero,
          style = Stroke(width = 3f)
        )
      }

      // 2. Plasma Hover Thruster Flame + Rising Ember Sparks
      val flameLen = 36f + energy * 22f + (if (busy) 10f else 0f) + sin(phase * 8f) * 4.5f
      val flamePath = Path().apply {
        moveTo(-11f, 48f)
        quadraticTo(-12f, 48f + flameLen * 0.55f, 0f, 48f + flameLen)
        quadraticTo(12f, 48f + flameLen * 0.55f, 11f, 48f)
        close()
      }
      drawPath(
        path = flamePath,
        brush = Brush.verticalGradient(
          colors = listOf(
            Color.White,
            Color(0xFFFFD97A),
            if (state == ButlerState.LISTENING) Color(0xFF38F5B8) else Color(0xFFFF9428),
            Color.Transparent
          ),
          startY = 48f,
          endY = 48f + flameLen
        )
      )

      // Thruster plasma ember sparks
      val sparkTint = if (state == ButlerState.LISTENING) Color(0xFF6EE7B7) else Color(0xFFFFD166)
      for (i in 0 until 4) {
        val sp = ((phase / (2.0 * PI).toFloat()) * 2.5f + i * 0.27f) % 1f
        val sx = sin(sp * 9f + i * 1.9f) * (6f + sp * 10f)
        val sy = 54f + sp * (flameLen + 14f)
        val alpha = (1f - sp).coerceIn(0f, 1f) * (0.55f + energy * 0.35f)
        drawCircle(
          color = sparkTint.copy(alpha = alpha),
          radius = (2.4f - sp * 1.4f).coerceAtLeast(0.8f),
          center = Offset(sx, sy)
        )
      }

      // Thruster Nozzle
      val nozzle = Path().apply {
        moveTo(-16f, 38f)
        lineTo(16f, 38f)
        lineTo(12f, 50f)
        lineTo(-12f, 50f)
        close()
      }
      drawPath(nozzle, color = Color(0xFF334154))
      drawPath(nozzle, color = Color(0xFF111824), style = Stroke(width = 2.6f))

      // 3. Three Articulated Utility Arms
      val armWave = sin(phase * (if (busy) 4f else 2f)) * (6f + energy * 9f)
      val armWave2 = cos(phase * (if (busy) 4f else 2f)) * (5f + energy * 8f)

      fun drawArmSegment(p1: Offset, p2: Offset, width: Float) {
        drawLine(Color(0xFF131B28), p1, p2, strokeWidth = width + 3.6f, cap = StrokeCap.Round)
        drawLine(Color(0xFFC5D4E2), p1, p2, strokeWidth = width, cap = StrokeCap.Round)
      }

      fun drawJoint(p: Offset, r: Float = 5.2f) {
        drawCircle(Color(0xFF9DB1C4), radius = r, center = p)
        drawCircle(Color(0xFF131B28), radius = r, center = p, style = Stroke(width = 2.2f))
      }

      // Left Scanner Arm
      val l1 = Offset(-32f, 24f)
      val l2 = Offset(-56f, 48f + armWave * 0.4f)
      val l3 = Offset(-70f, 20f - armWave * 0.8f)
      drawArmSegment(l1, l2, 6.2f)
      drawArmSegment(l2, l3, 5.2f)
      drawJoint(l1, 5.8f)
      drawJoint(l2, 4.8f)
      drawCircle(Color(0xFF4E6076), radius = 10.5f, center = Offset(l3.x - 3f, l3.y - 2f))
      drawCircle(Color(0xFF131B28), radius = 10.5f, center = Offset(l3.x - 3f, l3.y - 2f), style = Stroke(width = 2.4f))
      drawCircle(accent, radius = 5f, center = Offset(l3.x - 6f, l3.y - 2f))

      // Right Pincer Claw Arm
      val r1 = Offset(32f, 24f)
      val r2 = Offset(56f, 46f - armWave2 * 0.4f)
      val r3 = Offset(70f, 18f + armWave2 * 0.8f)
      drawArmSegment(r1, r2, 6.2f)
      drawArmSegment(r2, r3, 5.2f)
      drawJoint(r1, 5.8f)
      drawJoint(r2, 4.8f)
      drawArmSegment(r3, Offset(r3.x + 11f, r3.y - 10f), 3.4f)
      drawArmSegment(r3, Offset(r3.x + 12f, r3.y + 4f), 3.4f)
      drawJoint(r3, 4.5f)

      // Front Utility Arm
      val c1 = Offset(-4f, 32f)
      val c2 = Offset(-16f, 60f + armWave2 * 0.3f)
      val c3 = Offset(6f, 52f + armWave * 0.4f)
      drawArmSegment(c1, c2, 5.8f)
      drawArmSegment(c2, c3, 4.8f)
      drawJoint(c1, 5f)
      drawJoint(c2, 4.5f)
      drawJoint(c3, 4.2f)

      // 4. Chrome Spherical Chassis Body
      val bodyR = 45f
      drawCircle(
        brush = Brush.radialGradient(
          colors = listOf(Color(0xFFF5FBFF), Color(0xFFC6D6E4), Color(0xFF728599), Color(0xFF394859)),
          center = Offset(-16f, -18f),
          radius = bodyR * 1.45f
        ),
        radius = bodyR,
        center = Offset(0f, 0f)
      )
      // Brushed-chrome accent rim reflection along upper dome
      drawArc(
        color = accent.copy(alpha = 0.45f),
        startAngle = 205f,
        sweepAngle = 110f,
        useCenter = false,
        topLeft = Offset(-bodyR + 3f, -bodyR + 3f),
        size = Size((bodyR - 3f) * 2f, (bodyR - 3f) * 2f),
        style = Stroke(width = 2.4f, cap = StrokeCap.Round)
      )
      drawCircle(Color(0xFF121A26), radius = bodyR, center = Offset.Zero, style = Stroke(width = 3.2f))

      // Waist band + 5 metallic collar rivets
      drawRoundRect(
        color = Color(0xFF47596D),
        topLeft = Offset(-40f, 20f),
        size = Size(80f, 9f),
        cornerRadius = CornerRadius(4f, 4f)
      )
      drawRoundRect(
        color = Color(0xFF121A26),
        topLeft = Offset(-40f, 20f),
        size = Size(80f, 9f),
        cornerRadius = CornerRadius(4f, 4f),
        style = Stroke(width = 2f)
      )
      for (rx in listOf(-30f, -15f, 0f, 15f, 30f)) {
        drawCircle(Color(0xFF1A2433), radius = 2.1f, center = Offset(rx, 24.5f))
        drawCircle(Color(0xFFDCE8F4), radius = 1.15f, center = Offset(rx - 0.35f, 24.1f))
      }

      // Glowing Chest 5-Bar Voice Equalizer
      drawRoundRect(
        color = Color(0xFF111926),
        topLeft = Offset(-18f, -5f),
        size = Size(36f, 16f),
        cornerRadius = CornerRadius(7f, 7f)
      )
      drawRoundRect(
        color = accent.copy(alpha = 0.85f),
        topLeft = Offset(-18f, -5f),
        size = Size(36f, 16f),
        cornerRadius = CornerRadius(7f, 7f),
        style = Stroke(width = 1.6f)
      )
      for (i in 0 until 5) {
        val barPhase = abs(sin(phase * 3f + i * 1.1f))
        val barH = (3f + (energy * 9f + (if (busy || state == ButlerState.SPEAKING || state == ButlerState.LISTENING) 4.2f else 1f)) * barPhase).coerceAtMost(11f)
        val bx = -12f + i * 6f
        drawRoundRect(
          color = accent,
          topLeft = Offset(bx - 1.5f, 3f - barH / 2f),
          size = Size(3f, barH),
          cornerRadius = CornerRadius(1.5f, 1.5f)
        )
      }

      // Specular Chrome Highlight
      drawOval(
        color = Color.White.copy(alpha = 0.45f),
        topLeft = Offset(-28f, -30f),
        size = Size(24f, 12f)
      )

      // 5. Three Optical Camera Eye Stalks (with async blinking & scanning pupils)
      val lookX = when {
        busy -> sin(phase * 2.5f) * 3.0f
        abs(smoothDragTilt) > 1.5f -> (smoothDragTilt / 16f) * 3.0f
        else -> sin(slowCycle * (2.0 * PI).toFloat()) * 1.6f
      }
      val lookY = if (busy) cos(phase * 2.5f) * 1.4f else sin(slowCycle * (4.0 * PI).toFloat()) * 0.8f

      fun drawEyeStalk(base: Offset, head: Offset, headR: Float, blinkOffset: Float) {
        val stalk = Path().apply {
          moveTo(base.x, base.y)
          quadraticTo((base.x + head.x) / 2f, base.y - 14f, head.x, head.y)
        }
        drawPath(stalk, Color(0xFF121A26), style = Stroke(width = 8f, cap = StrokeCap.Round))
        drawPath(stalk, Color(0xFFAABCCB), style = Stroke(width = 4f, cap = StrokeCap.Round))

        drawCircle(
          brush = Brush.radialGradient(
            colors = listOf(Color(0xFFEEF6FC), Color(0xFF8FA3B6), Color(0xFF3D4C5D)),
            center = Offset(head.x - 4f, head.y - 4f),
            radius = headR * 1.3f
          ),
          radius = headR,
          center = head
        )
        drawCircle(Color(0xFF121A26), radius = headR, center = head, style = Stroke(width = 2.6f))
        drawCircle(Color(0xFF0C131D), radius = headR * 0.68f, center = head)

        val blink = if (state == ButlerState.LISTENING) 0f else blinkAmount(blinkOffset)
        val openScale = (1f - blink).coerceIn(0.08f, 1f)
        val irisCenter = Offset(head.x + lookX, head.y + lookY)
        val irisR = headR * (0.46f + energy * 0.14f + (if (state == ButlerState.LISTENING) 0.06f else 0f))

        if (openScale > 0.15f) {
          withTransform({
            scale(scaleX = 1f, scaleY = openScale, pivot = head)
          }) {
            drawCircle(
              brush = Brush.radialGradient(
                colors = listOf(Color.White, accent, accent.copy(alpha = 0.78f)),
                center = irisCenter,
                radius = irisR
              ),
              radius = irisR,
              center = irisCenter
            )
            drawCircle(
              color = Color.White.copy(alpha = 0.9f),
              radius = if (headR > 15f) 2.5f else 1.8f,
              center = Offset(irisCenter.x - irisR * 0.32f, irisCenter.y - irisR * 0.32f)
            )
          }
        } else {
          // Closed mechanical shutter line
          drawLine(
            color = accent.copy(alpha = 0.8f),
            start = Offset(head.x - headR * 0.55f, head.y),
            end = Offset(head.x + headR * 0.55f, head.y),
            strokeWidth = 2f,
            cap = StrokeCap.Round
          )
        }
      }

      val eyeBob = sin(phase * 2f) * 1.6f
      drawEyeStalk(Offset(-24f, -34f), Offset(-44f, -56f + eyeBob), 13.5f, 0.12f)
      drawEyeStalk(Offset(24f, -34f), Offset(44f, -56f - eyeBob), 13.5f, 0.48f)
      drawEyeStalk(Offset(0f, -40f), Offset(0f, -68f + eyeBob * 0.6f), 16.5f, 0.0f)
    }
  }
}
