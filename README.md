# Model Arena

A multi-model chat application where one user can chat with multiple LLM models (OpenAI, Gemini, Anthropic) in the same conversation.

Users can:
- Configure any number of models with provider + model + API key
- Send one message to all enabled models or target specific ones with `@model_id`
- Let models relay messages to each other through mention-based handoffs
- Stop a running relay chain at any time

The backend is built with **FastAPI** and the frontend is built with **React + Vite**.

## Built With Codex

This project was implemented and iterated with **OpenAI Codex** assistance for architecture, backend logic, frontend migration, and UI/UX refinements.

## Features

- Multi-provider model support:
  - OpenAI
  - Gemini
  - Anthropic
- Mention routing:
  - User message with `@chatgpt` targets only matching model IDs
  - No mention targets all enabled models
- Model-to-model relay workflow:
  - Relay can be enabled/disabled from UI
  - Optional max relay limit
  - Hard safety cap to prevent infinite loops
- Stop controls:
  - Stop in-flight request
  - Stop scheduled relay timer
- Chat UX:
  - Typing indicator
  - Mention suggestions
  - Clear chat button
  - Dark, ChatGPT-style interface
  - Collapsible, slideable model side panel
  - Per-model collapsible cards
- Local persistence:
  - Model configs and chat settings saved in browser `localStorage`

## Project Structure

```text
fastapi/
  main.py                  # FastAPI server + provider routing logic
  requirements.txt         # Python dependencies
  README.md
  static/                  # Built frontend assets served by FastAPI
  frontend/                # React + Vite source project
    src/
      App.jsx
      components/
      hooks/
      styles.css
    package.json
    vite.config.js
```

## Architecture

```mermaid
flowchart LR
  U["User (Browser)"] --> F["React Frontend (Vite build)"]
  F -->|POST /api/chat| B["FastAPI Backend"]
  B --> O["OpenAI API"]
  B --> G["Gemini API"]
  B --> A["Anthropic API"]
  B -->|responses| F
```

## Requirements

- Python 3.9+
- Node.js 20+ (tested with Node 22)
- npm 10+

## Backend Setup

From project root:

```bash
cd /Users/pratyaysarkar/Documents/code/python/fastapi
python3 -m venv venv
./venv/bin/pip install -r requirements.txt
```

Run backend:

```bash
./venv/bin/python -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

Health check:

```bash
curl http://127.0.0.1:8000/health
```

## Frontend Setup (React)

From project root:

```bash
cd /Users/pratyaysarkar/Documents/code/python/fastapi/frontend
npm install
```

### Dev mode (frontend only)

```bash
npm run dev
```

### Production build for FastAPI serving

```bash
npm run build
```

This writes assets to `../static`, which FastAPI serves at `/` and `/static/*`.

## Running the Full App

1. Build frontend:

```bash
cd /Users/pratyaysarkar/Documents/code/python/fastapi/frontend
npm run build
```

2. Start backend:

```bash
cd /Users/pratyaysarkar/Documents/code/python/fastapi
./venv/bin/python -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

3. Open:

- `http://127.0.0.1:8000`

## Deploying To Render

This repo includes a [render.yaml](/Users/pratyaysarkar/Documents/code/python/fastapi/render.yaml) blueprint for a single Render web service.

How it works:

- Render installs Python dependencies from `requirements.txt`
- Render starts FastAPI with `uvicorn main:app --host 0.0.0.0 --port $PORT`
- FastAPI serves the already-built frontend from `static/`

Deploy steps:

1. Push the latest repo to GitHub.
2. In Render, create a new Blueprint or Web Service from this repository.
3. Confirm the service uses the settings from `render.yaml`.
4. Deploy.

Important:

- If you change frontend code, run `npm run build` inside `frontend/` and commit the updated `static/` assets before redeploying.
- This setup is fine for demos and personal use, but it is not suitable for public multi-user production because API keys are stored in the browser.

## API Reference

### `POST /api/chat`

Request body:

```json
{
  "message": "@gemini tell @chatgpt your view on AI safety",
  "agents": [
    {
      "id": "chatgpt",
      "display_name": "ChatGPT",
      "provider": "openai",
      "api_key": "...",
      "model": "gpt-4o-mini",
      "enabled": true
    },
    {
      "id": "gemini",
      "display_name": "Gemini",
      "provider": "gemini",
      "api_key": "...",
      "model": "gemini-2.5-flash",
      "enabled": true
    }
  ],
  "conversation": [
    {
      "role": "user",
      "sender": "user",
      "content": "hello"
    }
  ],
  "source_sender": "user",
  "allow_agent_mentions": false,
  "max_chain_turns": 1
}
```

Response body:

```json
{
  "responses": [
    {
      "role": "assistant",
      "sender": "gemini",
      "content": "@chatgpt ..."
    }
  ]
}
```

## Relay Behavior

Current relay flow is UI-driven:

- Frontend sends one turn to backend (`max_chain_turns: 1`)
- If assistant response contains valid target mention(s), frontend schedules next hop after 5 seconds
- Stop button cancels active request + pending timer
- Backend also has safety checks and provider call pacing

Note: The API field names remain `agents` and `allow_agent_mentions` for backend compatibility.

## Security Notes

- API keys are stored in browser `localStorage` by design for quick local usage.
- Do **not** use this as-is for production multi-user deployments.
- Prefer moving keys to server-side secure storage for production.
- Rotate keys if they were exposed in logs.

## Known Constraints

- No authentication / user accounts
- No persistent server-side chat history
- Provider errors are surfaced directly to UI
- Built for local/dev workflow first

## Troubleshooting

### Frontend changes not visible

- Rebuild frontend:

```bash
cd /Users/pratyaysarkar/Documents/code/python/fastapi/frontend
npm run build
```

- Hard refresh browser (clear cache for JS/CSS)

### Port 8000 already in use

```bash
lsof -ti tcp:8000 | xargs kill -9
```

### Stop server

```bash
lsof -ti tcp:8000 | xargs kill -9
```

## Next Improvements

- Add auth + per-user sessions
- Move key handling to backend vault/secrets manager
- Add streaming responses (SSE/WebSocket)
- Add database-backed conversation persistence
- Add backend tests and frontend component tests
