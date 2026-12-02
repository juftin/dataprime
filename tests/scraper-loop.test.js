/**
 * DataPrime Integration Tests — Real DOM (happy-dom) Fixtures & Scraping Loop
 * Exercises parser.js + content.js against sanitized Amazon RNW and legacy HTML fixtures.
 */

const { test } = require("bun:test");
const assert = require("node:assert");
const {
  loadFixture,
  setElementGeometry,
  mountHtml,
  createMockChrome,
  withFastTimers,
  buildRnwCardHtml,
  buildLegacyCardHtml,
} = require("./helpers/dom-env.js");

// Ensure minimal globals exist before first require of content.js
if (!globalThis.window) {
  globalThis.window = {
    location: { href: "https://www.amazon.com/cpe/yourpayments/transactions" },
  };
}
if (!globalThis.chrome) {
  createMockChrome();
}

const {
  scrapingState,
  findScrollContainer,
  scrapeCurrentPage,
  startScrapingLoop,
} = require("../content.js");

function resetState(overrides = {}) {
  scrapingState.active = true;
  scrapingState.startDate = null;
  scrapingState.endDate = null;
  scrapingState.scrapedTransactions = [];
  scrapingState.pageCount = 0;
  scrapingState.fetchItemized = false;
  scrapingState.occurrenceCounts = {};
  scrapingState.lastPageTransactionBaseKeys = null;
  scrapingState.consecutiveEmptyPages = 0;
  Object.assign(scrapingState, overrides);
}

test("RNW fixture: findScrollContainer() ignores header #__next tablist and selects transactions ScrollView", () => {
  const html = loadFixture("transactions-rnw.html");
  const env = mountHtml(html);
  const chromeMock = createMockChrome();

  try {
    const tablist = env.document.querySelector('[data-testid="tablist"]');
    const scrollView = env.document.querySelector(
      '[data-fixture="transactions-scrollview"]',
    );
    assert.ok(tablist, "fixture should contain header tablist");
    assert.ok(scrollView, "fixture should contain transactions ScrollView");

    // Make both visible with realistic browser geometry
    setElementGeometry(tablist, {
      offsetWidth: 903,
      offsetHeight: 54,
      clientHeight: 54,
      scrollHeight: 54,
    });
    setElementGeometry(scrollView, {
      offsetWidth: 887,
      offsetHeight: 916,
      clientHeight: 916,
      scrollHeight: 1620,
    });

    // Prove the bug scenario exists in real DOM tree order:
    // document.querySelector("#__next div.r-150rngu") hits the tablist FIRST!
    assert.strictEqual(
      env.document.querySelector("#__next div.r-150rngu"),
      tablist,
    );

    // findScrollContainer() MUST skip tablist and return the real transactions ScrollView
    assert.strictEqual(findScrollContainer(), scrollView);
  } finally {
    chromeMock.restore();
    env.cleanup();
  }
});

test("RNW fixture: scrapeCurrentPage() parses charge, refund, Whole Foods UFF, and D01- digital cards", () => {
  const html = loadFixture("transactions-rnw.html");
  const env = mountHtml(html);
  const chromeMock = createMockChrome();

  try {
    resetState();
    const txs = scrapeCurrentPage();
    assert.strictEqual(txs.length, 4);

    // Card 0: Pending charge
    assert.strictEqual(txs[0].date, "2026-12-02");
    assert.strictEqual(txs[0].paymentAmount, 55.2);
    assert.strictEqual(txs[0].orderId, "112-1111111-1111111");
    assert.strictEqual(txs[0].paymentMethod, "Visa (*4242)");
    assert.strictEqual(
      txs[0].description,
      "AMZN Mktp US (Order #112-1111111-1111111)",
    );
    assert.strictEqual(
      txs[0].orderDetailsUrl,
      "https://www.amazon.com/gp/your-account/order-details?orderID=112-1111111-1111111",
    );

    // Card 1: Refund
    assert.strictEqual(txs[1].date, "2026-12-01");
    assert.strictEqual(txs[1].paymentAmount, -17.56);
    assert.ok(txs[1].id.endsWith("-R"));
    assert.strictEqual(txs[1].paymentMethod, "Visa (*4242)");

    // Card 2: Whole Foods Market -> UFF grocery URL rewrite
    assert.strictEqual(txs[2].date, "2026-11-29");
    assert.strictEqual(txs[2].paymentAmount, 64.12);
    assert.strictEqual(txs[2].paymentMethod, "MasterCard (*8899)");
    assert.strictEqual(
      txs[2].description,
      "Whole Foods Market (Order #112-3333333-3333333)",
    );
    assert.ok(
      txs[2].orderDetailsUrl.includes("/uff/your-account/order-details"),
    );
    assert.ok(txs[2].orderDetailsUrl.includes("page=itemmod"));

    // Card 3: Digital D01- order -> /your-orders/order-details URL
    assert.strictEqual(txs[3].date, "2026-11-28");
    assert.strictEqual(txs[3].paymentAmount, 9.99);
    assert.strictEqual(txs[3].orderId, "D01-4444444-4444444");
    assert.strictEqual(
      txs[3].orderDetailsUrl,
      "https://www.amazon.com/your-orders/order-details?orderID=D01-4444444-4444444",
    );
  } finally {
    chromeMock.restore();
    env.cleanup();
  }
});

test("RNW infinite scroll E2E: startScrapingLoop() loads 3 batches, preserves cross-batch split charges, and finishes cleanly", async () => {
  const html = loadFixture("transactions-rnw.html");
  const env = mountHtml(html);
  const chromeMock = createMockChrome();

  try {
    const scrollView = env.document.querySelector(
      '[data-fixture="transactions-scrollview"]',
    );
    const listContainer = env.document.querySelector(
      '[data-fixture="transactions-list"]',
    );
    setElementGeometry(scrollView, {
      offsetWidth: 887,
      offsetHeight: 916,
      clientHeight: 916,
      scrollHeight: 1620,
    });

    // Add a split charge at the end of batch 1; its identical twin will arrive in batch 2
    listContainer.insertAdjacentHTML(
      "beforeend",
      buildRnwCardHtml({
        date: "Nov 27, 2026",
        merchant: "Amazon.com",
        orderId: "112-7777777-7777777",
        amount: "-$12.50",
      }),
    );

    const pendingBatches = [
      // Batch 2 (appended on 1st scroll): includes identical split-charge twin + older tx
      [
        buildRnwCardHtml({
          date: "Nov 27, 2026",
          merchant: "Amazon.com",
          orderId: "112-7777777-7777777",
          amount: "-$12.50",
        }),
        buildRnwCardHtml({
          date: "Nov 25, 2026",
          merchant: "AMZN Mktp US",
          orderId: "112-8888888-8888888",
          amount: "-$31.40",
        }),
      ],
      // Batch 3 (appended on 2nd scroll)
      [
        buildRnwCardHtml({
          date: "Nov 20, 2026",
          merchant: "Amazon.com",
          orderId: "112-9999999-9999999",
          amount: "-$22.00",
        }),
      ],
    ];

    let batchIndex = 0;
    scrollView.addEventListener("scroll", () => {
      if (
        scrollView.scrollTop >= scrollView.scrollHeight &&
        batchIndex < pendingBatches.length
      ) {
        const batch = pendingBatches[batchIndex++];
        batch.forEach((snippet) =>
          listContainer.insertAdjacentHTML("beforeend", snippet),
        );
        scrollView.scrollHeight += 1200;
      }
    });

    resetState({ fetchItemized: false });

    await withFastTimers(async () => {
      await startScrapingLoop();
    });

    // Initial 4 + 1 split + 2 (batch 2) + 1 (batch 3) = 8 transactions total
    assert.strictEqual(scrapingState.scrapedTransactions.length, 8);
    assert.strictEqual(scrapingState.active, false);

    // Verify the cross-batch identical split charges were BOTH retained with unique IDs
    const splitCharges = scrapingState.scrapedTransactions.filter(
      (t) => t.orderId === "112-7777777-7777777",
    );
    assert.strictEqual(splitCharges.length, 2);
    assert.strictEqual(
      splitCharges[0].id,
      "112-7777777-7777777-2026-11-27-12.50-0",
    );
    assert.strictEqual(
      splitCharges[1].id,
      "112-7777777-7777777-2026-11-27-12.50-1",
    );

    // Verify SCRAPE_FINISHED message was emitted with all 8 transactions
    const finishedMsg = chromeMock.messages.find(
      (m) => m.action === "SCRAPE_FINISHED",
    );
    assert.ok(finishedMsg, "SCRAPE_FINISHED should be sent");
    assert.strictEqual(finishedMsg.payload.transactions.length, 8);
  } finally {
    chromeMock.restore();
    env.cleanup();
  }
});

test("RNW infinite scroll E2E: historical past date range skips >3 newer batches without premature stop", async () => {
  const html = loadFixture("transactions-rnw.html");
  const env = mountHtml(html);
  const chromeMock = createMockChrome();

  try {
    const scrollView = env.document.querySelector(
      '[data-fixture="transactions-scrollview"]',
    );
    const listContainer = env.document.querySelector(
      '[data-fixture="transactions-list"]',
    );
    setElementGeometry(scrollView, {
      offsetWidth: 887,
      offsetHeight: 916,
      clientHeight: 916,
      scrollHeight: 1620,
    });

    // 4 batches newer than Oct 31 (would previously trip MAX_EMPTY_PAGES = 3!),
    // followed by batch 5 in October (target range) + an item older than Oct 1 (stop trigger).
    const pendingBatches = [
      [
        buildRnwCardHtml({
          date: "Nov 22, 2026",
          orderId: "112-1000001-0000001",
          amount: "-$10.00",
        }),
      ],
      [
        buildRnwCardHtml({
          date: "Nov 15, 2026",
          orderId: "112-1000002-0000002",
          amount: "-$11.00",
        }),
      ],
      [
        buildRnwCardHtml({
          date: "Nov 10, 2026",
          orderId: "112-1000003-0000003",
          amount: "-$12.00",
        }),
      ],
      [
        buildRnwCardHtml({
          date: "Nov 02, 2026",
          orderId: "112-1000004-0000004",
          amount: "-$13.00",
        }),
      ],
      [
        buildRnwCardHtml({
          date: "Oct 20, 2026",
          orderId: "112-1000005-0000005",
          amount: "-$45.00",
        }),
        buildRnwCardHtml({
          date: "Oct 05, 2026",
          orderId: "112-1000006-0000006",
          amount: "-$25.00",
        }),
        buildRnwCardHtml({
          date: "Sep 28, 2026",
          orderId: "112-1000007-0000007",
          amount: "-$99.00",
        }),
      ],
    ];

    let batchIndex = 0;
    scrollView.addEventListener("scroll", () => {
      if (
        scrollView.scrollTop >= scrollView.scrollHeight &&
        batchIndex < pendingBatches.length
      ) {
        const batch = pendingBatches[batchIndex++];
        batch.forEach((snippet) =>
          listContainer.insertAdjacentHTML("beforeend", snippet),
        );
        scrollView.scrollHeight += 900;
      }
    });

    resetState({
      startDate: "2026-10-01",
      endDate: "2026-10-31",
      fetchItemized: false,
    });

    await withFastTimers(async () => {
      await startScrapingLoop();
    });

    assert.strictEqual(scrapingState.scrapedTransactions.length, 2);
    assert.deepStrictEqual(
      scrapingState.scrapedTransactions.map((t) => t.orderId),
      ["112-1000005-0000005", "112-1000006-0000006"],
    );
  } finally {
    chromeMock.restore();
    env.cleanup();
  }
});

test("Legacy pagination E2E: startScrapingLoop() clicks Next Page across AJAX swap and stops when Next is disabled", async () => {
  const html = loadFixture("transactions-legacy.html");
  const env = mountHtml(html);
  const chromeMock = createMockChrome();

  try {
    const root = env.document.getElementById("transactions-root");
    const nextBtn = env.document.querySelector(
      'input[name*="DefaultNextPageNavigationEvent"]',
    );
    const prevBtn = env.document.querySelector(
      'input[name*="DefaultPreviousPageNavigationEvent"]',
    );
    setElementGeometry(nextBtn, { offsetWidth: 100, offsetHeight: 30 });
    setElementGeometry(prevBtn, { offsetWidth: 100, offsetHeight: 30 });

    // Confirm no RNW ScrollView exists on legacy page
    assert.strictEqual(findScrollContainer(), null);

    // Wire AJAX swap on Next click -> Page 2 with Next button disabled
    nextBtn.addEventListener("click", () => {
      root.innerHTML =
        buildLegacyCardHtml({
          date: "November 12, 2026",
          description: "Amazon.com Order #113-7777777-7777777",
          amount: "-$28.00",
          orderId: "113-7777777-7777777",
        }) +
        `
        <div class="apx-transactions-pagination-container">
          <span class="a-button">
            <input name="ppw-widgetEvent:DefaultPreviousPageNavigationEvent" type="submit" value="Previous Page" />
          </span>
          <span class="a-button a-button-disabled">
            <input name="ppw-widgetEvent:DefaultNextPageNavigationEvent" type="submit" value="Next Page" disabled />
          </span>
        </div>
      `;
      const newNext = env.document.querySelector(
        'input[name*="DefaultNextPageNavigationEvent"]',
      );
      setElementGeometry(newNext, { offsetWidth: 100, offsetHeight: 30 });
    });

    resetState({ fetchItemized: false });

    await withFastTimers(async () => {
      await startScrapingLoop();
    });

    assert.strictEqual(scrapingState.scrapedTransactions.length, 3);
    assert.deepStrictEqual(
      scrapingState.scrapedTransactions.map((t) => t.orderId),
      ["113-5555555-5555555", "113-6666666-6666666", "113-7777777-7777777"],
    );
    const finishedMsg = chromeMock.messages.find(
      (m) => m.action === "SCRAPE_FINISHED",
    );
    assert.ok(finishedMsg);
  } finally {
    chromeMock.restore();
    env.cleanup();
  }
});
