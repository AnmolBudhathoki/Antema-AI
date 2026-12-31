const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, "public");
const DATA_DIR = path.join(ROOT, "data");
const DATA_FILE = path.join(DATA_DIR, "records.json");
const PORT = Number(process.env.PORT || 3000);

function loadEnv() {
  const envPath = path.join(ROOT, ".env");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const i = trimmed.indexOf("=");
    if (i < 0) continue;
    const key = trimmed.slice(0, i).trim();
    const value = trimmed.slice(i + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) process.env[key] = value;
  }
}
loadEnv();

function ensureStore() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, "[]", "utf8");
}
function readRecords() {
  ensureStore();
  try {
    const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}
function writeRecords(records) {
  ensureStore();
  fs.writeFileSync(DATA_FILE, JSON.stringify(records, null, 2), "utf8");
}
function send(res, status, data, type = "application/json; charset=utf-8") {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(type.startsWith("application/json") ? JSON.stringify(data) : data);
}
function body(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", chunk => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        reject(new Error("Request too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch { reject(new Error("Invalid JSON")); }
    });
    req.on("error", reject);
  });
}
function safeText(value, max = 12000) {
  return String(value ?? "").trim().slice(0, max);
}
function sendFile(res, file) {
  const ext = path.extname(file).toLowerCase();
  const types = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml"
  };
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, { error: "Not found" });
    send(res, 200, data, types[ext] || "application/octet-stream");
  });
}

async function askAI(message, records) {
  const memoryContext = records.slice(0, 30).map(r =>
    `- [${r.category}] ${r.title}: ${r.content}`
  ).join("\n");

  const host = (process.env.OLLAMA_HOST || "http://127.0.0.1:11434").replace(/\/$/, "");
  const model = process.env.OLLAMA_MODEL || "qwen2.5:3b";

  let response;

  try {
    response = await fetch(`${host}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(120000),
      body: JSON.stringify({
        model,
        stream: false,
        messages: [
          {
            role: "system",
            content: "You are ANTEMA, a reliable personal AI assistant. Help the user manage daily work, learn skills, and organize projects. Use saved records when relevant. Never claim to have performed actions you have not actually performed. Be clear about uncertainty."
          },
          {
            role: "user",
            content: `Saved records:\n${memoryContext || "(No saved records yet)"}\n\nUser request:\n${safeText(message, 8000)}`
          }
        ],
        options: {
          temperature: 0.7
        }
      })
    });
  } catch (error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      throw new Error("Ollama took too long to respond. Please try again.");
    }
    throw new Error("Cannot connect to Ollama. Make sure Ollama is running on this computer.");
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || `Ollama request failed (${response.status}).`);
  }

  const answer = data.message?.content?.trim();

  return {
    mode: "ollama",
    model,
    answer: answer || "I couldn't generate a response. Please try again."
  };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  try {
    if (req.method === "GET" && url.pathname === "/api/health") {
      return send(res, 200, {
        ok: true,
        app: "ANTEMA AI",
        aiConfigured: true,
        aiProvider: "ollama",
        records: readRecords().length
      });
    }

    if (url.pathname === "/api/records" && req.method === "GET") {
      const q = safeText(url.searchParams.get("q"), 300).toLowerCase();
      const category = safeText(url.searchParams.get("category"), 50);
      let records = readRecords();
      if (q) records = records.filter(r =>
        `${r.title} ${r.content} ${r.category}`.toLowerCase().includes(q)
      );
      if (category && category !== "All") records = records.filter(r => r.category === category);
      return send(res, 200, records);
    }

    if (url.pathname === "/api/records" && req.method === "POST") {
      const data = await body(req);
      const title = safeText(data.title, 120);
      const content = safeText(data.content, 12000);
      const category = safeText(data.category || "Personal", 40);
      if (!title || !content) return send(res, 400, { error: "Title and content are required." });
      const records = readRecords();
      const record = {
        id: require("crypto").randomUUID(),
        title, content, category,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      records.unshift(record);
      writeRecords(records);
      return send(res, 201, record);
    }

    const recordMatch = url.pathname.match(/^\/api\/records\/([a-f0-9-]+)$/i);
    if (recordMatch && req.method === "PUT") {
      const data = await body(req);
      const records = readRecords();
      const index = records.findIndex(r => r.id === recordMatch[1]);
      if (index < 0) return send(res, 404, { error: "Record not found." });
      const title = safeText(data.title, 120);
      const content = safeText(data.content, 12000);
      if (!title || !content) return send(res, 400, { error: "Title and content are required." });
      records[index] = {
        ...records[index], title, content,
        category: safeText(data.category || records[index].category, 40),
        updatedAt: new Date().toISOString()
      };
      writeRecords(records);
      return send(res, 200, records[index]);
    }
    if (recordMatch && req.method === "DELETE") {
      const records = readRecords();
      const next = records.filter(r => r.id !== recordMatch[1]);
      if (next.length === records.length) return send(res, 404, { error: "Record not found." });
      writeRecords(next);
      return send(res, 200, { ok: true });
    }

    if (url.pathname === "/api/ai" && req.method === "POST") {
      const data = await body(req);
      const message = safeText(data.message, 8000);
      if (!message) return send(res, 400, { error: "Please enter a message." });
      try {
        return send(res, 200, await askAI(message, readRecords()));
      } catch (error) {
        return send(res, 502, { error: error.message || "AI service unavailable." });
      }
    }

    if (req.method === "GET") {
      let pathname = decodeURIComponent(url.pathname);
      if (pathname === "/") pathname = "/index.html";
      const file = path.normalize(path.join(PUBLIC, pathname));
      if (!file.startsWith(PUBLIC)) return send(res, 403, { error: "Forbidden" });
      return sendFile(res, file);
    }
    return send(res, 404, { error: "Route not found." });
  } catch (error) {
    return send(res, 500, { error: error.message || "Internal server error." });
  }
});

server.listen(PORT, () => {
  console.log(`ANTEMA AI running at http://localhost:${PORT}`);
  console.log(`AI mode: Ollama (${process.env.OLLAMA_MODEL || "qwen2.5:3b"})`);
});
