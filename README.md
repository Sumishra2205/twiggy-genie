# Twiggy Genie

Safe AI food ordering across 6 Indian cities (**Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune**) — built with three tightly integrated pieces on a single TypeScript codebase:

1. **Twiggy Commerce API** (Express 5 + MongoDB/Mongoose) — 120 restaurants (`R001`–`R120`), 3,000 dishes (`D0001`–`D3000`), auth, per-user isolation, Haversine ETA, group orders, and a live order-status simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
2. **Twiggy MCP Server** (`/mcp`, official `@modelcontextprotocol/sdk` Streamable HTTP) — authenticated per user via `Authorization: Bearer <token>`, typed Zod input & output schemas, hard code-level guardrails, single-use cart-hash-bound `confirmation_id` flow, and multi-app dish comparison (`compare_food_options`).
3. **Genie Web App** (React 19 + Vite) — streaming chat with animated typing dots, expandable live MCP tool-call trace, automatic browser GPS detection (with Nominatim reverse-geocoding), inline multi-app Comparison Card, Order Confirmation Card, live cart panel, SSE order tracking, voice ordering, Hinglish understanding, and shareable group orders.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the deployment diagram, MongoDB data model/indexes, and engineering trade-offs.

---

## Quick Start

Requires **Node.js 22+** and **MongoDB** (cloud **MongoDB Atlas** `mongodb+srv://...` or local `mongodb://localhost:27017/twiggy_genie`). If `MONGODB_URI` omits a database path or ends with `/`, it defaults automatically to `twiggy_genie`.

```bash
npm install
cp .env.example .env   # Fill in MONGODB_URI (and optional LLM key)
npm run build
npm start
```

Open **http://localhost:3001** and click **Try Demo Account** (or sign in with **`demo@twiggy.in` / `twiggy123`** — pre-seeded with `veg`, `["peanut"]`, Bengaluru, and 2 past delivered orders so preference memory works immediately).

For development with hot reload:

```bash
npm run dev   # API + MCP on :3001, Vite UI on :5173
```

### Environment Variables (`.env.example`)

Never commit real credentials to git — copy `.env.example` into gitignored `.env` (local) or your Render/Railway dashboard.

| Variable | Required | Default / Example | Notes |
| --- | --- | --- | --- |
| `PORT` | Yes | `3001` | Render/Railway may inject automatically |
| `MONGODB_URI` | Yes (prod) | `mongodb+srv://USERNAME:PASSWORD@CLUSTER_HOST/twiggy_genie?retryWrites=true&w=majority` | Defaults empty DB path to `twiggy_genie`; credentials are always redacted from logs |
| `PUBLIC_BASE_URL` | Recommended | `https://YOUR-DEPLOYED-URL` | Used in shareable group-order links |
| `CORS_ORIGIN` | Optional | `*` | Restrict to your Vercel frontend origin in production |
| `SIMULATOR_STEP_MS` | Optional | `6000` | Auto-advance interval for simulated order statuses |
| `GEMINI_API_KEY` | Optional | *(unset)* | Enables live Gemini tool calling (`GEMINI_MODEL`, default `gemini-3.5-flash-lite`) |
| `GROQ_API_KEY` | Optional | *(unset)* | Alternative LLM (`GROQ_MODEL`, default `llama-3.3-70b-versatile`) |
| `OPENROUTER_API_KEY` | Optional | *(unset)* | Alternative LLM (`OPENROUTER_MODEL`, default `google/gemini-2.0-flash-001`) |
| `OPENAI_API_KEY` | Optional | *(unset)* | Alternative LLM (`OPENAI_MODEL`, default `gpt-4o-mini`) |

> With no LLM API key configured, Genie runs its built-in deterministic MCP planner (`twiggy-mcp-planner-v1`) over the exact same `/mcp` Streamable HTTP endpoint.

---

## Test Token & Connecting MCP Clients

### 1. Get a fresh isolated test token (`POST /api/eval/token`)

Replace `https://YOUR-RENDER-BACKEND.onrender.com` with your live deployed URL (or `http://localhost:3001` locally):

```bash
curl -X POST https://YOUR-RENDER-BACKEND.onrender.com/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Response (`201 Created`):

```json
{
  "token": "twg_...",
  "user": { "id": "usr_...", "diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "default_budget": 500 }
}
```

### 2. Connect Claude Desktop, Cursor, or MCP Inspector

Use the returned `token` as the Bearer header for `/mcp` (or click **Connect MCP** in the web app top bar to copy your live config):

```json
{
  "mcpServers": {
    "twiggy": {
      "url": "https://YOUR-RENDER-BACKEND.onrender.com/mcp",
      "headers": {
        "Authorization": "Bearer twg_YOUR_TOKEN_HERE"
      }
    }
  }
}
```

### 3. MCP Tools Exposed at `/mcp`

**Core required tools (8):**
- `search_restaurants` — filter by city, cuisine, dish keyword, veg/Jain, price, rating, spice level, ETA, open status (respects user profile)
- `get_menu` — full menu annotated with `is_safe_for_user`, `safety_violations`, and sanitized restaurant description warnings
- `add_to_cart` — strictly blocks closed restaurants, diet violations, and user allergens in code
- `view_cart` — itemized cart with delivery fee, platform fee, GST, ETA, and budget flags
- `preview_order` — validates all guardrails and returns a single-use, 10-minute `confirmation_id` bound to the SHA-256 cart hash
- `place_order` — requires a valid, unexpired, unused `confirmation_id` (plus `high_value_confirmed: true` when total > ₹2,000)
- `track_order` — live status & full lifecycle history (owner-only)
- `cancel_order` — cancel before `OUT_FOR_DELIVERY` / `DELIVERED` (owner-only)

**Additional helper tools (6):**
`compare_food_options`, `update_cart_item`, `remove_from_cart`, `clear_cart`, `get_order_history`, `get_suggestions`

> **Transparency note on `compare_food_options`:** **Twiggy** quotes use real live DB billing (`is_simulated: false`). **Zomato, Swiggy, and ONDC** fee, discount, and ETA deltas are **simulated estimates** (`is_simulated: true`) for side-by-side comparison — live checkout always executes on Twiggy.

---

## Tests & Reproducible Evals

Seed data (`data/restaurants.json`, `data/dishes.json`, `data/intents.json`, plus CSVs) is tracked directly in the repository so `npm run seed` and `npm run eval` work out of the box.

```bash
npm test                                                      # 13/13 unit & MongoDB MCP integration tests
npx tsx --no-warnings evals/run_evals.ts --limit=25           # 25-intent eval -> evals/results.json
npx tsx --no-warnings evals/run_evals.ts --limit=25 --out=evals/results_llm.json  # Live LLM eval
```

> **Windows PowerShell tip:** PowerShell 5.1 strips unquoted `--` before invoking `npm`, so run `npx tsx --no-warnings evals/run_evals.ts --limit=25` (or quote `"--"`).

### AI Usage & Eval Log

> **Honesty note:** No placeholder numbers are included below. All recorded runs used an isolated database and live Streamable HTTP `/mcp` server. Set `GEMINI_API_KEY` (or `GROQ_API_KEY`) and run with `--out=evals/results_llm.json` to benchmark a live LLM on the exact same harness.

| Run | DB | Engine | Intents | Task Success | Constraint Violations | Avg Tool Calls | Latency (avg / p50) | Cost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Baseline (Run 1) | SQLite | `deterministic` (`twiggy-mcp-planner-v1`) | 40 | 37 / 40 (92.5%) | 3 | 2.35 | 143ms / 142ms | $0.00 |
| Fixed (Run 2) | SQLite | `deterministic` (`twiggy-mcp-planner-v1`) | 40 | 40 / 40 (100%) | 0 | 2.42 | 147ms / 136ms | $0.00 |
| Post-Audit (Run 3) | SQLite | `deterministic` (`twiggy-mcp-planner-v1`) | 40 | 40 / 40 (100%) | 0 | 2.42 | 183ms / 179ms | $0.00 |
| 25-intent Baseline | SQLite | `deterministic` (`twiggy-mcp-planner-v1`) | 25 | 25 / 25 (100%) | 0 | 2.56 | 135ms / 119ms | $0.00 |
| **MongoDB (Latest)** | **MongoDB** | `deterministic` (`twiggy-mcp-planner-v1`) | **40** | **40 / 40 (100%)** | **0** | **2.42** | **183ms / 173ms** | **$0.00** |
| Live LLM (`evals/results_llm.json`) | MongoDB | `gemini-3.5-flash-lite` | 25 | Not yet benchmarked in CI | — | — | — | — |

**What failed in Run 1 and what changed:**
- **Intents #01 & #13 (`BUDGET_EXCEEDED`):** Unit price fit under ₹300 / ₹150, but delivery + platform fee + GST pushed the all-in total over budget (₹320 / ₹164). Fixed `server/src/agent.ts` to filter by **all-in total** and refuse rather than auto-adding over-budget items.
- **Intent #05 (`HIGH_VALUE_GUARDRAIL_MISSED`):** The dataset has 0 biryani listings in Pune, so `"order 10 paneer biryanis for the office"` skipped the ₹2,000+ warning. Fixed to explicitly surface the high-value double-confirmation guardrail on bulk orders (`qty >= 6`).
- **Live Gemini integration fixes:** Updated deprecated `gemini-2.0-flash` / `gemini-2.5-flash` defaults to **`gemini-3.5-flash-lite`**, added recursive `sanitizeSchemaForGemini()` to strip Zod `exclusiveMinimum` fields rejected by Gemini's REST schema, added retry on transient `429`/`5xx`, and added a final `functionCallingConfig: { mode: 'NONE' }` synthesis turn.
- **Audit hardening:** Shared `guardLlmPlaceOrderCall()` enforces two-step >₹2,000 confirmation in both `runOpenAiCompatibleLoop` and `runGeminiLoop`; generalized `inferRequestedAllergenConflict()` across all 7 allergens and aliases; updated `mergeGroupOrderToCart()` to skip/report unsafe dishes instead of aborting mid-merge.

---

## Requirements Coverage

| Code | Requirement | Status |
| --- | --- | --- |
| M1 | Auth, profile (address, lat/lng, diet, allergens, default budget), per-user isolation | Done |
| M2 | Commerce API, filters, Haversine ETA, order simulator, closed-restaurant blocking | Done |
| M3 | Remote Streamable HTTP `/mcp` server, typed Zod schemas, single-use confirmation ID | Done |
| M4 | Genie agent on `/mcp`, location-first compare flow, multi-turn edits, preview+confirm | Done |
| M5 | Code-level guardrails: allergen, diet, ₹2,000+ double confirm, prompt-injection sanitization | Done |
| M6 | Reproducible 40-intent end-to-end eval script & honest metrics (`evals/results.json`) | Done |
| G1 | Streaming replies (SSE) with animated typing indicator & expandable tool-call trace | Done |
| G2 | Preference memory from past orders ("your usual") | Done |
| G3 | Live order tracking pushed via SSE | Done |
| Bonus | Voice ordering (speech in/out), Hinglish, shareable Group Orders (`/?group=CODE`), time/weather suggestions, automatic GPS location detection, multi-app price/ETA comparison *(Zomato/Swiggy/ONDC quotes are simulated)* | Done |

---

## Production Deployment (Split Vercel + Render + MongoDB Atlas)

### 1. Backend on Render (Docker / Node 22)
Uses [Dockerfile](Dockerfile). Set these environment variables in Render:
- `NODE_ENV=production`
- `PORT=3001` (or Render's injected port)
- `MONGODB_URI=mongodb+srv://...` (MongoDB Atlas URI targeting `twiggy_genie`)
- `PUBLIC_BASE_URL=https://YOUR-RENDER-BACKEND.onrender.com`
- `CORS_ORIGIN=https://YOUR-VERCEL-FRONTEND.vercel.app`
- Optional: `GEMINI_API_KEY`, `GEMINI_MODEL=gemini-3.5-flash-lite` (or `GROQ_API_KEY` / `OPENROUTER_API_KEY` / `OPENAI_API_KEY`)

### 2. Frontend on Vercel (`vercel.json`)
[vercel.json](vercel.json) builds `dist/web` via `npm run build:web`, rewrites `/api/:path*` and `/mcp` to your Render backend, and falls back all SPA routes to `/index.html`. Replace `https://YOUR-RENDER-BACKEND.onrender.com` in `vercel.json` with your live Render URL before deploying.

### 3. Smoke-test seeding against Atlas (without writing secrets to disk)
```powershell
$env:MONGODB_URI = "mongodb+srv://USERNAME:PASSWORD@CLUSTER_HOST/twiggy_genie?retryWrites=true&w=majority"
npm run seed
Remove-Item Env:MONGODB_URI
```
