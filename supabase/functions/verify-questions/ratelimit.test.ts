// Run: node --test supabase/functions/verify-questions/ratelimit.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { interpretRateLimit } from "./gemini.ts";

const now = Date.UTC(2026, 11, 31, 10, 0, 0);

test("daily quota 429 yields paused_until from retryDelay", () => {
  const body = JSON.stringify({
    error: {
      code: 429,
      status: "RESOURCE_EXHAUSTED",
      details: [
        { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "754s" },
        {
          "@type": "type.googleapis.com/google.rpc.QuotaFailure",
          violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }],
        },
      ],
    },
  });
  const out = interpretRateLimit(429, body, now);
  assert.equal(out.daily, true);
  assert.equal(out.pauseUntil, new Date(now + 754_000).toISOString());
});

test("daily quota 429 without retryDelay pauses until next Pacific midnight", () => {
  const out = interpretRateLimit(429, '{"error":{"message":"PerDay quota exceeded"}}', now);
  assert.equal(out.daily, true);
  // 2026-12-31 10:00 UTC is 02:00 PST -> resets 2027-01-01 00:00 PST = 08:00 UTC
  assert.equal(out.pauseUntil, "2027-01-01T08:00:00.000Z");
});

test("per-minute 429 is not treated as daily quota", () => {
  const body = JSON.stringify({
    error: {
      code: 429,
      message: "Resource exhausted",
      details: [{ quotaId: "GenerateRequestsPerMinutePerProjectPerModel" }],
    },
  });
  const out = interpretRateLimit(429, body, now);
  assert.equal(out.daily, false);
  assert.equal(out.pauseUntil, undefined);
});

test("non-429 never pauses", () => {
  const out = interpretRateLimit(500, '{"error":"PerDay"}', now);
  assert.equal(out.daily, false);
});

import {
  parseKeyList,
  parseQuotaFrom429,
  estimateCostUsd,
  estimateCostForModel,
  rateWaitMs,
  tickAllowed,
  CONFIRM_MODEL,
  SOLVE_MODEL,
  MODEL_PRICES,
  CONFIRM_MODELS,
  nextPacificMidnightMs,
} from "./gemini.ts";

test("parseKeyList trims, splits and drops empties", () => {
  assert.deepEqual(parseKeyList("a, b ,, c "), ["a", "b", "c"]);
  assert.deepEqual(parseKeyList(""), []);
  assert.deepEqual(parseKeyList("  "), []);
});

test("parseQuotaFrom429: daily quota carries pause, quotaId and quotaValue", () => {
  const body = JSON.stringify({
    error: {
      code: 429,
      status: "RESOURCE_EXHAUSTED",
      details: [
        { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "300s" },
        {
          "@type": "type.googleapis.com/google.rpc.QuotaFailure",
          violations: [
            {
              quotaId: "GenerateRequestsPerDayPerProjectPerModel",
              quotaValue: "10000",
            },
          ],
        },
      ],
    },
  });
  const out = parseQuotaFrom429(429, body, now);
  assert.equal(out.daily, true);
  assert.equal(out.pauseUntil, new Date(now + 300_000).toISOString());
  assert.equal(out.quotaValue, "10000");
  assert.match(out.quotaId ?? "", /PerDay/);
});

test("parseQuotaFrom429: per-minute 429 pauses briefly and is not daily", () => {
  const body = '{"error":{"details":[{"retryDelay":"7s"}]}}';
  const out = parseQuotaFrom429(429, body, now);
  assert.equal(out.daily, false);
  assert.equal(out.pauseUntil, new Date(now + 7_000).toISOString());
  const noDelay = parseQuotaFrom429(429, "{}", now);
  assert.equal(noDelay.pauseUntil, new Date(now + 60_000).toISOString());
});

test("estimateCostUsd uses paid tier pricing including thinking tokens", () => {
  // 1M prompt tokens = $0.30, 1M output tokens = $2.50
  assert.equal(estimateCostUsd(1_000_000, 0), 0.3);
  assert.equal(estimateCostUsd(0, 1_000_000), 2.5);
  assert.equal(estimateCostUsd(10_000, 2_000), 0.008);
  assert.equal(estimateCostUsd(0, 0), 0);
});

test("confirm model is priced separately and higher than the solve model", () => {
  assert.ok(MODEL_PRICES[CONFIRM_MODEL]);
  assert.ok(MODEL_PRICES[CONFIRM_MODEL].input > MODEL_PRICES[SOLVE_MODEL].input);
  assert.equal(estimateCostForModel(SOLVE_MODEL, 1_000_000, 0), 0.3);
  assert.equal(estimateCostForModel(CONFIRM_MODEL, 1_000_000, 0), 0.75);
  assert.equal(estimateCostForModel(CONFIRM_MODEL, 0, 1_000_000), 3.75);
  // unknown model falls back to the solve price
  assert.equal(estimateCostForModel("nope", 1_000_000, 0), 0.3);
});

test("rateWaitMs only waits when the window is full", () => {
  const now = Date.UTC(2026, 11, 29, 10, 0, 0);
  assert.equal(rateWaitMs(null, 0, 10, now), 0);
  assert.equal(rateWaitMs(now - 10_000, 3, 10, now), 0); // under the limit
  assert.equal(rateWaitMs(now - 10_000, 10, 10, now), 50_000); // full, 50 s left
  assert.equal(rateWaitMs(now - 70_000, 10, 10, now), 0); // window expired
  assert.equal(rateWaitMs(now, 100, 0, now), 0); // no limit configured
});

test("tickAllowed enforces the configured interval", () => {
  const now = Date.UTC(2026, 11, 29, 10, 0, 0);
  assert.equal(tickAllowed(null, 10, now), true);
  assert.equal(tickAllowed(now - 3_000, 10, now), false);
  assert.equal(tickAllowed(now - 10_000, 10, now), true);
  assert.equal(tickAllowed(now - 1_000, 0, now), true); // interval disabled
});

test("confirmation models are a fallback list, not the solve model", () => {
  assert.ok(CONFIRM_MODELS.length >= 2);
  assert.equal(CONFIRM_MODELS[0], "gemini-3.8-flash");
  assert.ok(!CONFIRM_MODELS.includes(SOLVE_MODEL));
  for (const m of CONFIRM_MODELS) {
    assert.ok(MODEL_PRICES[m], `price for ${m}`);
    assert.ok(MODEL_PRICES[m].input > MODEL_PRICES[SOLVE_MODEL].input);
  }
});

test("daily quota reset falls back to Pacific midnight, not UTC", () => {
  // 2026-12-29 10:00 UTC is 02:00 in Los Angeles (PST, UTC-8)
  const now = Date.UTC(2026, 11, 29, 10, 0, 0);
  const reset = nextPacificMidnightMs(now);
  assert.equal(new Date(reset).toISOString(), "2026-12-30T08:00:00.000Z");
  // and it is after now, within 24 h
  assert.ok(reset > now && reset - now <= 24 * 3600 * 1000);
});
