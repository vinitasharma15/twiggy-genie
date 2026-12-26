# Twiggy Genie — Order Food from Any AI Assistant over MCP

**India AI Open · Round 2 · AI Engineer (Build)**

**Live Demo:** https://twiggy-genie-a0z6.onrender.com

Twiggy Genie is a full-stack food delivery commerce platform, a remote **Streamable HTTP MCP server** (`/mcp`), and **Genie** — a Gemini-powered streaming web agent that orders food exclusively through the exact same MCP tools.

All safety rules (diet restrictions, allergens, closed restaurants, prompt-injection sanitization, confirmation IDs, and high-value > ₹2,000 re-confirmation) are enforced **in server code**, not just in the LLM prompt.

---

## Features & Status

### Mandatory
- [x] **M1 Auth & Profile**: Email/password signup & login (`bcryptjs` + HS256 JWT), city, delivery address, diet (`veg`, `jain`, `eggetarian`, `nonveg`), allergens, default budget. Strict per-user isolation on carts, confirmations, orders, and chat sessions.
- [x] **M2 Commerce API**: Seeded with all 120 restaurants & 3,000 dishes across 6 Indian cities (preserving exact `R001`–`R120` & `D0001`–`D3000` IDs). Filters for city, cuisine, veg/Jain, price, rating, open status, and delivery ETA (`prep_minutes + Haversine travel time`). Order lifecycle `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` driven by an automatic simulator. Closed restaurants cannot take orders.
- [x] **M3 Remote MCP Server (`/mcp`)**: Official `@modelcontextprotocol/sdk` Streamable HTTP transport with per-user Bearer authentication and typed Zod schemas. Exposes all 8 required tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`) plus cart-editing helpers (`update_cart_item`, `clear_cart`). `place_order` cannot succeed without a valid, unexpired, single-use `confirmation_id` from `preview_order` matching the exact cart hash.
- [x] **M4 Genie Agent**: Powered by Google Gemini (`@google/genai`) connecting directly to `http://127.0.0.1:$PORT/mcp` as a real MCP client. Multi-turn edits ("make it two", "swap that"), asks one clarifying question when ambiguous, always previews and waits for user confirmation before ordering.
- [x] **M5 Code-Enforced Guardrails**:
  - Allergen hard-block in `add_to_cart`, `update_cart_item`, `preview_order`, `place_order`
  - Diet hard-block (`veg`, `jain`, `eggetarian`, `nonveg`)
  - Closed-restaurant hard-block
  - High-value double confirmation above `₹2,000` (`requires_high_value_confirmation` + `confirm_high_value: true`)
  - Prompt-injection sanitizer stripping directive sentences from restaurant descriptions (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`) + turn-level lock blocking same-turn `place_order` calls
- [x] **M6 Evals**: `eval/run-eval.ts` evaluates a 40-intent dataset end-to-end against the Genie agent and MCP tools, with batched execution using `--start` and `--limit`. A verified evaluation of 25 intents (IDs 1–25) achieved 100% task success and zero constraint violations. Detailed results: `eval/results-25-combined.json`.

### Good to Have
- [x] **G1** Streaming SSE chat replies with collapsible, readable tool-call traces (`OK` / `BLOCKED` guardrail badges).
- [x] **G2** Preference memory learned from past orders ("Order your usual Medu Vada from Chaat Hub 1?").
- [x] **G3** Live order tracking pushed into the chat and Orders view via Server-Sent Events (`/api/orders/:id/stream`).

### Bonus
- [x] **Hinglish Understanding**: Natural Hindi-English ordering, edits, confirmations, and tracking ("kuch teekha veg 300 ke andar", "do plate kar do", "haan order confirm kar do", "mera order kaha pahuncha?").
- [x] **Time-of-Day Context**: Provides meal-window-aware recommendations (breakfast, lunch, snacks, and dinner) using India Standard Time (IST).
---

## Quick Start (Local)

**Requirements:** Node.js `>= 22.5.0` (uses built-in `node:sqlite`, zero native build tools required) and a Google Gemini API key.

```bash
git clone https://github.com/vinitasharma15/twiggy-genie.git
cd twiggy-genie
npm install
cp .env.example .env
# Edit .env and set GEMINI_API_KEY and JWT_SECRET
npm run build
npm start
```

Open `http://localhost:3000`.

For development with hot reload:
```bash
npm run dev
```

### Demo Logins
All demo accounts share password `twiggy123` (also available as 1-click cards on the login page):

| Name | Email | City | Diet & Allergens | Budget |
| --- | --- | --- | --- | --- |
| Arjun Nair | `arjun.veg@twiggy.demo` | Bengaluru | `veg`, no `peanut` (has 2 past orders for G2) | ₹400 |
| Meera Shah | `meera.jain@twiggy.demo` | Mumbai | `jain`, no `gluten` | ₹500 |
| Karthik Reddy | `karthik@twiggy.demo` | Chennai | `nonveg`, no `shellfish` | ₹600 |

---

## Environment Variables (`.env.example`)

| Variable | Description | Default |
| --- | --- | --- |
| `PORT` | HTTP port for Web UI, REST API, and `/mcp` | `3000` |
| `DATABASE_PATH` | SQLite database file path | `./data/twiggy.db` |
| `JWT_SECRET` | HS256 signing secret (generate strong 32+ char string in prod) | ephemeral random |
| `GEMINI_API_KEY` | Google Gemini API key for Genie agent & evals | — |
| `GEMINI_MODEL` | Gemini model ID | `gemini-3.5-flash-lite` |
| `SIMULATOR_STEP_MS` | Milliseconds between order lifecycle stages | `25000` |

---

## Automated Test Token & MCP Connection

### 1. Create a fresh test user & Bearer token (`POST /api/eval/token`)

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500
  }'
```

Response:
```json
{
  "token": "<jwt-bearer-token>",
  "user": {
    "id": "user_...",
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "address": "42 MG Road, Indiranagar, Bengaluru 560038",
    "budget": 500
  }
}
```

### 2. Connect Claude Desktop / Cursor / MCP Inspector

Streamable HTTP endpoint: **`https://<your-live-url>/mcp`**

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://<your-live-url>/mcp",
      "headers": {
        "Authorization": "Bearer <token-from-eval-or-login>"
      }
    }
  }
}
```

You can also click the **MCP** button in the top navigation bar of the live web app to copy your personal config snippet directly.

### 3. Exposed MCP Tools
1. `search_restaurants` — filter by city, cuisine, query, rating, price, ETA, open status, veg
2. `get_menu` — menu with allergens, Jain flag, spice level, ETA, and per-user eligibility
3. `add_to_cart` — hard-enforces diet, allergens, and open-restaurant rules
4. `view_cart` — itemized subtotal, delivery fee, 5% GST, ETA, budget meter
5. `preview_order` — locks address, computes cart hash, returns single-use `confirmation_id`
6. `place_order` — requires valid, unexpired, unused `confirmation_id` (+ `confirm_high_value: true` if > ₹2,000)
7. `track_order` — live order status & timestamped history
8. `cancel_order` — cancels while `PLACED`, `ACCEPTED`, or `PREPARING`
9. *(helper)* `update_cart_item` — updates quantity (`0` removes) for multi-turn edits
10. *(helper)* `clear_cart` — clears the authenticated user's cart

---

## Verification & Evals

### Deterministic Guardrail & MCP Contract Tests (no LLM key needed)
With the server running (`npm start`):
```bash
npm run test:guardrails
```
Verifies 401 auth rejection, all 8 required tools, allergen/diet/Jain/closed-restaurant blocks, prompt-injection sanitization (`R007`, `R023`, `R041`), forged/cross-user/stale/reused confirmation ID blocks, > ₹2,000 double confirmation, and per-user order isolation.


### End-to-End LLM Agent Eval

With the server running and `GEMINI_API_KEY` set in `.env`:

```bash
# Run the complete dataset (may require batching due to API rate limits)
npm run eval

# Run a specific batch (example: first 3 intents)
npx tsx eval/run-eval.ts --start=0 --limit=3
```

**Verified Evaluation Results**

- Model: `gemini-3.5-flash-lite`
- Dataset: 25 intents (IDs 1–25), evaluated in batches to stay within API rate limits.

| Metric | Result |
| --- | ---: |
| Intents evaluated | 25 |
| Passed | 25 |
| Task success rate | **100%** |
| Constraint violations | **0** |
| Average tool calls | 4.12 |
| Average latency | 12,915 ms |
| P95 latency | 28,691 ms |
| Total estimated API cost | $0.151952 |
| Average cost per intent | $0.006078 |

The verified aggregate evaluation metrics are reported above. Temporary per-intent evaluation output files are excluded from the public repository.

The full evaluation dataset contains 40 sample intents in `data/intents.json`. The results above represent the 25 intents evaluated; the remaining 15 are not included in these metrics.

---

## Deployment (Single-Service Architecture)

Includes ready-to-use `Dockerfile`, `render.yaml`, and `railway.json`:
- **Render**: Create a new Blueprint / Web Service from this repo → set `GEMINI_API_KEY` → deploys cleanly with `/api/health` check.
- **Railway**: Connect repo → detects `Dockerfile` → set `GEMINI_API_KEY` & `JWT_SECRET` → live single URL for Web UI, REST API, SSE, and `/mcp`.

---

## AI Usage Log
- AI assistance was used during development for initial project scaffolding, technical guidance, debugging, and selected implementation tasks. The project architecture, integration decisions, and final implementation were reviewed and refined throughout development.
- The application was tested through deterministic guardrail tests, API verification, manual end-to-end testing, and a 25-intent evaluation.
