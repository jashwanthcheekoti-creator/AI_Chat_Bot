# Nexus AI — Zero-Cost Feedback Mechanism Proposal *(Design Only — Not Implemented)*

**Target Cost:** ₹0/month  
**Status:** **`APPROVED (Option A)`** — Implemented locally in `src/components/Sidebar/Sidebar.jsx` (not yet committed or deployed).

**Selected Implementation:** Standalone **Feedback** link above the static `Settings` button (`src/components/Sidebar/Sidebar.jsx`) pointing to the public GitHub Issues page (`https://github.com/jashwanthcheekoti-creator/AI_Chat_Bot/issues/new`, `target="_blank" rel="noopener noreferrer"`). Zero DB tables, zero backend endpoints, zero spam risk, ₹0/month.

---

## 1. UI Placement
Add a subtle **"Feedback"** link/button in the Sidebar footer above the currently static `Settings` button (`src/components/Sidebar/Sidebar.jsx:296`, beside `Sign out`). For Option A this is a simple external link (`GitHub Issues` or `mailto:`); for Option B it opens a compact dark-themed modal matching `MemoryModal` and `DocumentsModal`.

## 2. Feedback Categories
- `bug` — Bug / Broken Behavior
- `feature` — Feature Request
- `ux` — UI / UX Issue
- `general` — General Feedback

## 3. Input Fields
- **Category** (required select, default `bug`)
- **Description** (required textarea, `10`–`1,000` characters)
- **Contact email** (optional text input, blank by default; never pre-filled silently)

## 4. Validation Rules
- Trim whitespace; reject descriptions shorter than `10` chars or longer than `1,000` chars.
- Restrict category strictly to the 4 allowlisted enum values.
- Validate optional email format client- and server-side if provided.

## 5. Submission Confirmation
- Show a crisp inline confirmation (`"Thanks — your feedback has been recorded."`) and close/reset the modal.
- Show a sanitized error banner if submission fails; never discard the user's typed text on error.

## 6. Authentication Requirements
- **Option B (in-app):** Require verified Supabase JWT (`require_authenticated_user`) so anonymous bots cannot flood the database.
- **Option A (external-free):** No app auth required (GitHub account for Issues, or email client for `mailto:`).

## 7. Privacy Implications
- Never auto-attach conversation transcripts, uploaded documents, images, JWTs, cookies, or user agent fingerprints.
- Explicitly disclose in the modal that optional email is used solely for follow-up.

## 8. Abuse Prevention
- Reuse existing `SlidingWindowRateLimiter` (e.g., `5` submissions per hour per verified `user_id`).
- Enforce `max_length=1000` on FastAPI Pydantic model and PostgreSQL `CHECK` constraint.

## 9. Storage Requirements
- **Option A (Zero DB changes):** Link directly to GitHub Issues template on `https://github.com/jashwanthcheekoti-creator/AI_Chat_Bot/issues/new` or `mailto:[SUPPORT_EMAIL]`.
- **Option B (Supabase Free PostgreSQL):** Single table `public.user_feedback` (`id`, `user_id`, `category`, `message`, `contact_email`, `created_at`) with RLS: `INSERT` only for `authenticated` (`auth.uid() = user_id`), no `SELECT`/`UPDATE`/`DELETE` for non-owners or `anon`.

## 10. Admin Review Process
- **Option A:** Triage directly in GitHub Issues / email inbox.
- **Option B:** Review periodically inside Supabase Table Editor (zero admin dashboard needed during beta).

## 11. Estimated Operational Cost
- **Option A:** **₹0/month** (zero database rows, zero backend load).
- **Option B:** **₹0/month** (negligible storage inside Supabase Free 500 MB database limit).

## 12. Future Implementation Steps (After Approval)
1. Approve Option A or Option B.
2. *(Option B only)* Author SQL migration, review RLS policies, deploy to Supabase.
3. Add `POST /feedback` + rate limit rule + unit tests in `backend/`.
4. Create `src/components/Feedback/FeedbackModal.jsx` + wire button in Sidebar/App.jsx.
5. Add Vitest tests for validation/confirmation/error states.
