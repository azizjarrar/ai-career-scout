// Orchestrates Agent 1 (scout-agent): Query Plan -> Serper -> Triage -> Score -> Contact + MX.
import { createLlmRegistry } from "../adapters/llm/create-llm";
import { SerperSearchAdapter } from "../adapters/search/serper";
import { researchVerifiedContact } from "../agents/scout/contact-researcher";
import { collectHnDirectEmailJobs } from "../agents/scout/hn-collector";
import { analyzeAndScoreJob } from "../agents/scout/job-analyzer";
import { planSearchQueries, toSearchTimeRange } from "../agents/scout/query-planner";
import { triageSearchSnippets } from "../agents/scout/snippet-triage";
import { loadAppSettings, loadUserProfile } from "../config/load-config";
import { db } from "../db/client";
import {
  isCompanyBlockedOrCoolingDown,
  upsertCompany,
} from "../db/repositories/company-repo";
import { saveContact } from "../db/repositories/contact-repo";
import { createDiscoveredJob, jobUrlExists } from "../db/repositories/job-repo";
import {
  listTopSearchQueries,
  recordQueryRunMetrics,
  upsertSearchQuery,
} from "../db/repositories/query-repo";
import {
  countSearchCallsToday,
  finishRunLog,
  startRunLog,
} from "../db/repositories/run-log-repo";
import { getOrInitWorkerStatus } from "../db/repositories/worker-status-repo";
import { fetchCleanPage } from "../utils/fetch-page";
import { createLogger } from "../utils/logger";

const log = createLogger("scout-agent");

let isDiscoveryRunning = false;

export interface DiscoveryRunOptions {
  maxQueriesOverride?: number;
  maxPagesOverride?: number;
  ignorePause?: boolean;
  isManual?: boolean;
}

export interface DiscoveryRunSummary {
  runId: number;
  queriesPlanned: number;
  searchCallsUsed: number;
  pagesFetched: number;
  enrichedCount: number;
  manualApplyCount: number;
  skippedCount: number;
  estimatedCostUsd: number;
}

export function isDiscoveryInProgress(): boolean {
  return isDiscoveryRunning;
}

export async function runDiscovery(
  options: DiscoveryRunOptions = {}
): Promise<DiscoveryRunSummary> {
  if (isDiscoveryRunning) {
    throw new Error("Discovery pipeline is already running.");
  }

  const profile = loadUserProfile();
  const settings = loadAppSettings();
  const worker = await getOrInitWorkerStatus();

  if (worker.isPaused && !options.ignorePause) {
    throw new Error("Worker is currently paused.");
  }

  const isManual = Boolean(options.isManual);
  const usedToday = await countSearchCallsToday();
  let remainingSearchBudget = isManual
    ? 40
    : Math.max(0, settings.maxSearchCallsPerDay - usedToday);

  if (!isManual && remainingSearchBudget <= 0) {
    throw new Error(
      `Daily scheduled Serper search cap reached (${usedToday}/${settings.maxSearchCallsPerDay}).`
    );
  }

  isDiscoveryRunning = true;
  const run = await startRunLog(isManual ? "MANUAL_DISCOVERY" : "DISCOVERY");

  const llm = createLlmRegistry();
  const search = new SerperSearchAdapter();

  let searchCallsUsed = 0;
  let llmInputTokens = 0;
  let llmOutputTokens = 0;
  let estimatedCostUsd = 0;
  let pagesFetched = 0;
  let enrichedCount = 0;
  let manualApplyCount = 0;
  let skippedCount = 0;

  const addUsage = (u: { inputTokens: number; outputTokens: number; estimatedCostUsd: number }) => {
    llmInputTokens += u.inputTokens;
    llmOutputTokens += u.outputTokens;
    estimatedCostUsd += u.estimatedCostUsd;
  };

  try {
    const maxQueries = Math.min(
      options.maxQueriesOverride ?? settings.maxSearchQueriesPerRun,
      remainingSearchBudget
    );
    const maxPages = options.maxPagesOverride ?? settings.maxPagesToFetchPerRun;

    // Source A (0 Serper credits): Hacker News "Who is hiring?" direct CTO/founder email posts.
    const hnPages = await collectHnDirectEmailJobs({
      maxJobs: Math.min(8, maxPages),
      blacklistedCompanies: profile.blacklistedCompanies,
    });

    for (const page of hnPages) {
      if (pagesFetched >= maxPages) break;
      if (await jobUrlExists(page.finalUrl)) continue;
      pagesFetched += 1;

      let analyzed;
      try {
        analyzed = await analyzeAndScoreJob({ llm: llm.fast, page, profile });
        addUsage(analyzed.usage);
      } catch (err) {
        log.warn("HN job analysis failed", { url: page.finalUrl, error: String(err) });
        continue;
      }

      const { analysis } = analyzed;
      if (!analysis.isValidJobPosting || !analysis.companyName || analysis.companyDomain.length < 3) {
        skippedCount += 1;
        continue;
      }

      const blockCheck = await isCompanyBlockedOrCoolingDown(
        analysis.companyDomain,
        settings.companyCooldownDays,
        profile.blacklistedCompanies
      );
      const company = await upsertCompany({
        domain: analysis.companyDomain,
        name: analysis.companyName,
        isBlacklisted: blockCheck.reason === "Matches profile employer blacklist",
      });

      const isQualified =
        !blockCheck.blocked &&
        analysis.dealbreakers.length === 0 &&
        analysis.matchScore >= settings.minMatchScore;

      if (!isQualified) {
        await createDiscoveredJob({
          url: page.finalUrl,
          companyId: company.id,
          title: analysis.jobTitle,
          location: analysis.location,
          isRemote: analysis.isRemote,
          rawDescription: page.text,
          techStack: analysis.techStack,
          painPoints: analysis.painPoints,
          matchScore: analysis.matchScore,
          matchReasons: analysis.matchReasons,
          dealbreakers: blockCheck.blocked
            ? [...analysis.dealbreakers, blockCheck.reason ?? "Company blocked"]
            : analysis.dealbreakers,
          roleCategory: analysis.roleCategory,
          status: "SKIPPED",
        });
        skippedCount += 1;
        continue;
      }

      const contactResult = await researchVerifiedContact({
        llm: llm.fast,
        search,
        companyName: company.name,
        companyDomain: company.domain,
        jobTitle: analysis.jobTitle,
        pageEmails: page.emailsFound,
        maxFollowUpSearches: 0,
        remainingSearchBudget: 0,
      });
      addUsage(contactResult.usage);

      const finalStatus = contactResult.contact ? "ENRICHED" : "MANUAL_APPLY";
      const jobRow = await createDiscoveredJob({
        url: page.finalUrl,
        companyId: company.id,
        title: analysis.jobTitle,
        location: analysis.location,
        isRemote: analysis.isRemote,
        rawDescription: page.text,
        techStack: analysis.techStack,
        painPoints: analysis.painPoints,
        matchScore: analysis.matchScore,
        matchReasons: analysis.matchReasons,
        dealbreakers: analysis.dealbreakers,
        roleCategory: analysis.roleCategory,
        status: finalStatus,
      });

      if (contactResult.contact) {
        await saveContact({
          companyId: company.id,
          jobId: jobRow.id,
          name: contactResult.contact.name,
          roleTitle: contactResult.contact.roleTitle,
          email: contactResult.contact.email,
          recipientType: contactResult.contact.recipientType,
          source: contactResult.contact.source,
          mxVerified: contactResult.contact.mxVerified,
        });
        enrichedCount += 1;
        log.info("HN direct-email match saved", {
          company: company.name,
          title: analysis.jobTitle,
          score: analysis.matchScore,
          email: contactResult.contact.email,
        });
      } else {
        manualApplyCount += 1;
      }
    }

    // Source B: AI-planned European Google Search via Serper.dev.
    const history = await listTopSearchQueries(15);
    const plan = await planSearchQueries({
      llm: llm.fast,
      profile,
      maxQueries,
      history,
    });
    addUsage(plan.usage);

    log.info("Planned European Google Search queries", {
      count: plan.queries.length,
      remainingSearchBudget,
    });

    for (const planned of plan.queries) {
      if (remainingSearchBudget <= 0 || pagesFetched >= maxPages) break;

      const queryRow = await upsertSearchQuery({
        query: planned.query,
        category: planned.category,
        countryCode: planned.countryCode,
      });

      let hits;
      try {
        searchCallsUsed += 1;
        remainingSearchBudget -= 1;
        hits = await search.search({
          query: planned.query,
          countryCode: planned.countryCode,
          timeRange: toSearchTimeRange(planned.timeRange),
          limit: 8,
        });
      } catch (err) {
        log.warn("Serper query failed", { query: planned.query, error: String(err) });
        continue;
      }

      // Drop already-discovered URLs before spending LLM tokens on triage.
      const unseenHits = [];
      for (const hit of hits) {
        if (!(await jobUrlExists(hit.url))) {
          unseenHits.push(hit);
        }
      }

      const triage = await triageSearchSnippets({
        llm: llm.fast,
        hits: unseenHits,
        profile,
      });
      addUsage(triage.usage);

      let queryQualified = 0;
      const queryScores: number[] = [];

      for (const hit of triage.keptHits) {
        if (pagesFetched >= maxPages) break;
        if (await jobUrlExists(hit.url)) continue;

        const page = await fetchCleanPage(hit.url);
        if (!page) continue;
        if (page.finalUrl !== hit.url && (await jobUrlExists(page.finalUrl))) continue;
        pagesFetched += 1;

        let analyzed;
        try {
          analyzed = await analyzeAndScoreJob({ llm: llm.fast, page, profile });
          addUsage(analyzed.usage);
        } catch (err) {
          log.warn("Job analysis failed", { url: hit.url, error: String(err) });
          continue;
        }

        const { analysis } = analyzed;
        if (!analysis.isValidJobPosting || !analysis.companyName || analysis.companyDomain.length < 3) {
          skippedCount += 1;
          continue;
        }

        const blockCheck = await isCompanyBlockedOrCoolingDown(
          analysis.companyDomain,
          settings.companyCooldownDays,
          profile.blacklistedCompanies
        );

        const company = await upsertCompany({
          domain: analysis.companyDomain,
          name: analysis.companyName,
          isBlacklisted: blockCheck.reason === "Matches profile employer blacklist",
        });

        queryScores.push(analysis.matchScore);

        const isQualified =
          !blockCheck.blocked &&
          analysis.dealbreakers.length === 0 &&
          analysis.matchScore >= settings.minMatchScore;

        if (!isQualified) {
          await createDiscoveredJob({
            url: page.finalUrl,
            companyId: company.id,
            searchQueryId: queryRow.id,
            title: analysis.jobTitle,
            location: analysis.location,
            isRemote: analysis.isRemote,
            rawDescription: page.text,
            techStack: analysis.techStack,
            painPoints: analysis.painPoints,
            matchScore: analysis.matchScore,
            matchReasons: analysis.matchReasons,
            dealbreakers: blockCheck.blocked
              ? [...analysis.dealbreakers, blockCheck.reason ?? "Company blocked"]
              : analysis.dealbreakers,
            roleCategory: analysis.roleCategory,
            status: "SKIPPED",
          });
          skippedCount += 1;
          continue;
        }

        queryQualified += 1;

        // Contact research & MX verification ONLY for qualified jobs.
        const contactResult = await researchVerifiedContact({
          llm: llm.fast,
          search,
          companyName: company.name,
          companyDomain: company.domain,
          jobTitle: analysis.jobTitle,
          pageEmails: page.emailsFound,
          maxFollowUpSearches: settings.maxContactFollowUpSearches,
          remainingSearchBudget,
        });
        searchCallsUsed += contactResult.searchCallsUsed;
        remainingSearchBudget = Math.max(0, remainingSearchBudget - contactResult.searchCallsUsed);
        addUsage(contactResult.usage);

        const finalStatus = contactResult.contact ? "ENRICHED" : "MANUAL_APPLY";

        const jobRow = await createDiscoveredJob({
          url: page.finalUrl,
          companyId: company.id,
          searchQueryId: queryRow.id,
          title: analysis.jobTitle,
          location: analysis.location,
          isRemote: analysis.isRemote,
          rawDescription: page.text,
          techStack: analysis.techStack,
          painPoints: analysis.painPoints,
          matchScore: analysis.matchScore,
          matchReasons: analysis.matchReasons,
          dealbreakers: analysis.dealbreakers,
          roleCategory: analysis.roleCategory,
          status: finalStatus,
        });

        if (contactResult.contact) {
          await saveContact({
            companyId: company.id,
            jobId: jobRow.id,
            name: contactResult.contact.name,
            roleTitle: contactResult.contact.roleTitle,
            email: contactResult.contact.email,
            recipientType: contactResult.contact.recipientType,
            source: contactResult.contact.source,
            mxVerified: contactResult.contact.mxVerified,
          });
          enrichedCount += 1;
          log.info("Qualified + verified contact saved", {
            company: company.name,
            title: analysis.jobTitle,
            score: analysis.matchScore,
            email: contactResult.contact.email,
          });
        } else {
          manualApplyCount += 1;
          log.info("Qualified job saved as MANUAL_APPLY (no verified email)", {
            company: company.name,
            title: analysis.jobTitle,
            score: analysis.matchScore,
          });
        }
      }

      await recordQueryRunMetrics(queryRow.id, queryQualified, queryScores);
    }

    await db.workerStatus.update({
      where: { id: "main-worker" },
      data: { lastDiscoveryAt: new Date() },
    });

    const summary: DiscoveryRunSummary = {
      runId: run.id,
      queriesPlanned: plan.queries.length,
      searchCallsUsed,
      pagesFetched,
      enrichedCount,
      manualApplyCount,
      skippedCount,
      estimatedCostUsd: Number(estimatedCostUsd.toFixed(6)),
    };

    await finishRunLog(run.id, {
      status: "COMPLETED",
      searchCallsUsed,
      llmInputTokens,
      llmOutputTokens,
      estimatedCostUsd: summary.estimatedCostUsd,
      summary: { ...summary },
    });

    log.info("Discovery run completed", { ...summary });
    return summary;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await finishRunLog(run.id, {
      status: "FAILED",
      searchCallsUsed,
      llmInputTokens,
      llmOutputTokens,
      estimatedCostUsd: Number(estimatedCostUsd.toFixed(6)),
      errorMessage: message,
    });
    log.error("Discovery run failed", { error: message });
    throw err;
  } finally {
    isDiscoveryRunning = false;
  }
}
