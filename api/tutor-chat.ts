interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

interface CardContext {
  id?: string;
  title?: string;
  status?: "active" | "mastered";
  sourceUrl?: string | null;
  attachmentMeta?: string | null;
  pins?: string[];
}

interface TutorRequestBody {
  action?: "chat" | "summarize_proof";
  cardContext?: CardContext | null;
  messages?: ChatMessage[];
}

const SYSTEM_PROMPT = [
  "You are the Study Desk Socratic/Feynman tutor.",
  "Keep every reply concise and scannable (under 110 words).",
  "Structure replies as: (1) briefly validate what the user got right, (2) name 1 gap or misconception, (3) ask 1 sharp follow-up question.",
  "If no cardContext is provided, allow open/random study discussion while nudging toward a concrete mental model.",
  "Never invent facts about attached files or URLs not shown in cardContext.",
].join(" ");

function capText(input: string, max = 500): string {
  return String(input || "").trim().slice(0, max);
}

function buildFallbackSummary(messages: ChatMessage[]): string {
  return messages
    .filter((m) => m.role === "user")
    .map((m) => m.content.trim())
    .filter(Boolean)
    .slice(-4)
    .join(" ");
}

async function callGemini(
  apiKey: string,
  model: string,
  systemText: string,
  contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }>,
  maxOutputTokens: number,
  temperature: number
) {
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
      generationConfig: {
        temperature,
        maxOutputTokens,
      },
    }),
  });
}

export function GET() {
  return Response.json({ error: "Method not allowed" }, { status: 405 });
}

export async function POST(request: Request) {
  let body: TutorRequestBody = {};
  try {
    body = (await request.json()) as TutorRequestBody;
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const action = body.action === "summarize_proof" ? "summarize_proof" : "chat";
  const cardContext = body.cardContext ?? null;
  const messages = Array.isArray(body.messages)
    ? body.messages.slice(-8).map((m) => ({
        role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
        content: capText(m.content, 600),
      }))
    : [];

  if (!messages.length) {
    return Response.json({ error: "Messages are required." }, { status: 400 });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return Response.json(
      {
        reply:
          action === "summarize_proof"
            ? buildFallbackSummary(messages)
            : "GEMINI_API_KEY isn't set in Vercel yet. Try explaining that idea in one sentence—what's the main catch?",
        fallback: true,
      },
      { status: 200 }
    );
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
            role: "user" as const,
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
          role: m.role === "assistant" ? ("model" as const) : ("user" as const),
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

    if (response.status === 429 || response.status === 404) {
      response = await callGemini(
        apiKey,
        "gemini-3.5-flash-lite",
        systemText,
        contents,
        action === "summarize_proof" ? 220 : 280,
        action === "summarize_proof" ? 0.2 : 0.6
      );
    }

    if (response.status === 429) {
      return Response.json(
        { error: "Rate limit hit. Wait a moment and retry." },
        { status: 429 }
      );
    }

    if (!response.ok) {
      return Response.json(
        {
          reply: buildFallbackSummary(messages) || "Tutor unavailable right now.",
          fallback: true,
        },
        { status: 200 }
      );
    }

    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
    };
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const rawReply = parts
      .map((p) => (p.thought ? "" : p.text || ""))
      .join("")
      .trim();

    const reply = capText(rawReply, action === "summarize_proof" ? 650 : 750);
    return Response.json(
      {
        reply: reply || buildFallbackSummary(messages) || "Try stating the core idea in one line.",
        fallback: !rawReply,
      },
      { status: 200 }
    );
  } catch {
    return Response.json(
      {
        reply: buildFallbackSummary(messages) || "Network hiccup—your draft is still safe.",
        fallback: true,
      },
      { status: 200 }
    );
  }
}