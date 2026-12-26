import assert from "node:assert/strict";
import { test } from "node:test";
import { inngestCronPolicy, TV_MAINTENANCE_CRON } from "../src/lib/sync/cron-policy";

test("TV maintenance runs once daily at 19:00 UTC", () => {
  assert.equal(TV_MAINTENANCE_CRON, "0 19 * * *");
});

const scanner = { CINERELAY_SYNC_SCHEDULER: "1" };
const staging = { VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "staging" };
const on = { tvMaintenance: true, scheduleScanner: true };
const maintenanceOnly = { tvMaintenance: true, scheduleScanner: false };
const off = { tvMaintenance: false, scheduleScanner: false };

const cases = [
  ["Vercel production keeps maintenance", { VERCEL_ENV: "production" }, maintenanceOnly],
  ["Vercel production honors scanner opt-in", { VERCEL_ENV: "production", ...scanner }, on],
  ["Ordinary preview never runs crons even with both flags", { ...staging, VERCEL_GIT_COMMIT_REF: "feature/test", CINERELAY_STAGING_CRONS: "1", ...scanner }, off],
  ["Staging is off by default", { ...staging, ...scanner }, off],
  ["Staging explicitly disabled suppresses both crons", { ...staging, CINERELAY_STAGING_CRONS: "0", ...scanner }, off],
  ["Staging opt-in enables maintenance only by default", { ...staging, CINERELAY_STAGING_CRONS: "1" }, maintenanceOnly],
  ["Staging with both opt-ins runs both", { ...staging, CINERELAY_STAGING_CRONS: "1", ...scanner }, on],
  ["Preview without Git branch metadata fails closed", { VERCEL_ENV: "preview", CINERELAY_STAGING_CRONS: "1", ...scanner }, off],
  ["Vercel without environment metadata fails closed", { VERCEL: "1", NODE_ENV: "production", ...scanner }, off],
  ["Self-hosted production retains tasks", { NODE_ENV: "production", ...scanner }, on],
  ["Local development has no crons", { NODE_ENV: "development", ...scanner }, off],
  ["Local demo has no crons even with inherited Vercel metadata", { NODE_ENV: "development", CINERELAY_INNGEST_LOCAL: "1", VERCEL_ENV: "production", ...scanner }, off],
] as const;

for (const [name, env, expected] of cases) {
  test(name, () => assert.deepEqual(inngestCronPolicy(env), expected));
}
