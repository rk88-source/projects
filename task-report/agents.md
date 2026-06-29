- Use TypeScript for all new files
- Follow the repository pattern for data access
- Keep components under 200 lines

## Deploy & Server
- Server ID: `cd5562f4-b7b7-4368-916f-6eb376e85305` (bc-micro, ru-central1-a)
- Gateway URL: `https://app-df99a9a32129.vibecode.bitrix24.tech`
- Access policy: PUBLIC
- Portal apps: `eb4c696a-...` (v1), `a7e8f0ea-...` (v2)
- Deploy: `scripts/deploy.ps1` — base64 archive via `source.content`
- Runtime: node20, port 3000, systemd service `app` (actual Node.js v18.19.1 on host)
- Undici Agent `{ connections: 200 }` set globally via `createRequire` hack; silently falls back to default pool on error

## Performance (as of 2026-06-10)
- **Full May (01-31) cold**: ~10s via gateway ✓ (within ~15-20s gateway timeout)
- **Full May (01-31) warm**: ~10s (cache populated, same because period fetch dominates)
- **June 1 (22 rows) small**: ~1.5s via gateway
- **No entries period**: ~0.7s
- **Cross-year (Dec-Jan)**: ~28s cold (more tasks, cache unused)
- **Key bottleneck**: Vibecode API limits concurrent requests to ~10 per client, each request ~300-760ms

## Architecture
- **Period fetch** (`fetchTimeEntriesInParallel`): split date range into 5 sub-ranges (~10 days each), fetch each via parallel `getList` chains. Covers the queried date range.
- **Total hours** (`loadTotalSeconds`): per-task endpoint `GET /v1/tasks/{taskId}/time` (returns ALL time entries for task, no pagination). Uses `mapLimit(concurrency=10)` to respect API limit. In-memory cache (5min TTL, keyed by taskId).
  - Avoided: parallel list approach (`fetchTimeEntriesInParallel("2026-01-01", "2026-12-31")`) — incorrect because tasks from 2026 may have entries in 2025
  - Avoided: `Promise.all` with 50 concurrent — overloads API, connection queueing adds latency
  - Avoided: HTTP/2 multiplexing — Vibecode API server does NOT support HTTP/2 (confirmed via curl), only HTTP/1.1
- **Task details**: via batch API, 50 tasks per chunk
- **User names**: via batch API, handles both `{id,name,lastName}` (lowercase) and `[{ID,NAME,LAST_NAME}]` (uppercase) response formats
- **Date presets**: 4 buttons (current/last week/month) in the HTML form

## Key files
- `src/services/report.ts` — `buildReport()`, `fetchTimeEntriesInParallel()`, `loadTotalSeconds()` (per-task endpoint + cache + mapLimit(10)), `loadUsers()`, `formatUserName()`
- `src/vibecode/client.ts` — `getList()`/`getRawList()` with pagination, `batch()`, `batchGetTasks()`, undici Agent init
- `src/server.ts` — Express server, `/api/report`, `/api/config`, `/api/departments`
- `public/index.html` — filter form with date presets
- `public/app.js` — `getWeekRange()`, `getMonthRange()`, `applyPeriod()`
- `public/styles.css` — `.btn-preset`, `.period-presets`

## Current Status
- ✅ Basic report with factPeriodHours / factTotalHours
- ✅ Correct executor names (Фамилия Имя)
- ✅ Date presets (4 buttons)
- ✅ Per-task time endpoint for accurate totalSeconds (includes all years)
- ✅ mapLimit(10) concurrency control to match API limit
- ✅ In-memory cache (5min) for per-task time entries
- ✅ Full May passes gateway timeout (~10s)
- ❌ HTTP/2 attempt — not supported by API (HTTP/1.1 only)
