# `ai-career-scout` — System Architecture

> **Living Document Rule:** This file is the single source of truth for the architecture of `ai-career-scout` (`F:\applyjobs`). **Every architectural change—new agent, schema change, tool swap, guardrail tweak, or workflow update—MUST update this file and append an entry to the [Architecture Change Log](#13-architecture-change-log).**

---

## 1. System Overview & Core Principles

`ai-career-scout` is a **local-first, multi-agent Node.js + TypeScript system** that discovers high-fit IT/Cloud/AI/Security job openings via AI-driven Google Search, verifies real hiring contacts, drafts hyper-personalized plain-text outreach emails through a Writer ↔ Critic reflection loop, and sends approved applications with a **single finalized static CV PDF** (`data/cv/Aziz_Jarrar_CV.pdf`) attached.

### Core Engineering & Product Principles
1. **Quality Over Volume:** Target **5–10 ultra-relevant, verified opportunities per day** (never mass-blast spam).
2. **Single-Responsibility Multi-Agent Design:** Clear separation between Discovery/Research (**Agent 1**), Writing (**Agent 2**), and Adversarial Review (**Agent 3**), decoupled through a local **SQLite** database.
3. **Human-in-the-Loop Governance:** No email is ever sent blindly without explicit human review/approval via a password-protected **Next.js Approval Dashboard** (and `DRY_RUN=true` is enabled by default).
4. **Always Use the Finalized Static CV:** Every application attaches the exact human-crafted PDF (`data/cv/Aziz_Jarrar_CV.pdf`)—no AI-generated or dynamically re-compiled PDFs in v1.
5. **Human-Readable, Well-Refactored Code:** One job per file, kebab-case filenames, one-line file header comments, strict TypeScript + Zod schemas at every boundary, adapter interfaces for external services, and core `lib/` completely decoupled from Next.js.
6. **Transparent "Live Proof of Work":** For technical recipients (CTOs, VP Eng, Tech Leads), emails include an honest 1-line P.S. explaining that the user's own AI agent discovered and drafted the outreach (human-approved before sending), linking to this public GitHub repository.
7. **24/7 Self-Hosted Deployment (Azure VM):** Runs on a Linux Azure VM via **PM2 + Caddy + GitHub Actions SSH auto-deploy**, isolated on port `:3100` (`applyjobs-web`) and a dedicated background worker (`applyjobs-worker`).

---

## 2. High-Level Architecture

```mermaid
flowchart TD
    CFG["config/profile.json & settings.json"] --> A1
    DB[("Local SQLite\ndata/scout.db")] <--> A1

    subgraph S1["Agent 1: Scout & Researcher"]
        A1["AI Query Planner"] --> GS["Google Search Tool\n(Serper.dev API)"]
        GS --> TRI["AI Snippet Triage\n(Fast/Cheap LLM)"]
        TRI --> FETCH["Clean Page Fetcher\n(ATS JSON / HTML→Text)"]
        FETCH --> SCORE["AI Extractor & Match Scorer\n(0–100 vs CV Profile)"]
        SCORE -->|"Score < 75 or Dealbreaker"| SKIP["Mark SKIPPED"]
        SCORE -->|"Score >= 75"| CONTACT["AI Contact Researcher\n(Page → Max 2 Searches → Hunter/Apollo)"]
        CONTACT --> MX["DNS MX & Email Verifier"]
        MX -->|"No Verified Email"| MANUAL["Save as MANUAL_APPLY\n(Direct Apply URL)"]
        MX -->|"Verified Email"| QUAL["Save as ENRICHED"]
    end

    QUAL --> DB
    MANUAL --> DB

    subgraph S2["Agent 2 ↔ Agent 3: Reflection Loop (Max 3 Rounds)"]
        DB --> A2["Agent 2: Email Writer\n(Short <=120w Plain-Text + Smart P.S.)"]
        A2 --> A3["Agent 3: Skeptical CTO Critic\n(Strict Rubric + Fact Check vs CV)"]
        A3 -->|"Score < 9/10 & Round < 3\n(Actionable Feedback)"| A2
        A3 -->|"Approved (Score >= 9/10)"| GUARD["Deterministic Code Guardrails\n(Word Count, Clichés, 90d Cooldown, PDF Check)"]
    end

    GUARD --> QUEUE["Human Approval Dashboard\n(Next.js :3100 behind Caddy + Auth)"]
    QUEUE -->|"Approve / Edit"| SEND["Smart Gmail SMTP Sender\n(8–10/day, 15–40m Delays, Attach CV PDF)"]
    QUEUE -->|"Skip / Blacklist"| DB
    SEND --> DB
    SEND --> TRACK["IMAP Reply & Follow-Up Tracker\n(Auto-Detect Replies, 1 Follow-Up at Day 6)"]
    TRACK --> DB
```

---

## 3. Agent Specifications

| Agent Name | Role | Azure Foundry Model | Deployment Tier |
| :--- | :--- | :--- | :--- |
| **`scout-agent`** | Job discovery, snippet triage, JD extraction, match scoring (`0–100`), contact research & MX verification | **`gpt-6-luna`** | Global Standard *(fast/cheap: \$0.10/\$0.50 per 1M)* |
| **`writer-agent`** | Hyper-personalized ≤ 120-word plain-text email drafting + recipient-aware AI P.S. | **`gpt-6.2-sol`** | Global Standard *(strong: \$2.00/\$10.00 per 1M)* |
| **`critic-agent`** | Skeptical CTO adversarial reviewer (strict JSON rubric, fact-check vs `profile.json`, max 3 rounds, early exit ≥ 9/10) | **`gpt-6.2-sol`** | Global Standard *(strong: \$2.00/\$10.00 per 1M)* |
| **`job-qa-agent`** | Interactive Job Q&A assistant with SQLite-persisted multi-turn conversation history, grounded in `profile.json`, optional linked `Job` JD, and custom notes | **`gpt-6.2-sol`** | Global Standard *(strong: \$2.00/\$10.00 per 1M)* |

### Agent 1 — `scout-agent` (Scout & Researcher)
* **Sole Responsibility:** Discover fresh, high-fit job openings, extract clean structured data, score relevance against `config/profile.json`, find and verify a real hiring email, and persist everything in SQLite.
* **Available Tools:**
  * `google_search(query, timeRange)` — via **Serper.dev** (past 24h / past 7d).
  * `fetch_page(url)` — direct JSON extraction for known ATS platforms (Greenhouse, Lever, Ashby, Workable) or clean HTML-to-readable-text extraction.
  * `lookup_contact(domain)` — optional Hunter.io / Apollo.io enrichment.
  * `verify_email(email)` — syntax check + real DNS MX lookup + disposable domain filter.
* **Sub-Steps:**
  1. **Query Planning:** Generates 10–15 targeted Google Search queries using `config/profile.json` and historical `SearchQuery` conversion stats from SQLite.
  2. **Snippet Triage:** Fast/cheap LLM batch-filters search snippets to discard spam aggregators, expired listings, and irrelevant roles *before* fetching pages.
  3. **Extraction & Match Scoring (`0–100`):** Strict Zod JSON extraction of `companyName`, `companyDomain`, `jobTitle`, `location`, `isRemote`, `techStack`, `painPoints`, `directEmails`, `matchScore`, `matchReasons`, and `dealbreakers`.
  4. **Contact Discovery & Verification:**
     * Priority 1: Direct email found on the job page.
     * Priority 2: Up to **2 follow-up `google_search` tool calls** targeting `companyDomain` (`careers@`, `talent@`, CTO/VP Eng/Tech Lead).
     * Priority 3: Enrichment API (`Hunter.io` / `Apollo.io`).
     * Classifies contact as `TECHNICAL` (CTO, VP Eng, Founder, Tech Lead) or `HR` (`careers@`, Recruiter).
     * **Strict Anti-Hallucination Rule:** Agent 1 is forbidden from inventing emails—every email must come verbatim from a tool output and pass DNS MX verification.
     * **No-Email Fallback:** High-scoring jobs (`>= 75`) without a verified email are saved as `MANUAL_APPLY` with the direct application URL so strong opportunities are never lost.

### Agent 2 — `writer-agent` (Personalized Email Writer)
* **Sole Responsibility:** Read an `ENRICHED` job + `Contact` + `config/profile.json` from SQLite and draft a sharp, human-sounding plain-text application email.
* **Writing Rules:**
  * **Plain text only** (no HTML templates, no tracking pixels, max 1–2 links).
  * **Length:** ≤ 120 words body (4–5 crisp sentences).
  * **Structure:** Specific hook from their JD → 1–2 concrete matching facts from `profile.json` (Azure, Bicep, Private Prod Environments, Python, AI Security Agents, `AI-103`/`AZ-104`) → clean call to action referencing the attached CV PDF.
  * **Recipient-Aware P.S.:**
    * Enabled by default for `TECHNICAL` recipients (and toggleable per email for A/B tracking):
      > *"P.S. Full transparency — my personal AI agent discovered this role, scored the match against my Azure/AI Security background, and drafted this note. I personally reviewed and approved it before sending. Architecture & guardrails here if you're curious: `github.com/azizjarrar/ai-career-scout`."*
  * **CV Attachment:** Always attaches `data/cv/Aziz_Jarrar_CV.pdf`.

### Agent 3 — `critic-agent` (Skeptical CTO Critic — Reflection Loop)
* **Sole Responsibility:** Act as a busy, skeptical CTO / Hiring Manager reviewing Agent 2's draft before it reaches the human approval queue.
* **Strict JSON Rubric:**
  1. **Zero AI Clichés:** Instant fail if it contains banned phrases (*"I hope this email finds you well"*, *"delve"*, *"thrilled"*, *"passionate about"*, *"testament"*, *"spearheaded"*).
  2. **Conciseness:** Body must be ≤ 120 words and skimmable in 15 seconds.
  3. **Zero Hallucinated Skills:** Cross-checks every technical claim strictly against `config/profile.json`.
  4. **Specificity:** Must reference at least one concrete detail from the company's JD tied to a real project/skill from the CV.
  5. **Tone Fit:** Peer-to-peer and technical for `TECHNICAL`; clear and forwardable for `HR`.
* **Loop Control:**
  * Returns `{ approved: boolean, score: number (1-10), issues: string[], suggestedFix: string }`.
  * **Early Exit:** Stops immediately once `approved === true` (`score >= 9`).
  * **Hard Cap:** Maximum **3 rounds** (prevents over-polishing and runaway token spend).
  * Every revision round is stored in `AgentReviewRound` in SQLite for full transparency and debugging.

---

## 4. Deterministic Guardrails & Reputation Protection

A non-LLM TypeScript validator runs after Agent 3 and before any email can be queued or sent:
* **Word Count & Cliché Filter:** Hard check (`<= 130` words + regex blocklist of robotic AI clichés).
* **CV File Existence Check:** Confirms `data/cv/Aziz_Jarrar_CV.pdf` exists and is readable.
* **Company Cooldown & Blacklist:** Blocks sending to any `companyDomain` contacted within the last **90 days** or marked `isBlacklisted = true`.
* **Verified Email Required:** Refuses to send if `mxVerified !== true`.
* **Daily Cap & Pacing:** Hard cap of **8–10 emails/day**, spaced randomly (**15–40 minutes** apart), Mon–Fri during business hours.
* **Dry-Run Default:** `DRY_RUN=true` by default—runs the full pipeline and saves previews to SQLite without calling Gmail send until explicitly disabled.
* **FinOps / Token Budgets:** Two-tier LLM routing (cheap/fast model for triage & extraction; strong model for Writer & Critic) + per-run cost/token logging in `RunLog`.

---

## 5. Local Storage & SQLite Data Model

All state is 100% local—zero external database servers required.

### Local Files
* `config/profile.json` *(gitignored)* — Structured CV facts, skills, projects, target titles, target regions, blacklisted domains.
* `config/settings.json` — Daily send cap, minimum match score (`75`), max critic rounds (`3`), cooldown days (`90`), follow-up delay (`6` business days), `dryRun`.
* `data/cv/Aziz_Jarrar_CV.pdf` *(gitignored)* — The finalized CV PDF attached to every application.
* `data/scout.db` *(gitignored)* — Single-file **SQLite** database managed via **Prisma** (or Drizzle ORM).

### SQLite Schema (`data/scout.db`)

```mermaid
erDiagram
    SearchQuery ||--o{ Job : "discovers"
    Company ||--o{ Job : "posts"
    Company ||--o{ Contact : "employs"
    Job ||--o{ Contact : "targets"
    Job ||--o| OutreachEmail : "generates"
    Contact ||--o{ OutreachEmail : "receives"
    OutreachEmail ||--o{ AgentReviewRound : "refined_by"

    SearchQuery {
        int id PK
        string query UNIQUE
        string category
        int timesRun
        int qualifiedFound
        float avgMatchScore
        boolean isActive
        datetime lastRunAt
    }

    Company {
        int id PK
        string domain UNIQUE
        string name
        boolean isBlacklisted
        datetime lastContactedAt
        datetime createdAt
    }

    Job {
        int id PK
        string url UNIQUE
        int companyId FK
        int searchQueryId FK
        string title
        string location
        boolean isRemote
        string rawDescription
        int matchScore
        string matchReasonsJson
        string dealbreakersJson
        string status
        datetime createdAt
    }

    Contact {
        int id PK
        int companyId FK
        int jobId FK
        string name
        string roleTitle
        string email
        string recipientType
        string source
        boolean mxVerified
        datetime createdAt
    }

    OutreachEmail {
        int id PK
        int jobId FK
        int contactId FK
        string subject
        string body
        boolean includedAiPs
        string cvFilePath
        string status
        string gmailMessageId
        string gmailThreadId
        datetime sentAt
        datetime repliedAt
        datetime followUpScheduledFor
        datetime followUpSentAt
    }

    AgentReviewRound {
        int id PK
        int outreachEmailId FK
        int roundNumber
        string writerDraft
        int criticScore
        boolean criticApproved
        string criticFeedbackJson
        datetime createdAt
    }

    RunLog {
        int id PK
        string runType
        int searchCallsUsed
        int llmInputTokens
        int llmOutputTokens
        float estimatedCostUsd
        string summaryJson
        datetime startedAt
        datetime finishedAt
    }

    ChatThread ||--o{ ChatMessage : contains
    Job ||--o{ ChatThread : context_for

    ChatThread {
        int id PK
        string title
        int jobId FK
        string customContext
        datetime createdAt
        datetime updatedAt
    }

    ChatMessage {
        int id PK
        int threadId FK
        string role
        string content
        string model
        int inputTokens
        int outputTokens
        float estimatedCostUsd
        datetime createdAt
    }
```

---

## 6. Crash-Safe State Machine

Every job moves through explicit, idempotent states in SQLite so crashes or restarts never duplicate work or double-send an email:

```mermaid
stateDiagram-v2
    [*] --> DISCOVERED : Agent 1 finds URL
    DISCOVERED --> EXTRACTED : Page fetched & parsed
    EXTRACTED --> SKIPPED : Score < 75 or dealbreaker
    EXTRACTED --> QUALIFIED : Score >= 75
    QUALIFIED --> MANUAL_APPLY : No verified email found
    QUALIFIED --> ENRICHED : Verified email found
    ENRICHED --> PENDING_APPROVAL : Agent 2 ↔ Agent 3 approved + Guardrails passed
    PENDING_APPROVAL --> SKIPPED : User clicks Skip / Blacklist
    PENDING_APPROVAL --> APPROVED : User clicks Approve
    APPROVED --> SENT : Gmail API sent (CV attached)
    SENT --> REPLIED : Reply detected on Gmail thread
    SENT --> FOLLOW_UP_PENDING : No reply after 6 business days
    FOLLOW_UP_PENDING --> FOLLOWED_UP : User approves & 1 follow-up sent
    FOLLOWED_UP --> REPLIED : Reply detected on Gmail thread
```

---

## 7. Hosting, Deployment & Process Architecture (Azure VM)

Runs 24/7 on a Linux **Azure VM** using **PM2 + Caddy + GitHub Actions SSH** with clean port and process isolation:

| Component | Configuration |
| :--- | :--- |
| **Web Process (PM2)** | `applyjobs-web` (Next.js Approval Dashboard) on **`:3100`** |
| **Worker Process (PM2)** | `applyjobs-worker` (`tsx services/worker.ts` — cron, paced sender, IMAP reply checks) |
| **Reverse Proxy** | Caddy → `localhost:3100` with automatic HTTPS |
| **Auto-Deploy** | `.github/workflows/deploy.yml` (SSH → `scripts/deploy.sh`) |

### Safe Zero-Data-Loss Deploy (`scripts/deploy.sh`)
1. `git fetch origin main && git reset --hard origin/main` — **safe** because `.env`, `data/scout.db`, `data/cv/*.pdf`, and `config/profile.json` are gitignored (never touched by git reset).
2. Automatic timestamped backup copy of `data/scout.db` into `data/backups/` before migrations.
3. `npm ci` → `npx prisma migrate deploy` → `npm run build`.
4. `pm2 startOrReload ecosystem.config.cjs --update-env && pm2 save`.

### Primary Providers
* **LLM (Primary):** **Azure AI Foundry / Azure OpenAI** (two-tier model routing: fast/mini model for triage/extraction, strong model for Writer & Critic) behind `LlmProvider` adapter (OpenAI & Gemini supported as drop-in fallbacks).
* **Email Sending & Reply Detection:** **Nodemailer (Gmail SMTP `smtp.gmail.com:465` + Google App Password)** for sending + **IMAP** (same App Password) for reply detection—avoids OAuth token-expiry headaches on a headless VM while staying behind the `EmailSender` adapter.
* **Web Dashboard Auth:** Single-user password login (`ADMIN_PASSWORD_HASH` + `SESSION_SECRET`) with HMAC-signed `httpOnly` cookie and route rate-limiting, so the hosted Approval Dashboard on `:3100` is strictly private.

---

## 8. Scheduling & Background Worker (`services/worker.ts`)

All automation runs inside the dedicated PM2 process **`applyjobs-worker`** (`tsx services/worker.ts`) using a crash-safe, timezone-aware (`Africa/Tunis`) scheduler—no manual Linux `crontab` entries required, and `pm2 save` restores it automatically after VM reboots.

### Daily Schedule (Mon–Fri, `Africa/Tunis`)

| Job | Schedule | Purpose & Safety Behavior |
| :--- | :--- | :--- |
| **Worker Heartbeat** | Every 30 seconds | Updates `WorkerStatus` in SQLite so the Web Dashboard shows live **Online / Paused** status and next run times. |
| **1. Discovery (`run-discovery`)** | Mon–Fri at **07:30** (+ manual trigger) | Runs **Agent 1 (Scout & Researcher)** on fresh 24h/7d Google searches. Protected by a single-flight lock + daily Serper call cap. |
| **2. Drafting (`run-drafting`)** | Automatically after Discovery (~**08:00**) + every **30 min** | Runs **Agent 2 ↔ Agent 3** reflection loop on any `ENRICHED` jobs → deterministic Guardrails → `PENDING_APPROVAL` ready for your morning 2-min review. |
| **3. Paced Sender (`run-sending`)** | Checks every **5 min** during **09:00–17:00 Mon–Fri** | Sends **at most 1 `APPROVED` email per randomized window** (15–40 min jitter stored as `nextAllowedSendAt` in SQLite). Enforces hard daily cap (8–10/day) and atomic `APPROVED → SENDING → SENT` claim so PM2 restarts never double-send. |
| **4. Reply & Follow-Up (`run-reply-check`)** | Replies every **2 hours** (08:00–20:00); Follow-ups Mon–Fri at **08:30** | Scans Gmail via IMAP for replies (auto-marks `REPLIED` and cancels follow-up). Queues 1 polite follow-up draft into `FOLLOW_UP_PENDING` if no reply after **6 business days**. |

### Why State-Driven Ticks Beat Long `sleep()` Loops
* Instead of keeping an in-memory `sleep(30min)` loop (which breaks on deploys/restarts), the worker stores `nextAllowedSendAt` and `isPaused` in SQLite and checks every 5 minutes.
* You can click **Pause / Resume**, **Run Discovery Now**, **Run Drafting Now**, or **Check Replies Now** anytime directly from the Approval Dashboard (`:3100`).

---

## 9. Codebase Structure & Refactoring Standards

### Directory Layout (`F:\applyjobs`)
*(Matches kebab-case, one-job-per-file, and Next.js-decoupled `lib/` conventions)*

```text
F:\applyjobs\
├── ARCHITECTURE.md                 # Living architecture spec (always kept in sync)
├── CODING_STANDARDS.md             # Refactoring & readability rules
├── README.md                       # Public portfolio README with diagrams & setup
├── ecosystem.config.cjs            # PM2 processes: applyjobs-web (:3100) + applyjobs-worker
├── scripts/
│   └── deploy.sh                   # VM deploy: backup DB, pull, migrate, build, PM2 reload
├── .github/workflows/
│   └── deploy.yml                  # Auto-deploy to Azure VM on push to main
├── .env.example                    # Required API keys template (no real secrets)
├── .gitignore                      # Ignores .env, data/*.db, data/backups/, data/cv/*.pdf, config/profile.json
├── config/
│   ├── profile.example.json        # Sanitized public template
│   ├── profile.json                # Private structured CV profile
│   └── settings.json               # Guardrails, caps, dryRun flag
├── data/
│   ├── cv/                         # Holds Aziz_Jarrar_CV.pdf
│   ├── backups/                    # Pre-deploy SQLite snapshots
│   └── scout.db                    # Local SQLite database
├── prisma/
│   └── schema.prisma               # Typed SQLite schema & migrations
├── app/                            # Thin Next.js App Router Approval Dashboard (:3100)
│   ├── login/page.tsx              # Private single-user login
│   ├── page.tsx                    # Daily Approval Queue (Approve / Edit / Toggle P.S. / Skip)
│   ├── jobs/page.tsx               # All discovered jobs + MANUAL_APPLY bookmarks
│   ├── analytics/page.tsx          # Reply rates, A/B AI P.S. stats, query ROI, token cost
│   └── api/                        # Thin authenticated route handlers calling lib/
├── components/                     # Clean, restrained light UI (CSS variable tokens in globals.css)
├── services/
│   └── worker.ts                   # PM2 background worker (daily cron, sender pacing, IMAP replies)
└── lib/                            # Pure TypeScript — ZERO Next.js imports (shared by web & worker)
    ├── config/
    │   ├── env.ts                  # Zod-validated environment variables
    │   └── load-config.ts          # Loads & validates profile.json + settings.json
    ├── types/
    │   └── schemas.ts              # Shared Zod schemas & domain types
    ├── auth/
    │   └── session.ts              # Single-user password verify + HMAC httpOnly cookie
    ├── db/
    │   ├── client.ts               # SQLite / Prisma singleton
    │   └── repositories/           # One repository per entity
    │       ├── job-repo.ts
    │       ├── company-repo.ts
    │       ├── contact-repo.ts
    │       ├── email-repo.ts
    │       └── query-repo.ts
    ├── adapters/                   # Pluggable external service interfaces
    │   ├── llm/
    │   │   ├── types.ts            # LlmProvider interface (completeJson, completeText)
    │   │   ├── azure-openai.ts     # Primary: Azure OpenAI (Sweden Central)
    │   │   ├── openai.ts           # Fallback: OpenAI
    │   │   └── gemini.ts           # Fallback: Gemini
    │   ├── search/
    │   │   ├── types.ts            # SearchProvider interface
    │   │   └── serper.ts           # Serper.dev Google Search adapter
    │   └── email/
    │       ├── types.ts            # EmailSender & ReplyChecker interfaces
    │       ├── gmail-smtp.ts       # Nodemailer Gmail SMTP sender (attaches static CV PDF)
    │       └── gmail-imap.ts       # IMAP inbox reply checker (Message-ID / In-Reply-To)
    ├── agents/                     # Single-responsibility AI agents (one job per file)
    │   ├── scout/
    │   │   ├── query-planner.ts
    │   │   ├── snippet-triage.ts
    │   │   ├── job-analyzer.ts
    │   │   └── contact-researcher.ts
    │   ├── writer/
    │   │   └── email-writer.ts
    │   └── critic/
    │       └── email-critic.ts
    ├── pipelines/                  # High-level readable orchestrators
    │   ├── run-discovery.ts        # Runs Agent 1 end-to-end
    │   ├── run-drafting.ts         # Runs Agent 2 ↔ Agent 3 reflection loop
    │   ├── run-sending.ts          # Runs Guardrails + rate-limited Gmail SMTP sender
    │   └── run-reply-check.ts      # Checks IMAP replies + schedules Day-6 follow-ups
    ├── guardrails/
    │   ├── validate-email.ts       # Deterministic word count, cliché, PDF & 90d cooldown checks
    │   └── verify-mx.ts            # Syntax + DNS MX verification
    └── utils/
        ├── fetch-page.ts           # ATS JSON + clean HTML-to-text extractor
        ├── logger.ts               # Structured logger (never prints secrets)
        └── sleep.ts                # Human-like jitter delay helper
```

### Mandatory Code Quality & Refactoring Rules
1. **One Job Per File (Kebab-Case + Header Comment):** Every file has a single clear responsibility, kebab-case filename, and starts with a one-line comment explaining what it does.
2. **Core `lib/` Independent of Next.js:** `lib/` never imports from `next/*`, so `services/worker.ts` (PM2) and `app/` (Next.js Dashboard) share the exact same clean code.
3. **Adapter Pattern for Every External Dependency:** LLM providers, Google Search, and Email sending sit behind clean TypeScript interfaces (`lib/adapters/*`).
4. **Strict Boundary Validation (Zod):** Every external API response, LLM JSON output, `.env`, and config file is validated with Zod (`lib/types/schemas.ts`).
5. **Repository Pattern for SQLite:** Agents and pipelines never write inline DB queries—all persistence lives cleanly in `lib/db/repositories/`.
6. **Restrained, Clean UI:** Semantic CSS variable tokens in `app/globals.css`, light theme, mobile-friendly approval queue, zero AI-slop gradients/glows.
7. **Public-Repo Safety:** Zero hardcoded secrets, personal emails, or private CVs committed to Git.

---

## 10. Security & Privacy Checklist
* `.env`, `data/scout.db`, `data/backups/`, `data/cv/*.pdf`, and `config/profile.json` strictly excluded via `.gitignore`.
* Hosted Approval Dashboard (`:3100`) locked behind HMAC-signed `httpOnly` session auth + rate limiting.
* Email credentials stored strictly in server `.env` (Gmail App Password, never logged or exposed to the browser).
* Every external fetch uses strict timeouts, clean User-Agent, and max payload size limits.

---

## 11. Locked Scope & Remaining Setup Details
* **Target Markets (Locked):** **All Europe** — Remote EU/UK + Visa Sponsorship / Relocation across EU, UK, Switzerland, and Nordics (prioritizing English roles + Francophone Europe bonus for France/Belgium/Switzerland/Luxembourg).
* **Employer Safety Blacklist (Locked):** Configurable domain/company blacklist stored privately in gitignored `config/profile.json` so `scout-agent` never targets excluded employers or clients.
* **Search Provider (Locked):** **Serper.dev (Google Search JSON API)** behind `SearchProvider` adapter — chosen over Azure Bing Grounding (\$14/1k calls) for real Google index quality on European ATS boards, 2,500 free searches (then \$1/1k), and deterministic URL deduplication before LLM calls.
* **CV File:** Static finalized `data/cv/Aziz_Jarrar_CV.pdf` attached to every application.
* **Remaining VM Detail (Phase 4):** Confirm Caddy subdomain/route on the Azure VM (e.g., `applyjobs.<yourdomain>`) when deploying.

---

## 12. Phased Implementation Roadmap
* **Phase 1 — Foundation & Deploy Skeleton:** Next.js + TypeScript + Prisma/SQLite + Zod config + repositories + Azure OpenAI & Serper adapters + `ecosystem.config.cjs`, `scripts/deploy.sh`, `.github/workflows/deploy.yml`, `DRY_RUN` mode.
* **Phase 2 — Agent 1 (Scout & Researcher):** Query Planner → Serper Google Search → Snippet Triage → Page Fetcher → Job Scorer → Contact Researcher + DNS MX Verifier.
* **Phase 3 — Agent 2 ↔ Agent 3 (Writer & Critic):** Reflection loop (max 3 rounds, early exit ≥ 9/10), SQLite transcript logging, deterministic Guardrail Validator.
* **Phase 4 — Auth-Protected Approval Dashboard & Gmail SMTP Sender:** Mobile-friendly Next.js Approval UI (`:3100`), Nodemailer Gmail SMTP sender attaching `data/cv/Aziz_Jarrar_CV.pdf`, random pacing & daily caps.
* **Phase 5 — IMAP Reply Tracker, Follow-Ups & Portfolio Polish:** Inbox reply detection, Day-6 follow-up queue, A/B P.S. analytics, polished `README.md`.

---

## 13. Architecture Change Log

| Date | Version | Summary of Changes |
| :--- | :--- | :--- |
| 2026-12-14 | v1.0 | Initial full architecture: 3-agent design (Scout → Writer ↔ Skeptical CTO Critic, max 3 rounds with early exit), AI-driven Google Search (Serper.dev), local SQLite (`data/scout.db`) + JSON config, static CV PDF attachment (`data/cv/Aziz_Jarrar_CV.pdf`), deterministic guardrails, Human Approval Gate, reply/follow-up tracking. |
| 2026-12-14 | v1.1 | Added Azure VM deployment architecture: PM2 (`applyjobs-web` on `:3100` + `applyjobs-worker`), Caddy reverse proxy, GitHub Actions SSH auto-deploy with pre-migration SQLite backup, single-user auth on Approval Dashboard, primary Azure OpenAI adapter, Gmail SMTP + IMAP (App Password) email adapter, kebab-case `lib/` decoupled from Next.js. |
| 2026-12-14 | v1.2 | Added full `applyjobs-worker` scheduling design (Mon–Fri `Africa/Tunis`): 07:30 Discovery, ~08:00 Drafting, 09:00–17:00 state-driven paced sender (1 email per 15–40 min random window), 2-hour IMAP reply check, Day-6 follow-up queue, 30s worker heartbeat, and Pause/Resume + manual trigger controls. |
| 2026-12-14 | v1.3 | Locked exact agent names and Microsoft Foundry model assignments: `scout-agent` (`gpt-6-luna`), `writer-agent` (`gpt-6.2-sol`), and `critic-agent` (`gpt-6.2-sol`) on Global Standard pay-as-you-go deployments. |
| 2026-12-14 | v1.4 | Locked Target Markets (**All Europe**: Remote EU/UK + Relocation/Visa Sponsorship), private employer blacklist support in `config/profile.json`, and Search Provider decision (**Serper.dev** Google Search API over Azure Bing Grounding for cost & EU ATS coverage). |
| 2026-12-14 | v1.5 | Sanitized public documentation so zero employer names, personal server details, or private references appear in tracked repository files. |
| 2026-12-14 | v1.6 | Built live observability & approval UI (`app/page.tsx`, `components/dashboard/*`, `lib/db/repositories/dashboard-repo.ts`) with `GET /api/dashboard`, `POST /api/worker/pause`, and `POST /api/emails/[id]/decision` (auth deferred to Phase 4 before public exposure). |
| 2026-12-14 | v1.7 | Completed Phase 2 (`scout-agent`): `query-planner.ts`, `snippet-triage.ts`, `job-analyzer.ts`, `contact-researcher.ts`, `verify-mx.ts`, `fetch-page.ts`, `run-discovery.ts`, `POST /api/runs/discovery`, CLI `scout:run` / `scout:smoke`, and wired Mon–Fri 07:30 discovery into `services/worker.ts`. |
| 2026-12-14 | v1.8 | Completed Phase 3 (`writer-agent` ↔ `critic-agent` max 3-round reflection loop + deterministic `validate-email.ts` guardrails) and Phase 4 core (`gmail-smtp.ts` plain-text sender attaching static CV PDF, crash-safe atomic `run-sending.ts` paced sender, inline email editor, Dashboard Draft/Send controls, and worker cron wiring). |
| 2026-12-14 | v1.9 | Upgraded `fetch-page.ts` with direct public JSON API extractors for Greenhouse, Ashby, Lever, and Workable (solving React SPA empty HTML shells), updated Query Planner to `job-boards.greenhouse.io` / `job-boards.eu.greenhouse.io` with `timeRange: "any"` on live ATS boards, and filtered unresolved `google.com/goto` redirects in `serper.ts`. |
| 2026-12-15 | v1.10 | Upgraded `writer-agent` and `critic-agent` prompts with few-shot human Senior Engineer tone, 3-paragraph airy formatting, anti-"I... I... I..." repetition checks, and added 1-click `Rewrite` (`POST /api/emails/[id]/regenerate`) to the Approval Queue. |
| 2026-12-15 | v1.11 | Added live server-backed active-run tracking (`activeRuns` in `dashboard-repo.ts` with 15-min stale run cleanup), live `RUNNING / IDLE` pulse indicator, 3-second polling during active runs, and duplicate-click protection on Dashboard controls. |
| 2026-12-15 | v1.12 | Tightened `writer-agent` and `critic-agent` prompts to enforce peer-to-peer Senior Engineer openers and auto-reject student-like JD praise phrasing ("I like that it asks..."). |
| 2026-12-15 | v1.13 | Eliminated ChatGPT writing tells across `writer-agent`, `critic-agent`, and deterministic `validate-email.ts` (hard-banned em-dashes `—`, `"caught my eye"`, `"wheelhouse"`, `"the default in production"`, and dramatic colons; switched to plain everyday Gmail English). |
| 2026-12-15 | v1.14 | Added free Hacker News "Who is hiring?" direct-email collector (`hn-collector.ts`, 0 Serper credits), tilted `query-planner.ts` to 55% direct-email European posts, broadened `contact-researcher.ts` (brand-domain matching + `/`, `/jobs`, `/contact-us`, `/impressum`, `/mentions-legales`), added `POST /api/runs/enrich` (`Find Emails` button), and excluded manual triggers (`MANUAL_DISCOVERY` / `MANUAL_ENRICH`) from the scheduled daily Serper cap. |
| 2026-12-15 | v1.15 | Hardened `contact-researcher.ts` and `verify-mx.ts` to reject customer-service/marketplace inboxes (`onvousrepond@`, `freelancer@`, `service@`, etc. -> `bestEmail: null`), upgraded `writer-agent` & `critic-agent` to spontaneous conversational 1-sentence openers, and made `.env` `DRY_RUN` the single environment switch (`settings.json` `dryRun: false`). |
| 2026-12-15 | v1.16 | Added `DONE` job status with individual (`Mark Done` / `Undo`) and bulk (`Mark All Done`) controls via `POST /api/jobs/status` in `jobs-panel.tsx` (preserving `SENT` / `REPLIED` history). |
| 2026-12-15 | v1.17 | Added interactive **Job Q&A** tab (`job-qa-panel.tsx`) backed by `job-qa-agent` (`lib/agents/qa/job-qa-agent.ts`), multi-turn `LlmProvider.completeChat`, SQLite persistence (`ChatThread` & `ChatMessage` via `chat-repo.ts`), `/api/chat/threads` endpoints, 1-click `Ask Agent` from any job row, and automatic inclusion of chat token cost in total AI cost. |
| 2026-12-15 | v1.18 | Added optional `aiProjectsKnowledge` structured portfolio schema (`lib/types/schemas.ts`, `config/profile.example.json`, gitignored `config/profile.json`) and upgraded `job-qa-agent.ts` to inject deep production AI project architectures with 80/20 grounded Senior Engineer framing and client-confidentiality rules. |
