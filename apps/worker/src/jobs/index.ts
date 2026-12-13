import { activityProfile, activityProfiles } from "./activity-profiles";
import { altScoringJob, altScoringScheduled, altScorings } from "./alt-scoring";
import { bazaarSync } from "./bazaar-sync";
import { affiliationSweep, characterSweep, historySweep, refreshCharacterJob } from "./character-jobs";
import { detectCorpEvents } from "./corp-events";
import { dbMaintenance } from "./db-maintenance";
import {
  allianceSweep,
  corporationSweep,
  recalcAggregates,
  refreshAllianceJob,
  refreshCorporationJob,
} from "./entity-jobs";
import esiStatus from "./esi-status";
import { eveEvent } from "./eve-event";
import { integritySweep } from "./integrity-sweep";
import { killmailBackfill } from "./killmail-backfill";
import killmailFeed from "./killmail-feed";
import { lookupNameJob } from "./lookup-name";
import { buildStats, buildToplists, discoverNewCharacters, snapshotDaily } from "./periodic-jobs";
import { recruitmentSync } from "./recruitment-sync";
import sdeImport from "./sde-import";
import { skillEstimate } from "./skill-estimate";
import { ssoVerify, verifiedSkills, verifiedSkillsSweep } from "./sso-skills";
import syncAllianceList from "./sync-alliance-list";
import type { JobDefinition } from "./types";
import { warSync } from "./war-sync";
import { zkillStats } from "./zkill-stats";

/** Every job type the worker knows. Order = claim order in the runner loop. */
// biome-ignore lint/suspicious/noExplicitAny: heterogeneous payload types
export const jobs: JobDefinition<any>[] = [
  // on-demand (web / seed), high priority
  refreshCharacterJob,
  refreshCorporationJob,
  refreshAllianceJob,
  lookupNameJob,
  ssoVerify,
  verifiedSkills,
  killmailBackfill,
  zkillStats,
  activityProfile,
  altScoringJob,
  // ingestion
  esiStatus,
  eveEvent,
  killmailFeed,
  affiliationSweep,
  characterSweep,
  historySweep,
  corporationSweep,
  allianceSweep,
  syncAllianceList,
  discoverNewCharacters,
  integritySweep,
  // derived data
  recalcAggregates,
  snapshotDaily,
  buildToplists,
  buildStats,
  activityProfiles,
  altScorings,
  altScoringScheduled,
  detectCorpEvents,
  bazaarSync,
  recruitmentSync,
  warSync,
  skillEstimate,
  verifiedSkillsSweep,
  sdeImport,
  dbMaintenance,
];

export const jobsByType = new Map(jobs.map((j) => [j.type, j]));
