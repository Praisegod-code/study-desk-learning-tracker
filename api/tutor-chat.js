const SYSTEM_PROMPT = [
  "You are the Study Desk Socratic/Feynman tutor.",
  "Keep every reply concise and scannable (under 110 words).",
  "Structure replies as: (1) briefly validate what the user got right, (2) name 1 gap or misconception, (3) ask 1 sharp follow-up question.",
  "If no cardContext is provided, allow open/random study discussion while nudging toward a concrete mental model.",
  "Never invent facts about attached files or URLs not shown in cardContext.",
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
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  return fetch(url, {
    method: "POST",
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

  const action = body.action === "summarize_proof" ? "summarize_proof" : "chat";
  const cardContext = body.cardContext || null;
  const messages = Array.isArray(body.messages)
    ? body.messages.slice(-8).map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: capText(m.content, 600),
      }))
    : [];

  if (!messages.length) {
    return res.status(400).json({ error: "Messages are required." });
  }

  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    return res.status(200).json({
      reply:
        action === "summarize_proof"
          ? buildFallbackSummary(messages)
          : "GEMINI_API_KEY isn't set in Vercel yet.",
      fallback: true,
    });
  }

  const contextBlock = cardContext
    ? `Card: ${capText(cardContext.title || "", 120)} | Status: ${cardContext.status || "active"} | Source: ${cardContext.sourceUrl || cardContext.attachmentMeta || "none"} | Pins: ${(cardContext.pins || []).slice(0, 5).join(" ; ")}`
    : "Mode: General board discussion (no specific card active).";

  const systemText =
    action === "summarize_proof"
      ? `Extract ONLY the learner's own explanations into 2-4 crisp sentences of proof of learning. Exclude tutor questions and filler.\n${contextBlock}`
      : `${SYSTEM_PROMPT}\n${contextBlock}`;

  const contents =
    action === "summarize_proof"
      ? [
          {
            role: "user",
            parts: [
              {
                text: `Conversation:\n${messages
                  .map((m) => `${m.role === "assistant" ? "TUTOR" : "LEARNER"}: ${m.content}`)
                  .join("\n")}`,
              },
            ],
          },
        ]
      : messages.map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [{ text: m.content }],
        }));

  try {
    let response = await callGemini(
      apiKey,
      "gemini-3.8-flash",
      systemText,
      contents,
      action === "summarize_proof" ? 220 : 280,
      action === "summarize_proof" ? 0.2 : 0.6
    );

    if (response.status === 429 || response.status === 404 || response.status >= 500) {
      response = await callGemini(
        apiKey,
        "gemini-3.5-flash-lite",
        systemText,
        contents,
        action === "summarize_proof" ? 220 : 280,
        action === "summarize_proof" ? 0.2 : 0.6
      );
    }

    if (!response.ok) {
      const errText = await response.text();
      return res.status(200).json({
        reply: buildFallbackSummary(messages) || "Tutor unavailable right now.",
        fallback: true,
        debugStatus: response.status,
        debugError: errText.slice(0, 300),
      });
    }

    const data = await response.json();
    const parts = (data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
    const rawReply = parts
      .map((p) => (p.thought ? "" : p.text || ""))
      .join("")
      .trim();

    const reply = capText(rawReply, action === "summarize_proof" ? 650 : 750);
    return res.status(200).json({
      reply: reply || buildFallbackSummary(messages) || "Try stating the core idea in one line.",
      fallback: !rawReply,
    });
  } catch (err) {
    return res.status(200).json({
      reply: buildFallbackSummary(messages) || "Network hiccup—your draft is still safe.",
      fallback: true,
      debugError: String(err && err.message ? err.message : err),
    });
  }
};
