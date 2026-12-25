# Nexus AI — Final Owner Action Checklist

**Production Commit:** `ec36a993e7282f5a94b37cec0e8aa144b144852e`  
**Budget:** **₹0/month**  
**Purpose:** Only genuinely outstanding business, legal, and production owner decisions. All safe engineering, verification, and documentation work is complete.

---

### 1. Domain Contact Verification Status (`nexusaichatbot.xyz`)
- **Why it matters:** ICANN/registrar contact verification failure can temporarily suspend a domain even if it currently shows `Active`.
- **Current status:** **`UNCONFIRMED`** — Domain is `Active`, expires `24 December 2027`. Owner checked My Details, Manage Contacts (add-contact form), and Security Settings (password management); no separate verification status indicator was found there.
- **Recommended decision:** Check your email inbox (including spam) for any Gen.xyz / registrar verification message. Contact Gen.xyz support **only** if a pending verification notice or email is found.
- **Exact owner action:** Search inbox for `Gen.xyz` or `nexusaichatbot.xyz`; complete verification if an official email requests it. Do **not** modify DNS, nameservers, or registrant details.
- **Risk if postponed:** Low-to-moderate — possible domain suspension if an unanswered verification notice expires.

---

### 2. Privacy Policy & Terms of Service Review
- **Why it matters:** Public users must have accurate disclosures covering email OTP auth, Gemini processing, private image Storage (original bytes stored; EXIF stripped before Gemini), Tavily search, Resend email, and free-tier limits.
- **Current status:** **`OWNER APPROVAL REQUIRED`** — Both drafts are technically aligned at `ec36a99` and remain marked **DRAFT** in `docs/legal/`.
- **Recommended decision:** Fill placeholders, verify comfort with wording, and approve publishing at `/privacy` and `/terms`.
- **Exact owner action:** Replace `[DATE]`, `[LEGAL_ENTITY_OR_OWNER_NAME]`, `[SUPPORT_EMAIL]`, `[RETENTION_PERIOD_POLICY_PLACEHOLDER]`, `[JURISDICTION / GOVERNING_LAW_PLACEHOLDER]`, and `[LIMITATION_OF_LIABILITY_CLAUSE_PLACEHOLDER]`, then review (with legal counsel if desired) before asking to publish/link them from `AuthScreen` and `Sidebar`.
- **Risk if postponed:** Users lack published privacy/terms disclosures and contact channel for deletion requests.

---

### 3. Feedback Architecture Approval
- **Why it matters:** Controlled beta testers need a clear, low-friction way to report bugs and UX issues without sending private data.
- **Current status:** **`PENDING`** — Proposal reviewed in `docs/FEEDBACK_PROPOSAL.md`.
- **Recommended decision:** **Option A (Lightweight — GitHub Issues / `mailto:[SUPPORT_EMAIL]`)** placed as a standalone link above the currently static `Settings` button in `src/components/Sidebar/Sidebar.jsx` (`line 296`).
- **Exact owner action:** Reply approving **Option A** (with your chosen feedback email or GitHub Issues link) or **Option B** (Supabase `user_feedback` table + RLS + rate-limited `POST /feedback`).
- **Risk if postponed:** Testers lack an in-app reporting path (though you can still share the feedback template manually).

---

### 4. Uptime Monitoring Strategy Approval
- **Why it matters:** You want visibility into outages without accidentally exhausting Render Free's `750 hrs/month` instance quota.
- **Current status:** **`OWNER APPROVAL REQUIRED`** — Plan documented in `docs/launch/MONITORING_PLAN.md`. No account created.
- **Recommended decision:** **Option 1 — UptimeRobot Free (5 min) on frontend `https://nexusaichatbot.xyz` + manual `/health` checks** (preserves Render Free sleeping and quota headroom).
- **Exact owner action:** Create a free UptimeRobot account (no card) and add the `https://nexusaichatbot.xyz` HTTP(s) `GET` `200` monitor with email alerts (or explicitly choose Option 2/3).
- **Risk if postponed:** Outages would only be noticed when you or a tester visits the site.

---

### 5. Final Browser Console Verification (CSP Report-Only & UI)
- **Why it matters:** Confirms zero browser-side `Content-Security-Policy-Report-Only` violations and clean rendering on `ec36a99` (cannot be verified without interactive Chrome DevTools).
- **Current status:** **`BLOCKED`** *(Chrome remote debugging inactive: `DevToolsActivePort=False`)*.
- **Recommended decision:** Perform a 2-minute manual DevTools check on `https://nexusaichatbot.xyz`.
- **Exact owner action:** Open `https://nexusaichatbot.xyz` → press `F12` → **Console** → confirm zero red JS errors, zero `Content-Security-Policy-Report-Only` violations, session restores cleanly, existing conversations appear, and 1 WebGL AI Orb renders.
- **Risk if postponed:** Low — CSP is Report-Only (non-blocking), and all HTTP/asset/security checks already passed.

---

### 6. Optional Approval of Mutating Production E2E Tests on `ec36a99`
- **Why it matters:** Live `ec36a99` HTTP/CORS/Request-ID/auth `401` checks passed, and local unit tests passed, but live chat streaming and live absent-fact RAG were intentionally skipped to avoid mutating production data.
- **Current status:** **`NOT TESTED`** *(awaiting approval)*.
- **Recommended decision:** Run one tiny synthetic smoke test on `ec36a99` before inviting external testers:
  1. Chat prompt: `"Reply with OK only."`
  2. Absent-fact RAG: Upload a synthetic `.txt` doc (`"The secret code is ALPHA-123."`) and ask `"What is the CEO's birthday?"`
- **Exact owner action:** Either run both yourself during step 5 above, or explicitly approve running them and deleting the test conversation/doc afterward.
- **Risk if postponed:** Low — both features are covered by local unit tests (`16/16` backend suites) and prior `53dbe43` live checks.

---

### 7. Controlled Beta Invitation Approval
- **Why it matters:** Ensures a small, manageable feedback loop while respecting ₹0/month free-tier limits and Vercel Hobby's personal/non-commercial rule.
- **Current status:** **`NOT STARTED`** — Onboarding guide, test plan, feedback template, and draft announcement are ready in `docs/launch/`.
- **Recommended decision:** Invite **5–10 trusted testers** only after completing Items **1, 2, and 5** above.
- **Exact owner action:** Approve your tester list, customize `[TESTER_NAME]`, `[SUPPORT_EMAIL]`, and `[LEGAL_ENTITY_OR_OWNER_NAME]` in `BETA_LAUNCH_ANNOUNCEMENT.md`, and send invitations manually.
- **Risk if postponed:** None — simply delays beta start until you are ready.
