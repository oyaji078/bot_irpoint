package com.irpoint.admin

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.google.firebase.messaging.FirebaseMessaging
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets

class MainActivity : AppCompatActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setContentView(R.layout.activity_main)
    ensureNotificationPermission()
    subscribeToTopic()
    setupAckForm()
  }

  private fun subscribeToTopic() {
    val topic = getString(R.string.fcm_topic)
    FirebaseMessaging.getInstance()
      .subscribeToTopic(topic)
      .addOnCompleteListener { task ->
        if (task.isSuccessful) {
          Log.i("IRPoint", "Subscribed to $topic")
        } else {
          Log.w("IRPoint", "Subscribe failed", task.exception)
        }
      }
  }

  private fun ensureNotificationPermission() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
    val permission = Manifest.permission.POST_NOTIFICATIONS
    val granted = ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED
    if (!granted) {
      ActivityCompat.requestPermissions(this, arrayOf(permission), 1001)
    }
  }

  private fun setupAckForm() {
    val button = findViewById<Button>(R.id.btn_ack)
    val codeInput = findViewById<EditText>(R.id.input_code)
    val ackByInput = findViewById<EditText>(R.id.input_ack_by)
    val statusText = findViewById<TextView>(R.id.status_text)

    button.setOnClickListener {
      val code = codeInput.text.toString().trim()
      val ackBy = ackByInput.text.toString().trim()
      if (code.isEmpty()) {
        Toast.makeText(this, "Kode/ID wajib diisi", Toast.LENGTH_SHORT).show()
        return@setOnClickListener
      }

      val baseUrl = getString(R.string.api_base_url).trim()
      if (baseUrl.isEmpty()) {
        Toast.makeText(this, getString(R.string.ack_missing), Toast.LENGTH_SHORT).show()
        return@setOnClickListener
      }

      statusText.text = "Mengirim ack..."
      sendAck(baseUrl, code, ackBy, statusText)
    }
  }

  private fun sendAck(baseUrl: String, code: String, ackBy: String, statusText: TextView) {
    Thread {
      try {
        val apiKey = getString(R.string.api_key).trim()
        val url = buildAckUrl(baseUrl)
        val payload = buildAckPayload(code, ackBy)
        val response = postJson(url, payload, apiKey)
        val ok = response.first
        val message = if (ok) getString(R.string.ack_success) else getString(R.string.ack_failed)
        runOnUiThread {
          statusText.text = message
          Toast.makeText(this, message, Toast.LENGTH_SHORT).show()
        }
      } catch (err: Exception) {
        Log.e("IRPoint", "Ack failed", err)
        runOnUiThread {
          statusText.text = getString(R.string.ack_failed)
          Toast.makeText(this, getString(R.string.ack_failed), Toast.LENGTH_SHORT).show()
        }
      }
    }.start()
  }

  private fun buildAckUrl(baseUrl: String): String {
    val separator = if (baseUrl.contains("?")) "&" else "?"
    return "${baseUrl}${separator}action=ack"
  }

  private fun buildAckPayload(codeOrId: String, ackBy: String): String {
    val safeCode = codeOrId.replace("\"", "\\\"")
    val safeBy = ackBy.replace("\"", "\\\"")
    val isCode = Regex("^\\d{4}$").matches(safeCode)
    return if (safeBy.isEmpty()) {
      if (isCode) "{\"code\":\"$safeCode\"}" else "{\"id\":\"$safeCode\"}"
    } else {
      if (isCode) {
        "{\"code\":\"$safeCode\",\"ackBy\":\"$safeBy\"}"
      } else {
        "{\"id\":\"$safeCode\",\"ackBy\":\"$safeBy\"}"
      }
    }
  }

  private fun postJson(url: String, payload: String, apiKey: String): Pair<Boolean, String> {
    val target = URL(url)
    val conn = (target.openConnection() as HttpURLConnection).apply {
      requestMethod = "POST"
      setRequestProperty("Content-Type", "application/json")
      if (apiKey.isNotEmpty()) {
        setRequestProperty("X-API-KEY", apiKey)
      }
      doOutput = true
    }

    conn.outputStream.use { stream ->
      val bytes = payload.toByteArray(StandardCharsets.UTF_8)
      stream.write(bytes)
    }

    val code = conn.responseCode
    val inputStream = if (code in 200..299) conn.inputStream else conn.errorStream
    val body = inputStream?.let { stream ->
      BufferedReader(InputStreamReader(stream)).use { it.readText() }
    } ?: ""
    val success = code in 200..299 && body.contains("\"success\":true")
    conn.disconnect()
    return Pair(success, body)
  }
}
