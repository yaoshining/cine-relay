type Environment = Readonly<Record<string, string | undefined>>;

/** Preview schedules are only permitted on a deliberately enabled staging branch. */
export function inngestCronPolicy(env: Environment) {
  const localDemo = env.NODE_ENV === "development" && env.CINERELAY_INNGEST_LOCAL === "1";
  const allowed = !localDemo && (
    env.VERCEL_ENV === "production" ||
    (env.VERCEL_ENV === "preview" &&
      env.VERCEL_GIT_COMMIT_REF === "staging" &&
      env.CINERELAY_STAGING_CRONS === "1") ||
    (!env.VERCEL_ENV && !env.VERCEL && env.NODE_ENV === "production")
  );

  return {
    tvMaintenance: allowed,
    scheduleScanner: allowed && env.CINERELAY_SYNC_SCHEDULER === "1",
  };
}
