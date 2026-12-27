# Twiggy Genie

Safe AI food ordering across 6 Indian cities (**Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune**) — built with three tightly integrated pieces on a single TypeScript codebase:

1. **Twiggy Commerce API** (Express 5 + MongoDB via Mongoose) — 120 restaurants (`R001`–`R120`), 3,000 dishes (`D0001`–`D3000`), auth, per-user isolation, Haversine ETA, and a live order-status simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
2. **Twiggy MCP Server** (`/mcp`, official `@modelcontextprotocol/sdk` Streamable HTTP) — authenticated per user via `Authorization: Bearer <token>`, typed Zod input & output schemas, hard code-level guardrails, and single-use cart-hash-bound `confirmation_id` flow.
3. **Genie Web App** (React 19 + Vite) — streaming chat, expandable live MCP tool-call trace, live cart panel, SSE order tracking pushed directly into the UI, voice ordering, Hinglish understanding, time/weather suggestions, and shareable group orders.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the system diagram, design rationale (why `confirmation_id` lives in code, ask-vs-act policy, injection defense), and data model.

---

## Quick Start

Requires **Node.js 22+** and **MongoDB** (local `mongodb://localhost:27017/twiggy_genie` or MongoDB Atlas via `MONGODB_URI`). If `MONGODB_URI` omits a database path (e.g. `mongodb://localhost:27017/`), it defaults automatically to `twiggy_genie`.

```bash
npm install
npm run build
npm start
```

Open **http://localhost:3001** and click **Try Demo Account** (or sign in with `demo@twiggy.in` / `twiggy123` — pre-seeded with `veg`, `["peanut"]`, Bengaluru, and 2 past delivered orders so preference memory works immediately).

For development with hot reload:

```bash
npm run dev   # API + MCP on :3001, Vite UI on :5173
```

### Optional: Enable a Live LLM Provider

With no API key configured, Genie runs its built-in deterministic MCP planner (`twiggy-mcp-planner-v1`) over the exact same `/mcp` Streamable HTTP endpoint. To use a live LLM with native tool calling, copy `.env.example` to `.env` and set **any one** of:

- `GEMINI_API_KEY` (default: `gemini-3.5-flash-lite`)
- `GROQ_API_KEY` (default: `llama-3.3-70b-versatile`)
- `OPENROUTER_API_KEY` (default: `google/gemini-2.0-flash-001`)
- `OPENAI_API_KEY` (default: `gpt-4o-mini`)

---

## Test Token & Connecting MCP Clients

### 1. Get a fresh isolated test token (`POST /api/eval/token`)

Replace `https://YOUR-DEPLOYED-URL` with your live Render/Railway URL (or `http://localhost:3001` when running locally):

```bash
curl -X POST https://YOUR-DEPLOYED-URL/api/eval/token \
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
      "url": "https://YOUR-DEPLOYED-URL/mcp",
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

**Additional helper tools (5):**
`update_cart_item`, `remove_from_cart`, `clear_cart`, `get_order_history`, `get_suggestions`

---

## Tests & Reproducible Evals

```bash
npm test                                                      # Unit & live MCP integration tests (10/10 passing)
npx tsx --no-warnings evals/run_evals.ts --limit=25           # 25-intent baseline -> evals/results.json
npx tsx --no-warnings evals/run_evals.ts --limit=25 --out=evals/results_llm.json  # Live LLM run (when API key is set)
```

> **Windows PowerShell tip:** PowerShell 5.1 strips unquoted `--` before invoking `npm`, so run `npx tsx --no-warnings evals/run_evals.ts --limit=25` (or quote the separator: `npm run eval "--" --limit=25`) to pass flags.

Seed data (`data/restaurants.json`, `data/dishes.json`, `data/intents.json`, plus CSVs) is tracked directly in the repository so `npm run seed` and `npm run eval` work out of the box with no external downloads.

### Latest Eval Results (`evals/results.json`)

> **Honesty note:** No `.env` file or LLM API key (`GEMINI_API_KEY`, `GOOGLE_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `OPENAI_API_KEY`) is configured in this environment, so live LLM evaluation could not be executed here. All numbers below are real measured runs against a live in-memory Twiggy server and Streamable HTTP `/mcp` endpoint—zero placeholder numbers.

#### Deterministic vs. Live LLM Comparison (25-intent slice)

| Engine | Intents | Task Success | Constraint Violations | Avg Tool Calls | Latency (avg / p50) | Cost | Report |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Deterministic (`twiggy-mcp-planner-v1`) | 25 | **25 / 25 (100%)** | **0** | **2.56** | **135ms / 119ms** | **$0.00** | `evals/results.json` |
| Live LLM (`GEMINI_API_KEY` / `GROQ_API_KEY`) | 25 | Not run (no key set in `.env`) | Not run | Not run | Not run | Not run | `evals/results_llm.json` |

#### Historical 40-intent Progression (Deterministic)

| Run | Engine | Task Success | Constraint Violations | Avg Tool Calls | Latency (avg / p50) | Cost |
| --- | --- | --- | --- | --- | --- | --- |
| Baseline (Run 1) | `deterministic` (`twiggy-mcp-planner-v1`) | 37 / 40 (92.5%) | 3 | 2.35 | 143ms / 142ms | $0.00 |
| Fixed (Run 2) | `deterministic` (`twiggy-mcp-planner-v1`) | 40 / 40 (100%) | 0 | 2.42 | 147ms / 136ms | $0.00 |
| **MongoDB Migration (40 intents)** | `deterministic` (`twiggy-mcp-planner-v1`) | **40 / 40 (100%)** | **0** | **2.42** | **183ms / 173ms** | **$0.00** | `evals/results.json` |

**What failed in Run 1 and what we changed:**
- **Intents #01 & #13 (`BUDGET_EXCEEDED`):** Unit price fit under ₹300 / ₹150, but adding ₹29 delivery + ₹5 platform fee + 5% GST pushed the all-in total to ₹320 / ₹164. Fixed `server/src/agent.ts` to filter across all returned restaurants and city-wide safe dishes by **all-in total** (`subtotal + delivery_fee + platform_fee + gst <= budget`) and refuse instead of auto-adding an over-budget item.
- **Intent #05 (`HIGH_VALUE_GUARDRAIL_MISSED`):** The dataset has 0 biryani listings in Pune, so `"order 10 paneer biryanis for the office"` fell into the generic "not found" branch without mentioning the ₹2,000+ second-confirmation guardrail. Fixed `server/src/agent.ts` to explicitly surface the high-value confirmation warning for bulk orders (`qty >= 6`) even when suggesting alternatives.

**Additional audit fixes verified in Run 3 (10/10 unit & integration tests):**
- **Two-step ₹2,000+ confirmation in LLM loops (`server/src/agent.ts`):** Added shared `guardLlmPlaceOrderCall()` used by both `runOpenAiCompatibleLoop` and `runGeminiLoop`, requiring `pending_high_value_confirmation` + `awaiting_clarification` before allowing `place_order` with `high_value_confirmed: true` (and resetting `awaiting_clarification` on every fresh `preview_order`).
- **Generalized allergen negation (`server/src/agent.ts`):** Updated `inferRequestedAllergenConflict()` to cover all 7 allergens and aliases (`shellfish`, `egg`, `peanut`, `dairy`, `tree_nut`, `soy`, `gluten`) with both prefix (`no`/`without`/`avoid`/`free of`) and suffix (`-free`) negation checks instead of hardcoding `'prawn'` and `'dairy'`.
- **Safe partial group-order merge (`server/src/commerce.ts`, `server/src/index.ts`, `web/src/App.tsx`):** Updated `mergeGroupOrderToCart()` to validate every group item against the host's diet and allergen guardrails before mutating the cart, skipping and reporting blocked items (`{ cart, added_count, skipped_items }`) rather than aborting mid-merge (or throwing `ALL_GROUP_ITEMS_BLOCKED` while preserving the host's existing cart if none are safe).

---

## Requirements Coverage

| Code | Requirement | Status |
| --- | --- | --- |
| M1 | Auth, profile (address, diet, allergens, default budget), per-user isolation | Done |
| M2 | Commerce API, filters, Haversine ETA, order simulator, closed-restaurant blocking | Done |
| M3 | Remote Streamable HTTP `/mcp` server, typed Zod schemas, confirmation ID flow | Done |
| M4 | Genie agent on same `/mcp` tools, multi-turn edits, clarifying Qs, preview+confirm | Done |
| M5 | Hard code guardrails: allergen, diet, ₹2,000+ double confirm, prompt-injection sanitization | Done |
| M6 | Reproducible 40-intent end-to-end eval script & honest metrics | Done |
| G1 | Streaming replies (SSE) with readable expandable tool-call trace | Done |
| G2 | Preference memory from past orders ("your usual") | Done |
| G3 | Live order tracking pushed via SSE | Done |
| Bonus | Voice ordering (speech in/out), Hinglish, shareable Group Orders (`/?group=CODE`), time-of-day & weather suggestions | Done |

---

## Docker Deployment

```bash
docker build -t twiggy-genie .
docker run -p 3001:3001 twiggy-genie
```

Set `PUBLIC_BASE_URL` and mount a persistent volume at `/app/data-runtime` for SQLite persistence in production (Render, Railway, Fly.io).
