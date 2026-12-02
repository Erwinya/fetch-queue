# fetch-queue

Demonstrates concurrent Fetch jobs with a concurrency pool, retries, and AbortController cancellation.

## Status

Queue helpers, retry policy, unit tests, accessible demo, and CI.

## Screenshot

![Fetch Queue demo](docs/demo.png)

## Run

```powershell
python -m http.server 5183
```

Then open http://localhost:5183

Uses public httpbin.org endpoints for demos.

Abort all uses `AbortController` to cancel in-flight requests and stop the pool.

## Retry policy

- Retries network failures, HTTP `429`, and `5xx`.
- Does not retry other `4xx` responses.
- Delay: `min(maxDelayMs, baseDelayMs * 2^attempt)` (exponential backoff).
- For `429`, prefers the `Retry-After` header (seconds or HTTP-date), capped at 60s.
- Optional `timeoutMs` aborts a single attempt; remaining retries still run unless the caller signal aborts.
- `mapPool` requires an array of items and a positive integer concurrency.

## Test

```powershell
node --test test/queue.test.mjs
node --check js/queue.js
node --check js/app.js
```

## Module

```js
import { mapPool, fetchWithRetry } from "./js/queue.js";

const results = await mapPool(urls, 3, (url, _i, signal) =>
  fetchWithRetry(url, { retries: 2, baseDelayMs: 200, timeoutMs: 5000, signal })
);
```

## License

MIT
