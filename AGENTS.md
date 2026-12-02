# DataPrime Extension — Architecture, Amazon Data Design & Agent Handbook

DataPrime is a zero-dependency Manifest V3 Google Chrome extension that scrapes, itemizes, aggregates, and visualizes Amazon transaction histories directly in the browser. It supports Amazon's modern Next.js / React Native for Web infinite-scroll payments page alongside legacy paginated layouts, itemizes individual order lines (physical goods, digital subscriptions, and Fresh/Whole Foods UFF grocery receipts), deduplicates split-shipment charges, and renders interactive spending analytics in a glassmorphic dashboard.

---

## 📂 Codebase & Folder Layout

DataPrime operates purely on native Web and Chrome Extension APIs (zero runtime npm dependencies; dev tooling uses Bun, Prettier, ESLint, and go-task):

```
dataprime/
├── manifest.json                 # Manifest V3 config (permissions, service worker, content scripts)
├── theme.js                      # Shared light/dark/system theme controller (popup + dashboard)
├── content.js                    # Content script orchestrator, scrape loop & CommonJS test bridge
├── content-scripts/              # Loaded sequentially before content.js in manifest.json
│   ├── utils.js                  # Shared scrapingState, sleep(), safeISO(), isElementVisible()
│   ├── hud.js                    # Glassmorphic in-page progress HUD & dynamic tab title updater
│   ├── parser.js                 # Transaction card parsing, scroll container & pagination helpers
│   └── itemizer.js               # 5-worker parallel order receipt fetcher, DOM/regex & summary parsers
├── background.js                 # MV3 Service Worker (ES module): auth check, tab & state lifecycle
├── background/
│   └── demo-data.js              # Synthetic transaction generator for demo/dashboard testing
├── popup/
│   ├── popup.html                # Toolbar popup UI (date presets, scrape controls, demo seed)
│   ├── popup.css                 # Glassmorphic popup styles
│   └── popup.js                  # Popup state sync, preset logic & background message triggers
├── dashboard/
│   ├── preload.js                # Pre-paint theme loader to prevent flash of unstyled theme
│   ├── results.html              # Analytics dashboard markup
│   ├── results.css               # Dashboard styles (dark/light theme tokens)
│   ├── results.js                # Filters, KPI engine, transaction table & detail drawers
│   ├── charts.js                 # Programmatic SVG charts (monthly bars, cumulative trend)
│   └── exporters.js              # Blob Object URL CSV & JSON exporters
├── tests/
│   ├── fixtures/                 # Sanitized Amazon HTML snapshots (RNW, legacy, physical/digital/UFF receipts)
│   ├── helpers/
│   │   └── dom-env.js            # happy-dom Window, Chrome API mocks, fast virtual timers & card builders
│   ├── parser.test.js            # Unit tests for parsing, payment methods, summaries & pagination helpers
│   ├── scraper-loop.test.js      # Real-DOM E2E tests for infinite scroll, date bounds & legacy pagination
│   └── itemizer.test.js          # Real DOMParser & 5-worker parallel itemizer tests (cache + auth expiry)
├── scripts/
│   └── update-manifest-version.js # Syncs semantic-release version into manifest.json
├── eslint.config.js              # ESLint 9 flat config (must list all shared content-script globals)
├── Taskfile.yaml                 # Standardized lint, fix, test, check, and build tasks
└── AGENTS.md                     # This architecture & maintenance handbook
```

> [!IMPORTANT]
> **Content Script Global Sharing Model**: Manifest V3 injects `content-scripts/utils.js`, `hud.js`, `parser.js`, `itemizer.js`, and `content.js` sequentially into the same isolated world (`run_at: "document_idle"`). They share top-level functions and `var scrapingState` without ES module imports. Whenever you add a new cross-file function or constant in `content-scripts/`, you MUST:
>
> 1. Export it from that file's CommonJS `if (typeof module !== "undefined")` block.
> 2. Re-bind/re-export it in `content.js` if tests or `content.js` consume it.
> 3. Declare it as `"readonly"` (or `"writable"` for shared state) in `eslint.config.js` globals.

---

## 🧩 End-to-End Architecture & Lifecycle

```mermaid
sequenceDiagram
    participant P as Popup (popup.js)
    participant B as Service Worker (background.js)
    participant A as Amazon Tab (content.js)
    participant S as chrome.storage.local
    participant D as Dashboard (results.js)

    P->>B: LAUNCH_BACKGROUND_SCRAPE (startDate, endDate, fetchItemized)
    B->>B: checkAmazonAuth() via credentialed fetch
    alt Not authenticated
        B-->>P: SCRAPE_STATE_CHANGED (ERROR)
        B->>A: Open active login tab (/cpe/yourpayments/transactions)
    else Authenticated
        B->>A: Open inactive background tab (/cpe/yourpayments/transactions)
        A->>B: CONTENT_SCRIPT_READY
        B->>A: START_SCRAPE (startDate, endDate, fetchItemized)
        A->>S: Save activeScrapeSession
        loop Until endDate/startDate bound or end of history
            A->>A: waitForTransactions() → parse cards → triggerInfiniteScroll() / nextButton.click()
            A->>B: SCRAPE_STATUS (RUNNING)
        end
        opt fetchItemized === true
            A->>A: runItemizationInContentScript() (CONCURRENCY=5, cache-backed)
            A->>B: SCRAPE_STATUS (ITEMIZING)
        end
        A->>S: Clear activeScrapeSession
        A->>B: SCRAPE_FINISHED (transactions)
        B->>B: Close background tab
        B->>S: Merge by tx.id, sort descending, persist transactions
        B->>D: Open or focus dashboard/results.html
        D->>S: Read transactions & render KPIs/charts
    end
```

### Message Passing Protocol

| Action                     | Sender → Receiver              | Purpose                                                                                                      |
| -------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `GET_SCRAPE_STATE`         | Popup / Dashboard → Background | Fetches current `activeScrape` snapshot on open.                                                             |
| `LAUNCH_BACKGROUND_SCRAPE` | Popup → Background             | Verifies auth, opens inactive transactions tab, tracks `activeScrape.tabId`.                                 |
| `CONTENT_SCRIPT_READY`     | Content → Background           | Deterministic handshake confirming content script loaded in `activeScrape.tabId`.                            |
| `CHECK_SCRAPE_TAB`         | Content → Background           | Prevents resuming `activeScrapeSession` on unrelated Amazon tabs the user opens manually.                    |
| `START_SCRAPE`             | Background → Content           | Starts `handleStartScrape()` with `{ startDate, endDate, fetchItemized }`.                                   |
| `SCRAPE_STATUS`            | Content → Background           | Reports `RUNNING`, `ITEMIZING` (monotonic progress guard), or `ERROR` (auto-opens login tab on auth expiry). |
| `SCRAPE_FINISHED`          | Content → Background           | Delivers final transactions array; triggers `finalizeScraping()`.                                            |
| `STOP_SCRAPE`              | Popup → Background → Content   | Aborts scrape, clears `activeScrapeSession`, removes background tab.                                         |
| `RESET_SCRAPE_STATE`       | Popup / Dashboard → Background | Resets `activeScrape` back to `IDLE`.                                                                        |
| `SEED_DEMO_DATA`           | Popup / Dashboard → Background | Generates synthetic dataset via `background/demo-data.js`.                                                   |
| `SCRAPE_STATE_CHANGED`     | Background → Popup / Dashboard | Broadcasts live state updates and persists `backgroundActiveScrape`.                                         |

### `chrome.storage.local` Keys & Data Schema

| Key                                | Owner                          | Description                                                                                                                                   |
| ---------------------------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `transactions`                     | `background.js` / `dashboard/` | Master merged array of transaction objects, sorted descending by `date`. Also read by `itemizer.js` as an itemization cache keyed by `tx.id`. |
| `lastScraped`                      | `background.js`                | ISO timestamp of last completed scrape.                                                                                                       |
| `scrapeStartDate`, `scrapeEndDate` | `background.js`                | Date bounds of the most recent scrape run.                                                                                                    |
| `activeScrapeSession`              | `content.js`                   | Persisted `scrapingState` for surviving legacy full-page reloads.                                                                             |
| `backgroundActiveScrape`           | `background.js`                | Persisted `activeScrape` for surviving MV3 service worker suspension.                                                                         |

**Transaction Object Schema** (produced by `parseTransactionElement()` and enriched by `itemizer.js`):

```json
{
  "id": "112-1234567-8901234-2026-12-02-55.20-0",
  "baseKey": "112-1234567-8901234-2026-12-02-55.20",
  "date": "2026-12-02",
  "paymentAmount": 55.2,
  "description": "AMZN Mktp US (Order #112-1234567-8901234)",
  "orderId": "112-1234567-8901234",
  "orderDetailsUrl": "https://www.amazon.com/gp/your-account/order-details?orderID=112-1234567-8901234",
  "paymentMethod": "Visa (*4242)",
  "elementText": "...",
  "items": [
    {
      "title": "Product Name",
      "url": "https://www.amazon.com/gp/product/B078123456",
      "asin": "B078123456",
      "price": 50.0,
      "quantity": 1,
      "imageUrl": "https://...",
      "seller": "Amazon.com"
    }
  ],
  "summary": {
    "orderSubtotal": 50.0,
    "shippingHandling": 0.0,
    "orderTax": 5.2,
    "orderTotal": 55.2,
    "refundSubtotal": 0.0,
    "refundTax": 0.0,
    "refundTotal": 0.0
  }
}
```

- **Sign convention**: Charges are stored as **positive** `paymentAmount` (e.g. `55.2`); refunds are stored as **negative** `paymentAmount` (e.g. `-17.56`) and carry a `-R` suffix on `id` (e.g. `...-0-R`).
- **Split-shipment deduplication**: Identical charges on the same order/day/amount get sequential occurrence suffixes (`-0`, `-1`, `-2`) so multiple split charges are retained without colliding during `txMap` merging in `background.js`.

---

## 🛒 Design of Amazon's Data & DOM

Amazon's payments and order pages span multiple generations of internal frontend stacks. DataPrime is built to handle all of them gracefully.

### 1. Payments Transactions Page (`/cpe/yourpayments/transactions`)

#### A. Modern Architecture — Next.js + React Native for Web (Iris / APX) — _Current Production_

Amazon migrated `/cpe/yourpayments/transactions` to a Next.js SPA rendered with **React Native for Web** (`css-g5y9jx`, atomic `r-*` utility classes) inside `#cpefront-mpo-widget`.

**DOM Hierarchy:**

```
div#a-page
├── [Header / Nav Widget]
│   └── div#__next  ⚠️ PITFALL #1: Separate #__next root!
│       └── div.css-g5y9jx.r-150rngu[data-testid="tablist"][role="tablist"]  (54px horizontal tablist)
└── div#cpefront-mpo-widget
    └── div#__next
        └── div[data-testid="LoadingViewFacadeTestID"]
            └── div.r-zh076v.r-sa2ff0.r-is05cd  (height: 100vh)
                └── div.r-13awgt0  (flex: 1)
                    └── div.css-g5y9jx.r-150rngu.r-eqz5dr.r-16y2uox.r-1wbh5a2.r-11yh6sk.r-1rnoaur.r-agouwx  ← TRUE ScrollView
                        └── div.css-g5y9jx.r-14lw9ot...  (growing content wrapper; 1620px → 3200px → 4780px)
                            ├── a[data-testid="transaction-link"][href="#"]  (Card 0)
                            ├── a[data-testid="transaction-link"][href="#"]  (Card 1)
                            └── ... (appended in place; NOT virtualized)
```

**Critical Technical Facts & Pitfalls:**

1. **Dual `#__next` Pitfall**: The page embeds **two** `#__next` containers. The earlier header widget contains a horizontal `div.r-150rngu` with `data-testid="tablist"`. Never use an unscoped `document.querySelector("#__next div.r-150rngu")` — it will return the 54px tablist instead of the transaction list. `findScrollContainer()` walks **up** from `[data-testid="transaction-link"]` to locate the enclosing vertically scrollable container (`overflow-y: auto` / `.r-1rnoaur`) and explicitly skips any element with `role="tablist"` or `data-testid="tablist"`.
2. **Nested Scroll vs. Window Scroll**: Scrolling `window` / `#a-page` does **not** load new transactions. Infinite loading is driven exclusively by scrolling the inner `ScrollView` (`.r-1rnoaur { overflow-y: auto; }`, `.r-11yh6sk { overflow-x: hidden; }`, `.r-150rngu { -webkit-overflow-scrolling: touch; }`) or calling `lastCard.scrollIntoView({ block: "end" })`.
3. **Append-Only Infinite Scroll**: Initial load renders **20** cards. Scrolling near the bottom fires:
   ```
   POST https://www.amazon.com/payments-portal/data/iris/live/v1/data/manage/get-transactions
   ```
   Each response returns JSON (`{ type: "GetTransactions", responseCode: "success", displayResponse: { transactionsList: [...] } }`) with **10** transactions (often 2 batches of 10 per scroll = +20 items). Cards are **appended** in place (`20 → 40 → 60`) without removing earlier cards.
   - `startScrapingLoop()` tracks `processedDomCount` and `lastProcessedElement` to parse **only newly appended cards** (`O(N)` total instead of `O(N³)` re-scraping).
   - `pollForScrollUpdate()` waits strictly for `getTransactionElements().length > prevCount` (never resolving on `scrollHeight`-only changes like loading spinners) and nudges `scrollTop` slightly up then back to `scrollHeight` + `scrollIntoView` on retries so React Native Web's `VirtualizedList` `onEndReached` re-fires reliably.
4. **Transaction Card DOM & Newline Spacers**:
   Every card is `<a href="#" data-testid="transaction-link">` (real order URLs are NOT in `href`; they are reconstructed from `orderId`). Between inline `<span>` nodes, React Native Web inserts `<div style="display:inline-flex;...width:4px"></div>` spacers, which cause `el.innerText` to insert **newlines** around `·` and `••••`:
   ```text
   Dec 02, 2026
   ·
   AMZN Mktp US
   Visa
   ••••
   4242
   Order #112-1234567-8901234
   -$55.20
   Pending
   ```
   - **Merchant**: Extracted from the line immediately after standalone `"·"` (or after inline `"·"`), ensuring non-"Amazon" merchants like `Whole Foods Market` are preserved so grocery routing triggers properly.
   - **Payment Method**: Queried from `[data-testid="method-details-text-wrapper"]` with whitespace collapsed, and `parsePaymentMethod()` prioritizes `/[•*]+\s*(\d{4})\b/` so it never accidentally grabs the 4-digit year (e.g. `2026`) from the date line.
   - **Refunds**: Displayed with a leading `+` (e.g. `+$17.56`) and status text `Refunded` (green text `rgb(11, 123, 60)`).
5. **Date-Range Filtering with Infinite Scroll**: Because transactions are ordered newest-first, scraping a historical range (e.g., last month) skips newer batches (`txTime > filterEndTs`). `startScrapingLoop()` tracks `skippedNewerCount` and only increments `consecutiveEmptyPages` when a batch yields neither added transactions nor newer-than-`endDate` skips.

#### B. Legacy Architecture — AUI Server/AJAX Paginated List — _Preserved Fallback_

Older Amazon regional/account rollouts use `.apx-transactions-line-item-component-container` cards with `<input name="*DefaultNextPageNavigationEvent*">` / `.a-pagination .a-last a` buttons:

- When `findScrollContainer()` returns `null`, `startScrapingLoop()` automatically falls back to `findPreviousButton()` (to navigate back to Page 1), `findNextButton()`, and `pollForAjaxUpdate()`.
- Loop protection checks disabled attributes/classes (`isElementDisabled()`) and full-page `baseKey` hash equality (`isPageIdentical`).
- If Amazon redirects `/cpe/yourpayments/transactions` to `/cpe/yourpayments/overview` mid-session, `content.js` detects `activeScrapeSession.active` and redirects back to `/cpe/yourpayments/transactions`.

### 2. Order Details & Receipt Pages (Itemization in `content-scripts/itemizer.js`)

Because transaction cards only list order IDs and totals, `runItemizationInContentScript()` fetches each order's detail HTML same-site (`credentials: "include"`) using a staggered 5-worker pool (`CONCURRENCY = 5`) with randomized delays (`1.2s–2.8s`) and local cache lookups (`chrome.storage.local["transactions"]`):

| Order Type                                    | Detection Rule                                                                                           | Receipt URL                                                                                                                              | Parsing Notes                                                                            |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| **Standard Physical**                         | Default (`111-...`–`114-...`)                                                                            | `https://www.amazon.com/gp/your-account/order-details?orderID=${orderId}`                                                                | Primary DOM blocks: `.yohtmlc-item`, `.a-fixed-left-grid`, or product-link ancestors.    |
| **Digital / Subscription**                    | `orderId` starts with `D` (e.g. `D01-...`)                                                               | `https://www.amazon.com/your-orders/order-details?orderID=${orderId}`                                                                    | Generates synthetic ASIN `digital-${orderId}-${idx}` when no 10-char ASIN exists.        |
| **Grocery (Fresh / Whole Foods / Prime Now)** | Description contains `fresh`, `whole foods`, `grocery`, `groceries`, `prime now` or URL contains `/uff/` | `https://www.amazon.com/uff/your-account/order-details/ref=ppx_hzod_rd_dt_b_fresh_uff_rd?_encoding=UTF8&orderID=${orderId}&page=itemmod` | Force-rewritten even if a standard order link was present so full UFF itemization loads. |

- **Order Summary (`parseOrderSummary()`)**: Extracts `Item(s) Subtotal`, `Shipping & Handling`, `Estimated tax`, `Grand Total`, and decodes embedded JSON/HTML inside `data-a-popover` attributes for `Item(s) refund`, `Tax refund`, and `Refund Total`.
- **Regex Fallback (`parseOrderDetailsHtmlRegexFallback()`)**: If `DOMParser` selectors yield zero items, slices the raw HTML around product/digital links into bounded context windows to extract title, ASIN, price, quantity, seller, and image URL.
- **Promo / Ad Filtering (`isPromotionalItem()`)**: Strips `$0.00` cross-sell blocks (e.g., "Amazon Secured Card", Prime Video recommendations) that Amazon injects into order detail pages.

---

## 🔧 Playbook: Investigating & Fixing Amazon Breaking Changes

Amazon periodically A/B tests and redesigns `/cpe/yourpayments/transactions` and order detail pages. Follow this workflow whenever scraping, pagination/scrolling, or itemization breaks:

### Step 1: Inspect the Live Authenticated Page

Open `https://www.amazon.com/cpe/yourpayments/transactions` in an authenticated browser (via Chrome DevTools or browser inspection tooling) and gather **concrete DOM facts** before editing any code:

1. **Identify transaction card elements**:
   - Check counts for `[data-testid="transaction-link"]`, `.apx-transactions-line-item-component-container`, and `[data-testid*="transaction"]`.
   - Capture the **exact `outerHTML` and `innerText`** of at least:
     - 1 normal charge card (Pending or Charged),
     - 1 refund card (`+$` / `Refunded`),
     - 1 non-standard merchant card (e.g., Whole Foods / Fresh / `D01-` digital order) if present.
   - Check whether card `<a>` links carry real `orderID=` URLs or `href="#"`.
2. **Determine the pagination / loading mechanism**:
   - Check whether traditional pagination controls exist (`input[name*="NextPage"]`, `.a-pagination`, `"Load more"` button — beware unrelated buttons like `#rufus-load-more-history-button` in the navbar!).
   - Walk **up** from the first transaction card to inspect every ancestor's `tagName`, `id`, `className`, `data-testid`, `role`, `overflowY`, `scrollHeight`, and `clientHeight`.
   - Check for multiple `#__next` roots, `<iframe>` wrappers, or Shadow DOM hosts.
3. **Empirically verify what triggers loading the next batch**:
   - Test scrolling the **window** vs. the **inner scroll container** (`scrollTop = scrollHeight` + `scroll` event) vs. `lastCard.scrollIntoView({ block: "end" })`.
   - Run **at least 2 consecutive loads** and verify:
     - Does the DOM **append** items (`20 → 40 → 60`), **replace** items (`20 → 20`), or **virtualize** (remove top items as you scroll down)?
     - If Amazon ever switches to **windowed virtualization** (removing top DOM nodes during scroll), incremental slicing by `processedDomCount` will need to switch to a `WeakSet`/seen-key window tracker instead of assuming monotonic `domElements.length` growth.
4. **Inspect Network Traffic & Console**:
   - Filter XHR/fetch requests triggered on scroll/click (currently `POST /payments-portal/data/iris/live/v1/data/manage/get-transactions`).
   - Note response schema, batch size (e.g. 10 vs 20), and any new headers/auth tokens.
   - Check the Console for `[DataPrime HUD]` logs or `DataPrime:` warnings — the HUD logs every selector match, scroll trigger, and stop condition.

### Step 2: Check Common Failure Modes

| Symptom                                        | Likely Cause                                                                                                                                                                    | Where to Look                                                                                                                |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Stops after 20 transactions                    | `findScrollContainer()` returned `null` or matched the wrong container (e.g. header `tablist`), or Amazon renamed RNW scroll classes (`r-1rnoaur` / `r-11yh6sk` / `r-150rngu`). | `findScrollContainer()` in `content-scripts/parser.js`; `triggerInfiniteScroll()` & `pollForScrollUpdate()` in `content.js`. |
| Stops early on past date ranges                | `consecutiveEmptyPages` incremented while skipping transactions newer than `endDate`.                                                                                           | `skippedNewerCount` check in `startScrapingLoop()` (`content.js`).                                                           |
| Wrong card last-4 digits (e.g. `Visa (*2026)`) | `parsePaymentMethod()` matched a 4-digit year before the card suffix due to changed separator/whitespace.                                                                       | `parsePaymentMethod()` & `methodEl` lookup in `content-scripts/parser.js`.                                                   |
| Missing merchant / broken grocery UFF routing  | Card `innerText` separator changed (e.g., `·` removed or moved) so `merchantLine` fell back to `"Order #..."`.                                                                  | `parseTransactionElement()` in `content-scripts/parser.js`.                                                                  |
| 0 items itemized or wrong prices               | Order Details HTML structure changed, or auth expired (redirected to `/ap/signin`).                                                                                             | `parseOrderDetailsHtml()`, `parseOrderDetailsHtmlRegexFallback()`, `parseOrderSummary()` in `content-scripts/itemizer.js`.   |
| ESLint `no-undef` errors after adding helpers  | New shared function in `content-scripts/` not added to ESLint globals.                                                                                                          | `eslint.config.js` `languageOptions.globals`.                                                                                |

### Step 3: Implement & Verify Safely

1. **Keep backward compatibility**: Add new selectors ahead of legacy selectors rather than deleting legacy fallbacks, since Amazon rolls out UI changes gradually across accounts and regions.
2. **Mirror real live HTML/text in fixtures & tests**: Update or add sanitized HTML snapshots in `tests/fixtures/` and add real-DOM regression tests in `tests/scraper-loop.test.js`, `tests/itemizer.test.js`, or `tests/parser.test.js` using `tests/helpers/dom-env.js` (`happy-dom`). Never commit real PII, order IDs, or card digits — use synthetic values only.
3. **Run full checks**:
   ```bash
   task fix    # Prettier + ESLint auto-fix
   task check  # Manifest JSON check + file integrity + Prettier + ESLint + Bun unit tests
   task build  # Optional: rebuild dataprime-extension.zip when packaging
   ```
4. **Live Chrome verification**: Click **Reload** (↻) on DataPrime in `chrome://extensions/`, refresh the Amazon transactions tab, and run a scrape while watching the in-page HUD and DevTools Console.

---

## ⚡ Developer Workflow Integration

All development commands are governed by `Taskfile.yaml`:

| Command        | Action                                                                                         |
| -------------- | ---------------------------------------------------------------------------------------------- |
| `task install` | Installs dev dependencies via `bun install`.                                                   |
| `task lint`    | Validates `manifest.json` syntax, checks required files, runs Prettier check, and runs ESLint. |
| `task fix`     | Auto-formats project files with Prettier and applies ESLint auto-fixes.                        |
| `task test`    | Runs the Bun unit & `happy-dom` integration test suites (`tests/`, 36 tests) with coverage.    |
| `task check`   | Full verification pipeline: `task lint` followed by `task test`.                               |
| `task build`   | Packages the extension assets into `dataprime-extension.zip` (alias for `task zip`).           |

---

## 🔖 Commit Conventions & Automated Releases

DataPrime strictly adheres to the **Gitmoji** specification for commit messages to maintain structured history and drive automated semantic releases.

### 1. Commit Message Format

Every commit message must begin with a valid Gitmoji character (e.g. `✨`, `🐛`, `📝`) or shortcode (e.g. `:sparkles:`, `:bug:`):

```
<intention> [scope?][:?] <message>
```

**Examples:**

- `✨ (content): Scrape Fresh grocery invoices`
- `🐛 (parser): Fix RNW infinite scroll container detection`
- `📝 (docs): Document Amazon DOM architecture and debugging playbook`
- `🔖 (release): bump version to 1.1.0`

### 2. Linting Enforcement

Commit messages are validated locally using the `commitlint` pre-commit hook extending `commitlint-config-gitmoji`:

```bash
pre-commit install --hook-type commit-msg
```

### 3. Automated Release Pipeline

When changes are pushed to `main`, `.github/workflows/release.yml`:

1. Runs `semantic-release` with `semantic-release-gitmoji`.
2. Determines the next semantic version bump:
   - `:boom:` (💥) & `🎉` → **Major**
   - `:sparkles:` (✨) → **Minor**
   - `:bug:` (🐛), `:ambulance:` (🚑), `:lock:` (🔒), `:recycle:` (♻️) → **Patch**
3. Runs `scripts/update-manifest-version.js` to sync `manifest.json`'s version.
4. Packages the extension (`dataprime-extension.zip`).
5. Commits the `manifest.json` version bump back to `main` with `[skip ci]`.
6. Publishes a GitHub Release with `dataprime-extension.zip` attached.
