#!/usr/bin/env kotlin

@file:DependsOn("org.json:json:20240303")

import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.nio.charset.StandardCharsets
import java.nio.file.AtomicMoveNotSupportedException
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.Paths
import java.nio.file.StandardCopyOption
import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import kotlin.system.exitProcess

val apiKey = System.getenv("GEMINI_API_KEY")?.trim().orEmpty()
if (apiKey.isBlank()) {
    System.err.println("ERROR: GEMINI_API_KEY environment variable is required.")
    exitProcess(1)
}

val model = System.getenv("GEMINI_MODEL")?.trim().takeUnless { it.isNullOrBlank() } ?: "gemini-helium"
val outputPath: Path = Paths.get(
    System.getenv("UPDATES_OUTPUT_PATH")?.trim().takeUnless { it.isNullOrBlank() }
        ?: "public/latest-updates.json"
)

val generatedAtIso: String = DateTimeFormatter.ISO_INSTANT.format(Instant.now().atOffset(ZoneOffset.UTC))

val systemInstruction = """
You generate concise, high-signal scheduled workspace updates for Meridian, a personal focus, study, and notes web application.
Return strictly valid JSON matching the requested schema with no markdown fences and no extra commentary.
""".trimIndent()

val userPrompt = """
Generate a fresh 6-hour scheduled briefing update for Meridian as of $generatedAtIso (UTC).
Return a single JSON object with these exact keys:
- "headline": string (max 60 characters, crisp briefing title)
- "summary": string (1 to 2 concise sentences summarizing today's focus and study priorities)
- "items": array of exactly 4 objects, each with:
  - "id": string ("upd-1" through "upd-4")
  - "category": string (one of "Focus", "Study", "Chemistry", "Systems")
  - "title": string (short actionable title, max 64 characters)
  - "detail": string (1 to 2 practical sentences, max 190 characters)
  - "tag": string (short 1-2 word uppercase label, e.g. "DEEP WORK", "REVISION", "ACTIVE RECALL", "CADENCE")

Keep every entry concrete, practical, and free of filler or markdown formatting.
""".trimIndent()

fun buildRequestPayload(): String {
    val systemPart = JSONObject().put("text", systemInstruction)
    val userPart = JSONObject().put("text", userPrompt)

    val root = JSONObject()
        .put(
            "system_instruction",
            JSONObject().put("parts", JSONArray().put(systemPart))
        )
        .put(
            "contents",
            JSONArray().put(
                JSONObject()
                    .put("role", "user")
                    .put("parts", JSONArray().put(userPart))
            )
        )
        .put(
            "generationConfig",
            JSONObject().put("responseMimeType", "application/json")
        )

    return root.toString()
}

fun stripMarkdownFences(raw: String): String {
    val trimmed = raw.trim()
    if (!trimmed.startsWith("```")) return trimmed
    val lines = trimmed.lines()
    if (lines.size < 2) return trimmed
    val withoutStart = lines.drop(1)
    val withoutEnd = if (withoutStart.lastOrNull()?.trim() == "```") {
        withoutStart.dropLast(1)
    } else {
        withoutStart
    }
    return withoutEnd.joinToString("\n").trim()
}

fun extractTextFromGeminiResponse(responseBody: String): String {
    val envelope = JSONObject(responseBody)
    val candidates = envelope.optJSONArray("candidates")
        ?: error("Gemini response missing 'candidates' array.")
    if (candidates.length() == 0) {
        error("Gemini response returned zero candidates.")
    }

    val content = candidates.getJSONObject(0).optJSONObject("content")
        ?: error("Gemini candidate missing 'content' object.")
    val parts = content.optJSONArray("parts")
        ?: error("Gemini content missing 'parts' array.")

    val collected = StringBuilder()
    for (i in 0 until parts.length()) {
        val part = parts.optJSONObject(i) ?: continue
        if (part.optBoolean("thought", false)) continue
        val text = part.optString("text", "")
        if (text.isNotEmpty()) {
            collected.append(text)
        }
    }

    val result = stripMarkdownFences(collected.toString())
    if (result.isBlank()) {
        error("Gemini response contained no output text.")
    }
    return result
}

fun normalizeOutput(parsed: JSONObject): JSONObject {
    val headline = parsed.optString("headline", "").trim().ifBlank { "Scheduled Workspace Briefing" }
    val summary = parsed.optString("summary", "").trim().ifBlank {
        "Latest focus priorities, revision checkpoints, and workflow highlights refreshed automatically."
    }

    val rawItems = parsed.optJSONArray("items")
        ?: error("Parsed Gemini JSON missing 'items' array.")
    val normalizedItems = JSONArray()

    for (i in 0 until rawItems.length()) {
        val item = rawItems.optJSONObject(i) ?: continue
        val title = item.optString("title", "").trim()
        val detail = item.optString("detail", "").trim()
        if (title.isBlank() || detail.isBlank()) continue

        val id = item.optString("id", "").trim().ifBlank { "upd-${normalizedItems.length() + 1}" }
        val category = item.optString("category", "").trim().ifBlank { "Focus" }
        val tag = item.optString("tag", "").trim().uppercase().ifBlank { "BRIEFING" }

        normalizedItems.put(
            JSONObject()
                .put("id", id)
                .put("category", category)
                .put("title", title)
                .put("detail", detail)
                .put("tag", tag)
        )
    }

    if (normalizedItems.length() == 0) {
        error("Parsed Gemini JSON contained zero valid update items.")
    }

    return JSONObject()
        .put("generatedAt", generatedAtIso)
        .put("source", "kotlin-gemini-pipeline")
        .put("model", model)
        .put("headline", headline)
        .put("summary", summary)
        .put("items", normalizedItems)
}

fun callGeminiGenerateContent(client: HttpClient, payload: String): String {
    val endpoint = URI.create(
        "https://generativelanguage.googleapis.com/v1beta/models/$model:generateContent"
    )
    val maxAttempts = 3
    var lastError: Exception? = null

    for (attempt in 1..maxAttempts) {
        try {
            val request = HttpRequest.newBuilder()
                .uri(endpoint)
                .timeout(Duration.ofSeconds(45))
                .header("Content-Type", "application/json; charset=utf-8")
                .header("x-goog-api-key", apiKey)
                .header("User-Agent", "meridian-kotlin-updater")
                .POST(HttpRequest.BodyPublishers.ofString(payload, StandardCharsets.UTF_8))
                .build()

            val response = client.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8))
            val status = response.statusCode()

            if (status in 200..299) {
                return response.body()
            }

            val snippet = response.body().take(400)
            val retryable = status == 429 || status >= 500
            if (!retryable || attempt == maxAttempts) {
                error("Gemini API HTTP $status: $snippet")
            }

            val backoffMs = 1500L * attempt
            System.err.println("Attempt $attempt received HTTP $status; retrying in ${backoffMs}ms...")
            Thread.sleep(backoffMs)
        } catch (ex: IOException) {
            lastError = ex
            if (attempt == maxAttempts) break
            val backoffMs = 1500L * attempt
            System.err.println("Attempt $attempt network error (${ex.message}); retrying in ${backoffMs}ms...")
            Thread.sleep(backoffMs)
        }
    }

    throw IllegalStateException("Gemini API request failed after $maxAttempts attempts.", lastError)
}

fun writeJsonAtomically(target: Path, json: JSONObject) {
    val parent = target.toAbsolutePath().parent
    if (parent != null) {
        Files.createDirectories(parent)
    }

    val formatted = json.toString(2) + "\n"
    val tempFile = Files.createTempFile(parent, "latest-updates-", ".tmp")
    try {
        Files.writeString(tempFile, formatted, StandardCharsets.UTF_8)
        try {
            Files.move(
                tempFile,
                target,
                StandardCopyOption.ATOMIC_MOVE,
                StandardCopyOption.REPLACE_EXISTING
            )
        } catch (_: AtomicMoveNotSupportedException) {
            Files.move(tempFile, target, StandardCopyOption.REPLACE_EXISTING)
        }
    } catch (ex: Exception) {
        Files.deleteIfExists(tempFile)
        throw ex
    }
}

try {
    val httpClient = HttpClient.newBuilder()
        .connectTimeout(Duration.ofSeconds(20))
        .build()

    val requestPayload = buildRequestPayload()
    println("Requesting scheduled update from Gemini model '$model'...")
    val rawResponse = callGeminiGenerateContent(httpClient, requestPayload)
    val contentText = extractTextFromGeminiResponse(rawResponse)
    val parsedJson = JSONObject(contentText)
    val finalPayload = normalizeOutput(parsedJson)

    writeJsonAtomically(outputPath, finalPayload)
    println(
        "Updated $outputPath successfully with ${finalPayload.getJSONArray("items").length()} items at $generatedAtIso."
    )
} catch (ex: Exception) {
    System.err.println("ERROR: Failed to generate latest updates: ${ex.message}")
    exitProcess(1)
}
