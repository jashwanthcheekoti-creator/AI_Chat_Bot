# Nexus AI — Controlled Beta Onboarding Guide

Welcome to the **Nexus AI** controlled beta (`https://nexusaichatbot.xyz`).

## What Nexus AI Does
Nexus AI is a personal AI chat assistant powered by Google Gemini with:
- Streaming chat with an interactive Three.js AI Orb
- Persistent conversation history & optional cross-chat Memory
- Document Q&A (`PDF`, `TXT`, `MD`, `CSV`, `JSON`) with citations
- Image understanding (`JPEG`, `PNG`, static `WEBP`)
- Ephemeral voice-to-text input

## Getting Started
1. Visit **`https://nexusaichatbot.xyz`**.
2. Enter your email address to receive a 6-digit passwordless sign-in code (OTP).
3. Enter the code to sign in — no password required.
4. Click **+ New Chat** to start a conversation.

## Using Key Features
- **Documents:** Click **Documents** in the sidebar to upload `PDF` (≤10 MB, ≤100 pages) or `TXT`/`MD`/`CSV`/`JSON` (≤2 MB). Only extracted text chunks are stored. If a fact is not in your document, Nexus AI will tell you instead of guessing.
- **Images:** Use the image button in the composer (≤5 MB, up to 4 per message). Images are stored privately and viewable only via your signed-in account.
- **Voice:** Click the microphone icon to record a short phrase (≤5 MB; WAV ≤120 s). Your transcript appears in the composer for review before you send — audio is not stored.
- **Memory:** Click **Memory** in the sidebar to view, edit, or delete saved facts.

## Known Beta Limitations
- **Cold starts:** Because the backend runs on Render Free, the first request after inactivity may take a few extra seconds to wake up.
- **Rate limits:** Per-user limits apply (`20` chats/min, `15` image uploads/min, `10` document uploads/min, `12` voice transcriptions/min).
- **AI accuracy:** Responses can occasionally be inaccurate. Always verify critical information independently.
- **Service availability:** Free-tier hosting carries no uptime SLA.

## Privacy & Reporting Problems
- Please **do not upload confidential, medical, financial, or sensitive personal files** during beta.
- You can delete your own conversations, memories, documents, and images inside the app at any time.
- Click **Feedback** in the left sidebar (opens GitHub Issues) to report bugs or share suggestions, or email **`[SUPPORT_EMAIL]`**. Never include passwords, OTPs, tokens, or private data in feedback reports.
