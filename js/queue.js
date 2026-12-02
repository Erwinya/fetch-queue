function assertPositiveInt(name, value) {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a positive integer`);
  }
}

function assertNonNegInt(name, value) {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative integer`);
  }
}

export async function mapPool(items, concurrency, worker, signal) {
  assertPositiveInt("concurrency", concurrency);
  if (!Array.isArray(items)) {
    throw new TypeError("items must be an array");
  }
  const results = new Array(items.length);
  let next = 0;

  async function run() {
    while (next < items.length) {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      const current = next++;
      results[current] = await worker(items[current], current, signal);
    }
  }

  if (items.length === 0) return results;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, () => run());
  await Promise.all(runners);
  return results;
}

function isRetryableStatus(status) {
  return status === 429 || status >= 500;
}

function retryAfterMs(res, fallbackMs) {
  const raw = res.headers?.get?.("retry-after");
  if (!raw) return fallbackMs;
  const asInt = Number(raw);
  if (Number.isFinite(asInt) && asInt >= 0) {
    return Math.min(60_000, Math.round(asInt * 1000));
  }
  const when = Date.parse(raw);
  if (!Number.isNaN(when)) {
    return Math.min(60_000, Math.max(0, when - Date.now()));
  }
  return fallbackMs;
}

function mergeSignals(...signals) {
  const active = signals.filter(Boolean);
  if (active.length === 0) return undefined;
  if (active.length === 1) return active[0];
  if (typeof AbortSignal.any === "function") {
    return AbortSignal.any(active);
  }
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  for (const signal of active) {
    if (signal.aborted) {
      controller.abort();
      break;
    }
    signal.addEventListener("abort", onAbort, { once: true });
  }
  return controller.signal;
}

export async function fetchWithRetry(
  url,
  {
    retries = 2,
    baseDelayMs = 200,
    maxDelayMs = 2000,
    timeoutMs = 0,
    signal,
    onAttempt,
  } = {},
) {
  assertNonNegInt("retries", retries);
  assertNonNegInt("baseDelayMs", baseDelayMs);
  assertNonNegInt("maxDelayMs", maxDelayMs);
  assertNonNegInt("timeoutMs", timeoutMs);

  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    onAttempt?.(attempt + 1, url);

    let timeoutController = null;
    let timeoutId = null;
    try {
      if (timeoutMs > 0) {
        timeoutController = new AbortController();
        timeoutId = setTimeout(() => timeoutController.abort(), timeoutMs);
      }
      const requestSignal = mergeSignals(signal, timeoutController?.signal);
      const res = await fetch(url, { signal: requestSignal });
      if (!res.ok && isRetryableStatus(res.status) && attempt < retries) {
        lastError = new Error(`HTTP ${res.status}`);
        const backoff = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
        const delay = res.status === 429 ? retryAfterMs(res, backoff) : backoff;
        await wait(delay, signal);
        continue;
      }
      const text = await res.text();
      return { url, ok: res.ok, status: res.status, bytes: text.length, attempts: attempt + 1 };
    } catch (err) {
      if (timeoutController?.signal.aborted && !signal?.aborted) {
        lastError = new Error(`Timeout after ${timeoutMs}ms`);
      } else {
        lastError = err;
      }
      if (err.name === "AbortError" && signal?.aborted) throw err;
      if (attempt < retries) {
        const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
        await wait(delay, signal);
        continue;
      }
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }
  return {
    url,
    ok: false,
    status: null,
    bytes: 0,
    attempts: retries + 1,
    error: String(lastError?.message || lastError),
  };
}

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    if (!signal) return;
    const onAbort = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      reject(new DOMException("Aborted", "AbortError"));
    };
    if (signal.aborted) return onAbort();
    signal.addEventListener("abort", onAbort);
  });
}
