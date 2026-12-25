# Nexus AI — Launch Decisions Log

**Last Updated:** 2026-12-25  
**Current Production Commit:** `ec36a993e7282f5a94b37cec0e8aa144b144852e`

| ID | Decision Area | Recommendation | Status | Notes / Owner Action |
| --- | --- | --- | --- | --- |
| **D-01** | Domain contact verification (`nexusaichatbot.xyz`) | Check email inbox for any pending Gen.xyz verification notice; contact Gen.xyz support only if found | **UNCONFIRMED** | Domain `Active`, expires `24 Dec 2027`. Owner checked My Details, Manage Contacts (add-contact form), and Security Settings (password management); separate registrant verification badge not shown. Do not modify DNS/nameservers. |
| **D-02** | Privacy Policy & Terms of Service | Review technically aligned drafts in `docs/legal/`, fill placeholders, publish at `/privacy` & `/terms` (linked from `AuthScreen` and `Sidebar` footer) | **PENDING** | Fixed factual EXIF/Storage wording (`media_service.py` stores original bytes in `user-media`, strips EXIF before Gemini). Not published yet. |
| **D-03** | Feedback mechanism | **Option A (GitHub Issues)** — standalone link above static `Settings` button (`Sidebar.jsx`) | **APPROVED (Implemented Locally)** | Implemented in `src/components/Sidebar/Sidebar.jsx` (`target="_blank" rel="noopener noreferrer"`). Zero DB/backend changes. Not yet committed or deployed. |
| **D-04** | Uptime monitoring strategy | **Option 1 — UptimeRobot Free (5 min) on frontend `https://nexusaichatbot.xyz` + manual `/health` checks** | **APPROVED (Owner Setup Pending)** | Exact setup steps ready in `docs/launch/MONITORING_PLAN.md`. Preserves Render Free's 750 hrs/mo headroom. No account created yet. |
| **D-05** | Final live DevTools / auth / streaming / RAG smoke test on `ec36a99` | Open `https://nexusaichatbot.xyz` in Chrome DevTools to verify zero CSP Report-Only violations; approve 1 harmless chat prompt + 1 synthetic TXT doc upload if desired | **PENDING** | Live HTTP/CORS/Request-ID/security checks already passed on `ec36a99`. |
| **D-06** | Controlled beta rollout scope | Invite **5–10 trusted testers** first using `BETA_ONBOARDING.md` and `BETA_FEEDBACK_TEMPLATE.md` | **APPROVED (Not Sent Yet)** | Cohort size approved. Do not announce publicly or send invitations until D-01, D-02, and D-05 are complete. |
| **D-07** | Infrastructure budget | Keep **₹0/month** (Vercel Hobby, Render Free, Supabase Free, Resend Free) | **APPROVED / ACTIVE** | Remember Vercel Hobby is for personal/non-commercial use only. |
