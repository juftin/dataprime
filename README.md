# DataPrime 🛒 - Amazon Transaction & Spending Analyzer

DataPrime is a zero-dependency Manifest V3 Chrome Extension that scrapes, itemizes, and visualizes your Amazon transaction history. It supports Amazon's modern infinite-scroll Payments experience (with legacy pagination fallback), runs a parallel same-site order itemization worker pool, and renders interactive analytics in a glassmorphic dashboard.

---

## 🌟 Core Features

### 1. Dual-Mode Transaction Scraper & Parallel Itemizer

- **Modern Infinite Scroll + Legacy Pagination**: Automatically detects Amazon's Next.js / React Native for Web infinite-scroll transaction container (`#cpefront-mpo-widget`) and incrementally loads and parses appended batches, while falling back cleanly to legacy Next/Previous page navigation where still active.
- **Staggered Concurrency Worker Pool**: Runs a 5-worker parallel pool (`CONCURRENCY = 5`) inside `content-scripts/itemizer.js` to fetch order invoices same-site with local caching, accelerating itemization while staying well within rate-limit boundaries.
- **Human-Like Jitter Delays**: Staggers worker startup and adds randomized delays (`1.2s–2.8s`) between receipt fetches to avoid bot-detection throttling.
- **Real-Time In-Page HUD**: Renders a glassmorphic progress HUD console and dynamic tab title showing batch counts, matched transactions, and parallel worker progress.

### 2. Comprehensive Order Coverage

- **Standard Physical Orders**: Parses order details, line-item titles, ASINs, quantities, prices, sellers, images, and full order/refund summaries (subtotal, shipping, tax, grand total, refund totals).
- **Amazon Digital Orders & Subscriptions**: Parses `D01-` digital orders (Kindle, Prime Video, subscriptions), generating synthetic unique identifiers and preserving digital management links.
- **Amazon Fresh & Whole Foods (UFF) Receipts**: Automatically detects grocery transactions and rewrites detail links to Amazon's receipt-friendly UFF invoice endpoint (`&page=itemmod`) for full itemization.
- **Split-Shipments & Deduplication**: Assigns occurrence-suffixed stable IDs (`${orderId}-${dateISO}-${amount}-0`, `-1`, `-R` for refunds) so identical split-shipment charges are preserved without duplicating across runs.

### 3. Reliability & Guardrails

- **Loop & Duplicate Protection**: Incremental DOM tracking on infinite scroll, disabled-control filtering, and page-hash loop protection on legacy pages.
- **Auth & Session Recovery**: Verifies Amazon authentication before opening a background scrape tab, persists session state across service worker suspensions, and redirects automatically if Amazon routes to `/cpe/yourpayments/overview`.
- **Promotional Ad Filtering**: Excludes `$0.00` co-branded credit card ads and Prime Video recommendations from itemized order lines.

### 4. Interactive Glassmorphic Analytics Dashboard

- **Monthly Spend Trends**: Programmatic SVG monthly spend charts with cumulative overlays and interactive hover tooltips.
- **Flexible Filtering & Search**: Quick presets (7 Days, 30 Days, 90 Days, 12 Months), custom date ranges, price/category filters, and full-text search across merchants, card suffixes, order IDs, and itemized product names.
- **Light / Dark / System Theme**: Shared theme switcher across popup and dashboard with pre-paint theme loading.
- **Safe CSV & JSON Exports**: Downloads transaction and itemized registries via transient Blob Object URLs to avoid URL truncation on `#` characters.

---

## 📁 Project Structure

```text
dataprime/
├── manifest.json                 # Manifest V3 extension configuration
├── theme.js                      # Shared light/dark/system theme controller
├── content.js                    # Main scrape loop & CommonJS test bridge
├── content-scripts/              # Sequential content script modules
│   ├── utils.js                  # Shared scrapingState & DOM/date helpers
│   ├── hud.js                    # Real-time progress HUD & tab title updater
│   ├── parser.js                 # Card parser, ScrollView & pagination finders
│   └── itemizer.js               # Parallel order receipt fetcher & HTML parsers
├── background.js                 # Service worker: auth, tab lifecycle & storage merge
├── background/
│   └── demo-data.js              # Synthetic spending log generator
├── popup/                        # Toolbar popup UI & controls
│   ├── popup.html
│   ├── popup.css
│   └── popup.js
├── dashboard/                    # Interactive analytics dashboard
│   ├── preload.js
│   ├── results.html
│   ├── results.css
│   ├── results.js
│   ├── charts.js
│   └── exporters.js
├── tests/                        # Bun unit & happy-dom HTML fixture integration tests
│   ├── fixtures/                 # Sanitized Amazon HTML snapshots
│   ├── helpers/dom-env.js        # happy-dom, Chrome API & timer mocks
│   ├── parser.test.js
│   ├── scraper-loop.test.js
│   └── itemizer.test.js
├── Taskfile.yaml                 # Dev, lint, test, and packaging automation
└── AGENTS.md                     # Architecture specs, Amazon DOM guide & debugging playbook
```

For full architectural specs, Amazon DOM/API internals, and the playbook for investigating Amazon HTML changes, see [`AGENTS.md`](AGENTS.md).

---

## 🛠️ Development Workflow

Development tasks are orchestrated with [go-task](https://taskfile.dev/) and [Bun](https://bun.sh/):

| Task                  | Command        | Purpose                                                                 |
| :-------------------- | :------------- | :---------------------------------------------------------------------- |
| **Install Dev Tools** | `task install` | Installs Prettier, ESLint, and commitlint dev dependencies via Bun.     |
| **Auto-Format & Fix** | `task fix`     | Runs Prettier `--write` and ESLint `--fix`.                             |
| **Lint & Validate**   | `task lint`    | Validates `manifest.json`, checks required files, Prettier, and ESLint. |
| **Run Unit Tests**    | `task test`    | Runs Bun unit tests (`tests/parser.test.js`) with native coverage.      |
| **Full Check**        | `task check`   | Runs `task lint` followed by `task test`.                               |
| **Package Extension** | `task build`   | Compiles extension assets into `dataprime-extension.zip`.               |

---

## 📥 Installation & Running Live

### 1. Load the Extension Unpacked

1. Open **Google Chrome** and navigate to `chrome://extensions/`.
2. Enable **Developer mode** in the top-right corner.
3. Click **Load unpacked** and select the `dataprime/` project root directory.
   - _(After code changes, click **Reload** ↻ on DataPrime in `chrome://extensions/` and refresh any open Amazon tabs.)_

### 2. Run a Spending Analysis

1. Ensure you are signed into Amazon (`https://www.amazon.com/cpe/yourpayments/transactions`).
2. Click the **DataPrime** extension icon in your Chrome toolbar.
3. Choose a timeframe preset (e.g. **7 Days**, **30 Days**, or custom dates) and click **Analyze spending**.
4. DataPrime opens a background tab to scroll through your transactions and itemize orders in parallel.
5. When complete, the interactive spending dashboard opens automatically.
