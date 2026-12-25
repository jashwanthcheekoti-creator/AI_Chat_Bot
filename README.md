# Nexus AI

Nexus AI is a full-stack multimodal AI chat workspace powered by React, FastAPI, Google Gemini, Tavily web search, and Supabase. It combines real-time Server-Sent Events (SSE) streaming, an interactive Three.js AI Orb, cross-conversation memory, Retrieval-Augmented Generation (RAG) over uploaded documents, image understanding, and ephemeral voice-to-text transcription.

> **Production Deployment:** [https://nexusaichatbot.xyz](https://nexusaichatbot.xyz) (hosted on a ₹0/month free-tier stack)

---

## Features

- **Streaming AI Chat (SSE):** Token-by-token responses with client disconnect handling, cancellation, regeneration, message editing, and a bounded producer-consumer backend bridge.
- **Interactive Three.js AI Orb:** Custom WebGL orb reflecting `IDLE`, `THINKING`, and `RESPONDING` states with shaders and particle effects.
- **Authentication:** Passwordless email OTP sign-in and session restoration via Supabase Auth.
- **Long-Term Memory:** Create, list, update, delete, and retrieve user memories across conversations.
- **Document Intelligence & RAG:** Upload `PDF`, `TXT`, `MD`, `CSV`, and `JSON` documents with extraction, chunking, full-text retrieval, and inline document citations.
- **Image Intelligence (Gemini Vision):** Upload up to 4 images per message (`JPEG`, `PNG`, static `WEBP`, max 5 MB each), validated and resized to `1536px` max with Pillow, stored in a private Supabase Storage bucket with 300-second signed URLs.
- **Ephemeral Voice Input & Browser TTS:** Record speech in the browser, transcribe via Gemini on `POST /audio/transcribe` (no audio persisted to Supabase), review/edit before sending, and listen to responses using native `SpeechSynthesis`.
- **Agent Tool Calling:** Manual Gemini function-calling loop supporting calculator, current date/time, Tavily web search, and document search.
- **Security Hardening:** Caller-JWT Supabase authentication, strict PostgreSQL RLS and private Storage policies, CORS allowlist validation, sliding-window rate limiting, sanitized `502`/`503` errors, fail-closed API docs (`ENABLE_API_DOCS=false`), and request correlation IDs.

---

## Architecture Overview

| Layer | Technology | Hosting (Production) |
| --- | --- | --- |
| **Frontend** | React 19, Vite 8, Tailwind CSS 4, Three.js, `@react-three/fiber`, `react-markdown` | Vercel Hobby (Free) |
| **Backend** | Python, FastAPI, Uvicorn, `google-genai`, Pillow, `pypdf`, `requests` | Render Free Docker (512 MB RAM) |
| **Database & Auth** | Supabase PostgreSQL (RLS), Supabase Auth (email OTP), Full-Text Search RPCs | Supabase Free |
| **Private File Storage** | Supabase Storage bucket (`user-media`, private, signed URLs with 300s TTL) | Supabase Free |
| **Email (OTP SMTP)** | Resend custom SMTP | Resend Free |
| **Web Search Tool** | Tavily API | Tavily Free |

---

## Folder Structure

```text
.
├── backend/
│   ├── main.py                  # FastAPI app, routes, SSE bridge, CORS, security
│   ├── agent_loop.py            # Manual Gemini multi-round function-calling loop
│   ├── auth.py                  # Supabase JWT verification
│   ├── context_assembly.py      # System instruction + memory/summary/retrieval assembly
│   ├── context_manager.py       # Token-aware rolling context window
│   ├── document_service.py      # PDF/TXT/MD/CSV/JSON validation & chunking
│   ├── document_store.py        # Caller-JWT PostgREST document & chunk storage
│   ├── media/
│   │   ├── images.py            # Pillow validation, resizing, metadata strip, semaphore
│   │   └── audio.py             # Ephemeral audio MIME/signature validation
│   ├── media_service.py         # Image upload/delete orchestration
│   ├── media_store.py           # Supabase Storage & media_assets client
│   ├── rate_limit.py            # Sliding-window per-user rate limiter
│   ├── tools/                   # Calculator, datetime, web_search, search_documents
│   ├── Dockerfile               # Non-root production container
│   ├── requirements.txt
│   ├── .env.example
│   └── test_*.py                # Backend unit & integration test suites
├── public/
│   └── _headers                 # Cloudflare Pages security/cache headers
├── src/
│   ├── components/
│   │   ├── AIOrb/               # Three.js WebGL AI Orb & shaders
│   │   ├── Auth/                # Email OTP sign-in screen
│   │   ├── ChatArea/            # Message list, lazy Markdown, MessageImages
│   │   ├── Documents/           # Documents modal
│   │   ├── Memory/              # Memory modal
│   │   ├── MessageInput/        # Composer, document/image/voice controls
│   │   └── Sidebar/             # Conversation list & navigation
│   ├── hooks/                   # useMediaAttachments, useVoiceRecorder, useSpeechSynthesis
│   ├── lib/                     # config, supabase, database, documents, media, audio
│   └── App.jsx                  # Main workspace orchestration
├── supabase/migrations/         # PostgreSQL schema, RLS, and Storage policies
├── docker-compose.yml           # Local full-stack Docker Compose setup
├── Dockerfile                   # Frontend Nginx production image
├── nginx.conf                   # Reverse proxy & SSE buffering configuration
├── vercel.json                  # Vercel headers, caching, and SPA rewrites
├── .env.example
└── vite.config.js
```

---

## Prerequisites

- **Node.js** 20+ and **npm**
- **Python** 3.12+ (virtual environment recommended)
- **Supabase** project with migrations from `supabase/migrations/` applied
- **Google Gemini API key**
- *(Optional)* **Tavily API key** for web search

---

## Local Development Setup

### 1. Environment variables

Copy both example files and fill in your **local** values (never commit `.env` files):

```bash
cp .env.example .env
cp backend/.env.example backend/.env
```

**Frontend (`.env`):**
| Variable | Purpose | Default / Example |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Supabase project URL | `https://your-project-ref.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | Supabase anon/publishable key (**never** `service_role`) | `your_anon_key` |
| `VITE_API_BASE_URL` | FastAPI backend base URL | `http://localhost:8000` |

**Backend (`backend/.env`):**
| Variable | Purpose | Default / Example |
| --- | --- | --- |
| `GEMINI_API_KEY` | Google Gemini API key | *(required)* |
| `GEMINI_MODEL` | Gemini model identifier | `gemini-3.5-flash-lite` |
| `SUPABASE_URL` | Supabase project URL | *(required)* |
| `SUPABASE_ANON_KEY` | Supabase anon/publishable key (**never** `service_role`) | *(required)* |
| `TAVILY_API_KEY` | Tavily web search key | *(optional)* |
| `CORS_ALLOW_ORIGINS` | Comma-separated allowed origins (no wildcards) | `http://localhost:5173` |
| `ENABLE_API_DOCS` | Enable `/docs`, `/redoc`, `/openapi.json` | `false` |

### 2. Frontend

```bash
npm install
npm run dev       # Vite dev server at http://localhost:5173
npm run lint      # ESLint
npm run build     # Production build into dist/
npm run test      # Vitest frontend unit tests
```

### 3. Backend

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate  |  macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

### 4. Docker Compose (optional local stack)

```bash
docker compose up --build
```

Frontend runs at `http://127.0.0.1:5173` (proxying `/api/` through Nginx to the internal backend on port `8000`).

---

## Testing

### Backend
Run all unit/integration suites from `backend/` using the active virtualenv Python:

```bash
python test_agent_loop.py
python test_audio.py
python test_batch1_hardening.py
python test_context_window.py
python test_document_api.py
python test_document_search.py
python test_documents.py
python test_media_api.py
python test_media_images.py
python test_multimodal_agent.py
python test_phase9.py
python test_rate_limit.py
python test_sse_concurrency.py
python test_web_search.py
```

### Frontend

```bash
npm run lint
npm run test
npm run build
```

---

## Production Deployment Architecture

- **Frontend (Vercel Hobby):** Built with `npm run build` → `dist/`, configured via `vercel.json` (security headers, long-lived immutable asset caching, non-cached `index.html`, SPA rewrites).
- **Backend (Render Free Docker):** Built from `backend/Dockerfile`, non-root user, single Uvicorn worker, health check at `/health`, `ENABLE_API_DOCS=false`.
- **Database / Auth / Storage (Supabase Free):** Caller-JWT PostgREST & Storage access protected by PostgreSQL Row Level Security (RLS).
- **CORS:** Strictly allowlisted via `CORS_ALLOW_ORIGINS` (production apex + Vercel fallback).

---

## Security Considerations

- **No `service_role` key** is ever placed in the frontend or backend runtime.
- All user data access runs under the authenticated caller's verified Supabase JWT and PostgreSQL RLS policies.
- Private `user-media` Storage objects are accessed exclusively via short-lived signed URLs (300s TTL).
- Voice transcription is strictly **ephemeral** — audio is never written to Supabase tables or Storage.
- Unexpected upstream/storage errors return sanitized `502`/`503` responses with safe server-side logs.
- Swagger/ReDoc/OpenAPI routes are disabled in production by default (`ENABLE_API_DOCS=false`).
- Incoming `X-Request-ID` headers are validated or replaced with a generated UUIDv4 for log correlation without logging raw payloads or tokens.

---

## Known Limitations & Free-Tier Constraints

- **Render Free (0.1 CPU / 512 MB RAM):** Spins down after inactivity; the first request after idle may take ~50+ seconds (a subtle `"Waking up Nexus AI..."` hint appears after 5 seconds).
- **Process-local rate limiting:** In-memory sliding-window limiter resets on container restart and assumes a single worker.
- **Synchronous socket cancellation:** Python daemon worker threads exit cooperatively after client disconnect, but an already-blocked synchronous socket read completes or times out before the thread exits.
- **Supabase Free:** No Point-in-Time Recovery (PITR) backups.
- **Vercel Hobby:** Restricted to **personal, non-commercial** projects. Commercial deployment requires upgrading or migrating to a commercially licensed hosting tier.
- **AI Orb `THREE.Clock` warning:** Known upstream deprecation warning from `@react-three/fiber` internals; non-breaking.
