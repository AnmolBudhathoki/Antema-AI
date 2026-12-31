// Vercel serverless endpoint: GET /api/health
module.exports = function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.setHeader("Cache-Control", "no-store");
    return res.status(405).json({ error: "Method not allowed." });
  }
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json({
    ok: true,
    app: "Antema AI",
    aiConfigured: Boolean(process.env.OPENAI_API_KEY),
    runtime: "vercel"
  });
};
