# ANTEMA AI — Crimson Intelligence

A runnable personal assistant and memory-vault starter built with Node.js and plain HTML/CSS/JavaScript. The UI follows the supplied dark-red design system.

## What works now

- Responsive desktop and mobile interface.
- Local JSON-backed memory vault (create, search, filter, edit, delete).
- Export and import records as JSON.
- Voice-to-text capture in supported browsers (Web Speech API; microphone permission required).
- Live clock and session activity feed.
- Intelligence chat endpoint:
  - Local mode works without an API key and explains the current capabilities.
  - Live OpenAI responses are enabled after configuring `OPENAI_API_KEY`.
- Server health/configuration status.

## Requirements

- Node.js 18.17 or newer.
- A modern browser. Chrome desktop is recommended for voice recognition.
- Internet connection only for Google Fonts, Lucide icons CDN and OpenAI API.

## Run on Windows (PowerShell)

1. Extract the ZIP.
2. Open PowerShell in the extracted `ANTEMA-AI` folder.
3. Run:

```powershell
node --version
npm start
```

4. Open http://localhost:3000

No npm packages are required; the server uses Node.js built-in modules.

## Enable live AI

1. Copy `.env.example` to `.env`.
2. Open `.env` and set:

```env
OPENAI_API_KEY=your_api_key_here
OPENAI_MODEL=gpt-4.1-mini
PORT=3000
```

3. Stop the server with `Ctrl+C`, then run `npm start` again.
4. Open Intelligence in ANTEMA and send a message.

The key is read by the Node server and is never sent to browser JavaScript. API usage may incur charges according to your OpenAI account and model pricing.

## Data location

Records are stored in `data/records.json`, created automatically after the first server run. Back up this file or use Settings → Export records.

## Important security notes

This first release is designed for local use on your own computer. It does not include user authentication, encryption at rest, cloud sync, multi-user access, or production deployment hardening. Do not expose it to the public internet or place sensitive records on a shared machine until authentication and access controls are implemented.

## Project structure

```text
ANTEMA-AI/
├── public/
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── data/                 # created automatically
├── .env.example
├── .gitignore
├── package.json
├── server.js
└── README.md
```

## Current limitations

- This is not yet an always-on autonomous monitoring agent.
- It does not connect to email, calendar, social media, bank accounts, or other external services.
- Voice recognition is browser-provided speech-to-text, not a custom voice model.
- Local mode does not simulate an AI answer; it honestly reports that a live AI key is needed.
- No automated background schedule is configured.
