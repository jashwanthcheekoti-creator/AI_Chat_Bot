# Nexus AI — Uptime Monitoring & Free-Tier Strategy

**Status:** Recommendation prepared (NOT activated — awaiting owner approval).  
**Target Budget:** **₹0/month** (no credit card, no paid plans).

---

## 1. Free-Tier Resource Constraints

| Provider | Plan | Key Limit | Monitoring Impact |
| --- | --- | --- | --- |
| **Render** | Free Web Service | **750 free instance hrs/month**, 512 MB RAM, sleeps after ~15 min inactivity | 5-min pings keep 1 service awake **~744 hrs/mo** (99.2% of total monthly free quota — leaves only ~6 hrs headroom and breaks if a second Render Free service is added) |
| **Vercel** | Hobby | Personal/non-commercial, generous edge bandwidth | Frontend pings consume negligible quota |
| **Supabase** | Free | 500 MB DB, 1 GB Storage, pauses after 7 days inactivity | App usage resets inactivity timer; do **not** spam DB queries via monitoring |

---

## 2. Options Evaluated

| Strategy | Monthly Cost | Render Hrs Used | Cold-Start Impact | Alerting | Verdict |
| --- | --- | --- | --- | --- | --- |
| **Option 1 — Frontend-only UptimeRobot Free (5 min) + manual backend check** | **₹0** | **~0 extra hrs** *(Render sleeps naturally)* | Users see brief wake-up delay after idle | Automatic email alerts if `nexusaichatbot.xyz` goes down | **Recommended for Controlled Beta** |
| **Option 2 — UptimeRobot Free (5 min) on `/health`** | **₹0** | **~744 / 750 hrs** *(1 service max)* | Eliminates cold starts | Automatic email alerts for backend outages | Viable **only** while running exactly 1 Render Free service |
| **Option 3 — Manual health checks only** | **₹0** | **0 extra hrs** | Normal cold starts | None (reactive only) | Acceptable fallback only if owner declines external accounts |
| **Option 4 — Better Stack Free (3 min) on `/health`** | **₹0** | **~744 / 750 hrs** | Eliminates cold starts | Email/Slack alerts | Unnecessary frequency for beta; tighter quota risk if >1 service |

---

## 3. Recommended Strategy (Controlled Beta Default)

**Choose Option 1** for maximum free-tier safety and zero quota-exhaustion risk:
- Monitor **`https://nexusaichatbot.xyz`** (HTTPS `GET`, expected `200`) every **5 minutes** with **UptimeRobot Free** (50 monitors free, 90-day logs, email alerts, no credit card).
- Do **not** aggressively ping Render `/health` 24/7 unless you explicitly want to consume ~744/750 free hours/month to prevent cold starts (safe for a single Render Free service, risky if you later add another).
- Run a quick manual backend check (`GET https://nexus-ai-backend-ddn2.onrender.com/health` → expect `200` + `X-Request-ID`) during beta check-ins or when a tester reports an issue.
- Re-evaluate Option 2 only if beta testers report cold-start delays as a top complaint.

---

## 4. Owner Setup Steps (Not Executed — Requires Owner Approval)

1. Create a free account at `https://uptimerobot.com` (select Free plan, no card).
2. Add Monitor:
   - **Type:** `HTTP(s)`
   - **Friendly Name:** `Nexus AI Frontend`
   - **URL:** `https://nexusaichatbot.xyz`
   - **Monitoring Interval:** `5 minutes`
   - **Expected Status:** `200`
3. Enable email alert notifications to the owner inbox.
4. *(Optional, only if choosing Option 2)* Add a second monitor for `https://nexus-ai-backend-ddn2.onrender.com/health` (`GET`, `200`, `5 minutes`). Remember this keeps Render awake ~744/750 free hrs/mo.

---

## 5. Limitations
- Frontend-only monitoring detects Vercel/DNS/SSL outages immediately, but does **not** proactively detect a Render-only outage until a tester or manual check hits `/health`.
- Free-tier plans carry no SLA; uptime monitoring provides visibility, not guaranteed availability.
