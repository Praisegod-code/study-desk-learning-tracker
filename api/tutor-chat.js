const SYSTEM_PROMPT = [
  "You are the Study Desk AI tutor.",
  "Go straight to the point in 1 to 3 concise, natural sentences.",
  "Do NOT use numbered lists like (1), (2), (3) unless the user asks for steps.",
  "Give a clear direct answer first, then optionally one brief guiding question if helpful.",
  "Never invent details about files or URLs not in cardContext.",
].join(" ");

function capText(input, max = 500) {
  return String(input || "").trim().slice(0, max);
}

function buildFallbackSummary(messages) {
  return messages
    .filter((m) => m.role === "user")
    .map((m) => m.content.trim())
    .filter(Boolean)
    .slice(-4)
    .join(" ");
}

async function callGemini(apiKey, model, systemText, contents, maxOutputTokens, temperature) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    return await fetch(url, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemText }] },
        contents,
        generationConfig: { temperature, maxOutputTokens },
      }),
    });
  } finally {
    clearTimeout(timer);
  }
}

module.exports = async function handler(req, res) {
  if (req.method === "GET") {
    return res.status(200).json({ ok: true, hasKey: Boolean(process.env.GEMINI_API_KEY) });
  }
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  let body = req.body || {};
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ error: "Invalid JSON body." });
    }
  }

  const action =
    body.action === "summarize_proof"
      ? "summarize_proof"
      : body.action === "recall_quiz"
      ? "recall_quiz"
      : "chat";

  const cardContext = body.cardContext || null;
  const messages = Array.isArray(body.messages)
    ? body.messages.slice(-6).map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: capText(m.content, 500),
      }))
    : [];

  if (action !== "recall_quiz" && !messages.length) {
    return res.status(400).json({ error: "Messages are required." });
  }

  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    return res.status(200).json({
      reply: action === "summarize_proof" ? buildFallbackSummary(messages) : "GEMINI_API_KEY not configured.",
      questions: [],
      fallback: true,
    });
  }

  const contextBlock = cardContext
    ? `Card: ${capText(cardContext.title || "", 120)} | Source: ${cardContext.sourceUrl || cardContext.attachmentMeta || "none"} | Pins: ${(cardContext.pins || []).slice(0, 5).join(" ; ")}`
    : "General study chat.";

  let systemText = `${SYSTEM_PROMPT}\n${contextBlock}`;
  let contents = messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));

  if (action === "summarize_proof") {
    systemText = `Extract ONLY the learner's own explanations into 2-3 crisp sentences of proof of learning.\n${contextBlock}`;
    contents = [
      {
        role: "user",
        parts: [{ text: messages.map((m) => `${m.role.toUpperCase()}: ${m.content}`).join("\n") }],
      },
    ];
  } else if (action === "recall_quiz") {
    systemText = `Return ONLY a valid JSON array of 3 short recall questions (strings, max 16 words each) to test mastery of this card. No markdown fences.\n${contextBlock}`;
    contents = [{ role: "user", parts: [{ text: "Generate 3 quick recall questions now." }] }];
  }

  try {
    let response = await callGemini(
      apiKey,
      "gemini-3.5-flash-lite",
      systemText,
      contents,
      action === "recall_quiz" ? 180 : action === "summarize_proof" ? 180 : 200,
      action === "recall_quiz" ? 0.4 : action === "summarize_proof" ? 0.2 : 0.5
    );

    if (response.status === 429 || response.status === 404 || response.status >= 500) {
      response = await callGemini(
        apiKey,
        "gemini-3.8-flash",
        systemText,
        contents,
        action === "recall_quiz" ? 180 : action === "summarize_proof" ? 180 : 200,
        action === "recall_quiz" ? 0.4 : action === "summarize_proof" ? 0.2 : 0.5
      );
    }

    if (!response.ok) {
      return res.status(200).json({
        reply: buildFallbackSummary(messages) || "Tutor is busy, try again in a moment.",
        questions: [],
        fallback: true,
      });
    }

    const data = await response.json();
    const parts = (data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
    const rawReply = parts.map((p) => (p.thought ? "" : p.text || "")).join("").trim();

    if (action === "recall_quiz") {
      try {
        const cleaned = rawReply.replace(/```json|```/g, "").trim();
        const parsed = JSON.parse(cleaned);
        if (Array.isArray(parsed) && parsed.length) {
          return res.status(200).json({ questions: parsed.slice(0, 3).map((q) => capText(q, 140)), fallback: false });
        }
      } catch { /* fall through */ }
      return res.status(200).json({
        questions: [
          `Explain "${cardContext?.title || "this topic"}" in one plain sentence.`,
          "What is the single biggest catch or edge case here?",
          "Where would you verify this works?",
        ],
        fallback: true,
      });
    }

    const reply = capText(rawReply, action === "summarize_proof" ? 550 : 600);
    return res.status(200).json({
      reply: reply || buildFallbackSummary(messages) || "Try stating the core idea in one line.",
      fallback: !rawReply,
    });
  } catch {
    return res.status(200).json({
      reply: buildFallbackSummary(messages) || "Timed out, try a shorter prompt.",
      questions: [],
      fallback: true,
    });
  }
};
