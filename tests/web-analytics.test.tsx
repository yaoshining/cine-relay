import assert from "node:assert/strict";
import test from "node:test";
import { sanitizePageview } from "../src/components/web-analytics";

test("页面分析仅发送已知路由，丢弃查询、片段、ID 和额外事件属性", () => {
  const origin = "https://cine-relay.vidall.top";
  for (const [path, template] of [
    ["/", "/"], ["/docs/api", "/docs/api"], ["/jobs/new", "/jobs/new"],
    ["/runs/private-run-id", "/runs/[id]"], ["/jobs/private-job-id", "/jobs/[id]"],
    ["/movies/101", "/movies/[id]"], ["/movies/tv/102", "/movies/tv/[id]"],
    ["/movies/tv/102/season/0/episode/1", "/movies/tv/[id]/season/[season]/episode/[episode]"],
  ]) {
    const event = { type: "pageview" as const, url: origin + path + "?query=private#token", data: "not forwarded" };
    assert.deepEqual(sanitizePageview(event), { type: "pageview", url: origin + template });
  }
  for (const url of [origin + "/login?callbackUrl=private", origin + "/api/private", origin + "/unknown", "not a URL", "file:///movies"]) {
    assert.equal(sanitizePageview({ type: "pageview", url }), null);
  }
  assert.equal(sanitizePageview({ type: "event", url: origin }), null);
});
