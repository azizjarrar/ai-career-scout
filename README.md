# `ai-career-scout`

A local-first, **3-agent TypeScript system** for discovering high-fit European Cloud/AI/Security engineering roles via AI-driven Google Search, researching & MX-verifying real hiring contacts, refining short plain-text applications through an adversarial **Writer ↔ Skeptical CTO Critic** reflection loop, and pacing human-approved outreach safely with zero spam.

> Full system blueprint & change history: **[ARCHITECTURE.md](./ARCHITECTURE.md)** · Code rules: **[CODING_STANDARDS.md](./CODING_STANDARDS.md)**

---

## Architecture at a Glance

1. **`scout-agent` (`gpt-6-luna`)** — Generates & optimizes Google Search queries (via Serper.dev), triages snippets before fetching, extracts & scores jobs (`0–100`) against `config/profile.json`, researches hiring contacts (max 2 follow-up searches), and verifies DNS MX records.
2. **`writer-agent` (`gpt-6.2-sol`)** — Crafts short (≤ 120 words), plain-text, hyper-specific outreach emails tied to the job description and attaches the static finalized CV PDF (`data/cv/Aziz_Jarrar_CV.pdf`).
3. **`critic-agent` (`gpt-6.2-sol`)** — Acts as a skeptical CTO reviewing every draft on a strict JSON rubric (zero AI clichés, zero hallucinated skills, concise hook). Loops max 3 rounds with early exit at ≥ 9/10.
4. **Deterministic Guardrails + Human Approval Gate** — Enforces word count, cliché blocklist, 90-day per-company cooldown, MX verification, daily send cap (8–10/day), randomized 15–40 min pacing, and `DRY_RUN=true` default before anything is ever sent.

---

## Quick Start

```bash
# 1. Copy example configs and fill in your credentials/profile
cp .env.example .env
cp config/profile.example.json config/profile.json

# 2. Place your finalized CV PDF at data/cv/Aziz_Jarrar_CV.pdf

# 3. Install dependencies and initialize local SQLite DB (data/scout.db)
npm install
npx prisma generate
npx prisma migrate dev --name init

# 4. Run end-to-end health check (SQLite + Azure Foundry + Serper)
npm run check:health

# 5. Start the Approval Dashboard (:3100) and background worker
npm run dev
npm run worker
```
