# Nexus AI — Controlled Beta Test Plan

Execute with non-sensitive, synthetic test data only.

| # | Scenario | Steps | Expected Result |
| --- | --- | --- | --- |
| 1 | Authentication | Sign in via email OTP; reload the page; sign out; sign back in. | OTP arrives via email; session restores on reload; sign-out clears session cleanly. |
| 2 | Normal chat & streaming | Send `"Explain REST APIs in two short sentences."` | Response streams progressively; AI Orb transitions `IDLE → THINKING → RESPONDING → IDLE`. |
| 3 | Conversation persistence | Refresh the browser after a reply finishes. | Conversation and assistant reply reappear unchanged with no duplicates. |
| 4 | Memory | Open **Memory**, add a harmless preference, ask about it in a new chat, then delete it. | Assistant recalls it; deletion removes it permanently. |
| 5 | Document RAG (found & absent) | Upload a synthetic `.txt` doc; ask a question answered in the doc, then ask an unrelated absent fact. | Grounded answer includes citation; absent fact returns the honest fallback message. |
| 6 | Image understanding | Upload a harmless PNG/JPEG image and ask what is inside. | Image uploads, preview renders, Gemini describes it accurately, reload recovers preview. |
| 7 | Voice transcription | Grant mic permission, speak one short sentence, inspect composer. | Accurate transcript appears in composer, is editable, and does **not** auto-send. |
| 8 | Error recovery | Try uploading an unsupported file type (e.g., `.exe` renamed or oversized file). | Clean, readable error message; app stays usable without raw stack traces. |
| 9 | Mobile responsiveness | Open on a phone viewport (~390px wide). | No horizontal overflow; sidebar collapses cleanly; composer stays usable. |
| 10 | Privacy & deletion | Delete the test conversation, document, memory, and image. | Removed from UI and not shown after page refresh. |
