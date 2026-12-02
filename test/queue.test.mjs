import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchWithRetry, mapPool } from "../js/queue.js";

test("mapPool preserves order and concurrency ceiling", async () => {
  let active = 0;
  let peak = 0;
  const items = [1, 2, 3, 4, 5];
  const results = await mapPool(items, 2, async (n) => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 10));
    active -= 1;
    return n * 10;
  });
  assert.deepEqual(results, [10, 20, 30, 40, 50]);
  assert.ok(peak <= 2);
});

test("mapPool rejects invalid concurrency and non-arrays", async () => {
  await assert.rejects(() => mapPool([1], 0, async (n) => n), /positive integer/);
  await assert.rejects(() => mapPool("nope", 1, async (n) => n), /array/);
});

test("mapPool returns empty results for empty input", async () => {
  const results = await mapPool([], 3, async () => 1);
  assert.deepEqual(results, []);
});

test("fetchWithRetry retries 500 then succeeds", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    if (calls === 1) {
      return { ok: false, status: 500, headers: new Headers(), text: async () => "fail" };
    }
    return { ok: true, status: 200, headers: new Headers(), text: async () => "ok" };
  };
  const result = await fetchWithRetry("https://example.test", {
    retries: 2,
    baseDelayMs: 1,
    maxDelayMs: 5,
  });
  assert.equal(result.ok, true);
  assert.equal(result.attempts, 2);
  assert.equal(calls, 2);
});

test("fetchWithRetry retries 429", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    if (calls === 1) {
      return {
        ok: false,
        status: 429,
        headers: new Headers({ "retry-after": "0" }),
        text: async () => "slow",
      };
    }
    return { ok: true, status: 200, headers: new Headers(), text: async () => "ok" };
  };
  const result = await fetchWithRetry("https://example.test", {
    retries: 1,
    baseDelayMs: 1,
    maxDelayMs: 5,
  });
  assert.equal(result.ok, true);
  assert.equal(calls, 2);
});

test("fetchWithRetry does not retry plain 4xx", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return { ok: false, status: 404, headers: new Headers(), text: async () => "missing" };
  };
  const result = await fetchWithRetry("https://example.test", {
    retries: 3,
    baseDelayMs: 1,
  });
  assert.equal(result.ok, false);
  assert.equal(result.status, 404);
  assert.equal(calls, 1);
});

test("fetchWithRetry respects abort", async () => {
  const controller = new AbortController();
  globalThis.fetch = async (_url, opts) =>
    new Promise((_resolve, reject) => {
      opts.signal.addEventListener("abort", () => {
        reject(new DOMException("Aborted", "AbortError"));
      });
    });
  const pending = fetchWithRetry("https://example.test", {
    retries: 2,
    signal: controller.signal,
    baseDelayMs: 50,
  });
  controller.abort();
  await assert.rejects(pending, (err) => err.name === "AbortError");
});

test("fetchWithRetry times out attempts", async () => {
  globalThis.fetch = async (_url, opts) =>
    new Promise((_resolve, reject) => {
      opts.signal.addEventListener("abort", () => {
        reject(new DOMException("Aborted", "AbortError"));
      });
    });
  const result = await fetchWithRetry("https://example.test", {
    retries: 0,
    timeoutMs: 20,
    baseDelayMs: 1,
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /Timeout after 20ms/);
});
