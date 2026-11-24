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
  const results = new Array(items.length);
  let next = 0;

  async function run() {
    while (next < items.length) {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      const current = next++;
      results[current] = await worker(items[current], current, signal);
    }
  }

  const runners = Array.from({ length: Math.min(concurrency, items.length || 1) }, () => run());
  if (items.length === 0) return results;
  await Promise.all(runners);
  return results;
}

function isRetryableStatus(status) {
  return status === 429 || status >= 500;
}

export async function fetchWithRetry(
  url,
  { retries = 2, baseDelayMs = 200, maxDelayMs = 2000, signal, onAttempt } = {},
) {
  assertNonNegInt("retries", retries);
  assertNonNegInt("baseDelayMs", baseDelayMs);
  assertNonNegInt("maxDelayMs", maxDelayMs);

  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    onAttempt?.(attempt + 1, url);
    try {
      const res = await fetch(url, { signal });
      if (!res.ok && isRetryableStatus(res.status) && attempt < retries) {
        lastError = new Error(`HTTP ${res.status}`);
        const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
        await wait(delay, signal);
        continue;
      }
      const text = await res.text();
      return { url, ok: res.ok, status: res.status, bytes: text.length, attempts: attempt + 1 };
    } catch (err) {
      lastError = err;
      if (err.name === "AbortError") throw err;
      if (attempt < retries) {
        const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
        await wait(delay, signal);
        continue;
      }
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
