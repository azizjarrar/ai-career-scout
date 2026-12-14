# Coding & Refactoring Standards (`ai-career-scout`)

These rules apply to every file written in `F:\applyjobs`. The codebase must stay **clean, modular, and effortless for a human engineer to read, debug, and extend**.

---

## 1. Core Rule: Keep Architecture in Sync
* Before or right after any change to agents, tools, database tables, pipelines, or guardrails, update [ARCHITECTURE.md](./ARCHITECTURE.md) and append a row to its **Architecture Change Log**.

## 2. Readability & Structure
* **One File, One Responsibility:** Kebab-case filenames named after their exact job (`query-planner.ts`, `verify-mx.ts`, `email-critic.ts`). Never mix HTTP fetching, prompt text, business logic, and SQLite queries in the same file.
* **One-Line File Header Comment:** Every source file starts with a single-line comment stating what it does.
* **Small, Named Functions:** Keep functions ~20–50 lines. Prefer clear helper names (`extractCompanyDomain`, `hasBannedCliches`) over deeply nested blocks or clever one-liners.
* **Early Returns:** Use guard clauses (`if (!email) return ...`) instead of nested `if/else` pyramids.
* **Plain English Naming:** Name variables and functions after what they represent in the domain (`qualifiedJobs`, `isWithinCooldown`), not vague names (`data`, `res2`, `temp`).

## 3. Strict Layer Boundaries
* **`lib/` Never Imports Next.js:** `lib/` is pure TypeScript shared cleanly between the Next.js Approval Dashboard (`app/`) and the PM2 background worker (`services/worker.ts`).
* **`app/` Stays Thin:** Pages and API routes only validate auth/rate limits, compose components, and call `lib/`.
* **Agents (`lib/agents/`)** own prompts, reasoning, and tool orchestration—never raw SQL or HTTP boilerplate.
* **Adapters (`lib/adapters/`)** wrap external APIs (Azure OpenAI, Serper Search, Gmail SMTP/IMAP) behind small TypeScript interfaces so providers can be swapped without touching agent code.
* **Repositories (`lib/db/repositories/`)** own all SQLite/Prisma reads and writes.
* **Pipelines (`lib/pipelines/`)** read like a high-level table of contents connecting Repositories + Agents + Guardrails.
* **Guardrails (`lib/guardrails/`)** stay 100% deterministic TypeScript (zero LLM calls).
* **Restrained UI:** All colors via semantic CSS variables in `app/globals.css`, clean light theme, mobile-friendly approval UI (no gradients/glows).

## 4. Types, Validation & Safety
* **Strict TypeScript (`"strict": true`)** — no `any`.
* **Zod at Every Boundary:** Validate `.env`, `config/*.json`, external API responses, and every LLM structured output with Zod schemas (`src/types/schemas.ts`).
* **Never Fabricate Data:** Agent 1 may only persist emails returned literally by tools and verified via DNS MX lookup.
* **Always Attach Static CV:** Always read the configured static CV path (`data/cv/Aziz_Jarrar_CV.pdf`) and fail fast if the file is missing.
* **Explicit Error Handling:** Log clear context (`jobId`, `companyDomain`, `stage`) on failure so a single bad URL never crashes the whole run.

## 5. Git & Public-Repo Hygiene
* Never commit secrets, personal emails, databases, or private CVs (`.env`, `data/scout.db`, `data/cv/*.pdf`, `config/profile.json` stay in `.gitignore`).
* Always keep `.env.example` and `config/profile.example.json` up to date when adding new config keys.
