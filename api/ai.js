// Vercel serverless endpoint: POST /api/ai
function send(res, status, payload) {
  res.status(status).setHeader("Cache-Control", "no-store");
  return res.json(payload);
}
module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return send(res, 405, { error: "Method not allowed." });
  }
  const message = String(req.body?.message || "").trim().slice(0, 8000);
  if (!message) return send(res, 400, { error: "Please enter a message." });

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return send(res, 503, {
      error: "ANTEMA AI is not connected yet. Add OPENAI_API_KEY in Vercel → Project Settings → Environment Variables, then redeploy."
    });
  }

  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
        instructions: "You are ANTEMA AI, a concise, thoughtful personal AI assistant. Answer the user's question directly. Be clear about uncertainty. Do not claim to access private memories, files, accounts, or external services unless their contents are provided in the conversation.",
        input: message,
        max_output_tokens: 700
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = data?.error?.message || `OpenAI request failed (${response.status}).`;
      return send(res, 502, { error: detail });
    }
    const answer = (data.output || [])
      .flatMap(item => item.content || [])
      .filter(item => item.type === "output_text")
      .map(item => item.text)
      .join("\n");
    return send(res, 200, { mode: "openai", answer: answer || "I couldn't generate a response. Please try again." });
  } catch (error) {
    return send(res, 502, { error: error.message || "AI service unavailable." });
  }
};
