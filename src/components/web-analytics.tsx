"use client";

import { Analytics, type BeforeSend } from "@vercel/analytics/next";

const fixedPaths = new Set([
  "/", "/audit", "/consumers", "/credentials", "/design-system", "/docs/api",
  "/jobs", "/jobs/new", "/movies", "/runs",
]);

function pagePath(path: string) {
  if (fixedPaths.has(path)) return path;
  if (/^\/jobs\/[^/]+$/.test(path)) return "/jobs/[id]";
  if (/^\/runs\/[^/]+$/.test(path)) return "/runs/[id]";
  if (/^\/movies\/[1-9]\d*$/.test(path)) return "/movies/[id]";
  if (/^\/movies\/tv\/[1-9]\d*$/.test(path)) return "/movies/tv/[id]";
  if (/^\/movies\/tv\/[1-9]\d*\/season\/\d+\/episode\/[1-9]\d*$/.test(path)) {
    return "/movies/tv/[id]/season/[season]/episode/[episode]";
  }
  return null;
}

export const sanitizePageview: BeforeSend = (event) => {
  if (event.type !== "pageview") return null;
  try {
    const url = new URL(event.url);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const path = pagePath(url.pathname);
    return path ? { type: "pageview", url: url.origin + path } : null;
  } catch {
    return null;
  }
};

export function WebAnalytics() {
  return <Analytics beforeSend={sanitizePageview} />;
}
