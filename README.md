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
- `mapPool` requires a positive integer concurrency.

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
  fetchWithRetry(url, { retries: 2, baseDelayMs: 200, signal })
);
```

## License

MIT
