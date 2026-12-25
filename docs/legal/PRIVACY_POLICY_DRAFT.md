# Privacy Policy — Nexus AI *(DRAFT — Requires Owner Legal Review)*

> **Notice:** This is an initial draft prepared for owner review. It does not constitute legal advice and must be reviewed and completed with real contact/entity details before public publication.

**Effective Date:** `[DATE]`  
**Service Operator:** `[LEGAL_ENTITY_OR_OWNER_NAME]`  
**Contact Email:** `[SUPPORT_EMAIL]`  
**Website:** `https://nexusaichatbot.xyz`

## 1. Information We Process
- **Account & Authentication Data:** Email address used for passwordless OTP sign-in via Supabase Auth.
- **Conversations & Messages:** Prompts and AI responses stored in PostgreSQL (Supabase) scoped to your user account via Row Level Security (RLS).
- **Memories:** Optional user-saved facts/preferences stored to personalize responses across conversations.
- **Uploaded Documents:** `PDF`, `TXT`, `MD`, `CSV`, and `JSON` files parsed and chunked for document-grounded answers (RAG).
- **Uploaded Images:** `JPEG`, `PNG`, and static `WEBP` images processed with Pillow (EXIF/metadata stripped, resized to max 1536px) and stored in private Supabase Storage (`user-media`) accessed via short-lived signed URLs (300s TTL).
- **Voice Audio (Ephemeral):** Audio recorded for speech-to-text is sent to the backend for Gemini transcription and **immediately discarded** — audio files are not persisted to database tables or Storage.

## 2. Third-Party Processors
To deliver features, Nexus AI transmits only necessary request data to:
- **Supabase** (authentication, database, private Storage)
- **Google Gemini API** (AI response generation, Vision, ephemeral audio transcription)
- **Tavily** (optional web search queries when invoked by the assistant)
- **Resend** (transactional OTP sign-in emails)
- **Vercel / Render** (frontend & backend hosting infrastructure)

## 3. Data Retention & Deletion
- You may delete individual conversations, memories, documents, and images through the application interface at any time.
- Deleting a document removes its associated chunks; deleting an image removes both its metadata record and Storage object.
- To request full account deletion, contact `[SUPPORT_EMAIL]`.

## 4. Security
All user-owned records are isolated using authenticated Supabase JWT verification and PostgreSQL Row Level Security (RLS). Access keys and secrets are never exposed to the browser.

## 5. Jurisdiction & Updates
`[JURISDICTION / GOVERNING_LAW_PLACEHOLDER]`
