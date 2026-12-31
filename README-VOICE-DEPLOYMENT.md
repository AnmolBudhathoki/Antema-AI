# Antema AI — Voice + Vercel API update

This patch adds Vercel serverless endpoints for AI chat and health checks, improves speech-recognition error handling, and makes voice requests use the same AI chat flow. AI answers are spoken using the browser's speech synthesis feature.

## Apply the patch

Copy the contents of this ZIP into the root of your existing Antema AI project, preserving the folder structure. It updates `public/app.js` and `public/index.html`, and adds `api/ai.js` and `api/health.js`.

## Required Vercel settings

In Vercel → Project → Settings → General:
- Root Directory: leave blank (the repository root)
- Output Directory: `public`
- Framework Preset: Other
- Build Command: leave empty
- Install Command: leave empty

The `api` folder must be at the repository root, alongside `public`, not inside `public`.

## Configure the AI key

In Vercel → Project → Settings → Environment Variables, add:
- Name: `OPENAI_API_KEY`
- Value: your OpenAI API key
- Environments: Production (also Preview if wanted)

Optional:
- `OPENAI_MODEL` = `gpt-4.1-mini`

Save, then redeploy the latest deployment. Never put the API key in frontend code or commit it to GitHub.

## Brave voice support

Use a current Brave version, HTTPS, and allow microphone permission for the site. If speech recognition is unavailable, open `brave://settings/privacy` and look for Brave's On-device speech recognition setting; availability and wording can vary by Brave version/platform. Try Chrome as a comparison. This app reports the specific browser recognition error rather than silently hiding it.

## Important limitations

- Voice input uses the browser Web Speech API. Browser/platform support and speech service availability vary.
- Spoken replies use browser speech synthesis.
- This patch enables AI chat/voice responses only. It does not migrate the existing JSON memory API to durable Vercel storage. Existing memory CRUD routes still require a persistent database or a running Node server; do not assume cloud memory is working.
- AI requests require an OpenAI API key configured in Vercel.
