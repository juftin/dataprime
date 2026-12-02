<p align="center">
  <img src="icons/logo.png" alt="DataPrime logo" width="96" />
</p>

<h1 align="center">DataPrime</h1>

<p align="center">
  <strong>See where your Amazon spending actually goes — right in Chrome, 100% locally.</strong>
</p>

Amazon makes it surprisingly hard to answer a simple question: _"What was that $47.82 charge on my card last Tuesday?"_ Bank statements just say `AMZN Mktp US`, split shipments show up as separate charges, and Whole Foods or digital orders live in different corners of your account.

**DataPrime** is a free, open-source Chrome extension that reads your Amazon payment history, pulls the itemized receipts for each order, and gives you a fast, searchable spending dashboard with CSV/JSON exports. Everything runs locally in your browser — no external servers, no accounts, and no tracking.

## What You Get

- **Itemized receipts, not just totals** — Matches each card charge or refund to the actual items, quantities, prices, and sellers in that order.
- **Works across all Amazon order types** — Regular orders, split shipments, refunds, Amazon Fresh / Whole Foods Market groceries, and digital subscriptions (`D01-` orders).
- **Interactive spending dashboard** — Filter by date range, payment method, or amount; search by product name or order ID; view monthly and cumulative spending charts; toggle light/dark mode.
- **One-click exports** — Export your transactions and itemized line items to **CSV** or **JSON** for budgeting apps like Lunch Money, YNAB, or spreadsheets.
- **Fast on repeat runs** — Previously itemized orders are cached locally in Chrome so refreshing recent spending only fetches what's new.
- **Try it without connecting your account** — Click **Seed Demo Data** in the popup to explore the dashboard with sample transactions first.

## Install in Chrome

### Option 1: Download a Release (Easiest)

1. Download the latest `dataprime-extension.zip` from the [Releases](https://github.com/juftin/dataprime/releases) page and unzip it.
2. Open Chrome and go to `chrome://extensions/`.
3. Turn on **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the unzipped folder.

### Option 2: Load from Source

```bash
git clone https://github.com/juftin/dataprime.git
```

Then open `chrome://extensions/`, enable **Developer mode**, click **Load unpacked**, and select the cloned `dataprime/` folder.

## How to Use It

1. Make sure you're signed in to [Amazon](https://www.amazon.com/cpe/yourpayments/transactions).
2. Click the **DataPrime** icon in your Chrome toolbar.
3. Pick a date range (7 days, 30 days, 90 days, 12 months, or custom dates) and click **Analyze spending**.
4. DataPrime opens a background tab to collect your transactions and fetch order details. Keep Chrome open while it runs — the tab closes automatically when finished.
5. Your spending dashboard opens as soon as it's done.

## Privacy

DataPrime has **no backend and makes no third-party network requests**.

- It only talks to `amazon.com` using your active browser session.
- All scraped transactions and itemized receipts stay in your browser's local storage (`chrome.storage.local`).
- You can clear all stored data at any time from the dashboard.

## Local Development

The extension itself uses plain JavaScript, HTML, and CSS with zero runtime dependencies. Dev tooling (formatting, linting, and tests) uses [Bun](https://bun.sh/) and [go-task](https://taskfile.dev/).

```bash
bun install      # install dev tools (Prettier, ESLint, happy-dom)
task check       # validate manifest, lint, format check, and run all tests
task fix         # auto-format with Prettier and fix ESLint issues
task build       # package dataprime-extension.zip
```

After making code changes, click **Reload** (`↻`) on DataPrime in `chrome://extensions/` and refresh any open Amazon tab to pick them up.

Want the deep dive on the extension architecture, Amazon's DOM quirks, or how to fix things when Amazon changes their HTML? See [`AGENTS.md`](AGENTS.md).

## License

[MIT](LICENSE)
