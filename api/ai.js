function send(res, status, payload) {
  res.setHeader("Cache-Control", "no-store");
  return res.status(status).json(payload);
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return send(res, 405, { error: "Method not allowed." });
  }

  const message = String(req.body?.message || "").trim().slice(0, 8000);

  if (!message) {
    return send(res, 400, { error: "Please enter a message." });
  }

  const apiKey = process.env.OPENAI_API_KEY;

  if (!apiKey) {
    return send(res, 503, {
      error: "OPENAI_API_KEY is missing from Vercel environment variables."
    });
  }

  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
        instructions: "You are ANTEMA AI, a concise, thoughtful personal AI assistant. Answer directly, be accurate, and clearly communicate uncertainty. Never claim to access information that was not provided.",
        input: message,
        max_output_tokens: 700
      })
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      const detail = data?.error?.message || `OpenAI request failed (${response.status}).`;
      console.error("ANTEMA OpenAI error:", detail);
      return send(res, 502, { error: detail });
    }

    const answer = (data.output || [])
      .flatMap(item => item.content || [])
      .filter(item => item.type === "output_text")
      .map(item => item.text)
      .join("\n");

    return send(res, 200, {
      mode: "openai",
      answer: answer || "I couldn't generate a response. Please try again."
    });

  } catch (error) {
    console.error("ANTEMA AI runtime error:", error);
    return send(res, 500, {
      error: error.message || "AI service unavailable."
    });
  }
};
