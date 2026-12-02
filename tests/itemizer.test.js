/**
 * DataPrime Integration Tests — Real DOMParser & Parallel Itemizer Worker Pool
 * Exercises parseOrderDetailsHtml(), parseOrderSummary(), and runItemizationInContentScript()
 * against sanitized physical, digital, and UFF grocery receipt fixtures.
 */

const { test } = require("bun:test");
const assert = require("node:assert");
const {
  loadFixture,
  mountHtml,
  createMockChrome,
  withFastTimers,
} = require("./helpers/dom-env.js");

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
  parseOrderDetailsHtml,
  parseOrderSummary,
  runItemizationInContentScript,
} = require("../content.js");

test("DOMParser: parseOrderDetailsHtml() parses physical order items and strips $0.00 promo ads", () => {
  const env = mountHtml("<!doctype html><html><body></body></html>");
  try {
    const html = loadFixture("order-details-physical.html");
    const items = parseOrderDetailsHtml(html, "112-1111111-1111111");

    // 2 real products parsed; "Amazon Secured Card" $0.00 promo block excluded
    assert.strictEqual(items.length, 2);

    assert.strictEqual(
      items[0].title,
      "Stainless Steel French Press Coffee Maker, 34 oz",
    );
    assert.strictEqual(items[0].asin, "B08SYNTH01");
    assert.strictEqual(items[0].price, 34.99);
    assert.strictEqual(items[0].quantity, 2);
    assert.strictEqual(items[0].seller, "Amazon.com Services LLC");
    assert.ok(items[0].imageUrl.includes("71syntheticA.jpg"));

    assert.strictEqual(
      items[1].title,
      "Unbleached Paper Coffee Filters, 200 Count",
    );
    assert.strictEqual(items[1].asin, "B08SYNTH02");
    assert.strictEqual(items[1].price, 8.5);
    assert.strictEqual(items[1].quantity, 1);
    assert.strictEqual(items[1].seller, "RoastMaster Supply");

    // Order summary + refund popover parsing
    const summary = parseOrderSummary(html);
    assert.ok(summary);
    assert.strictEqual(summary.orderSubtotal, 78.48);
    assert.strictEqual(summary.shippingHandling, 0);
    assert.strictEqual(summary.orderTax, 6.28);
    assert.strictEqual(summary.orderTotal, 84.76);
    assert.strictEqual(summary.refundSubtotal, 34.99);
    assert.strictEqual(summary.refundTax, 2.8);
    assert.strictEqual(summary.refundTotal, 37.79);
  } finally {
    env.cleanup();
  }
});

test("DOMParser: parseOrderDetailsHtml() parses digital subscription and UFF grocery receipts", () => {
  const env = mountHtml("<!doctype html><html><body></body></html>");
  try {
    const digitalHtml = loadFixture("order-details-digital.html");
    const digitalItems = parseOrderDetailsHtml(
      digitalHtml,
      "D01-4444444-4444444",
    );
    assert.strictEqual(digitalItems.length, 1);
    assert.strictEqual(digitalItems[0].title, "Cloud Storage 1TB Monthly Plan");
    assert.strictEqual(digitalItems[0].price, 9.99);
    assert.strictEqual(digitalItems[0].asin, "digital-D01-4444444-4444444-0");

    const uffHtml = loadFixture("order-details-uff.html");
    const uffItems = parseOrderDetailsHtml(uffHtml, "112-3333333-3333333");
    assert.strictEqual(uffItems.length, 2);
    assert.strictEqual(uffItems[0].title, "Organic Honeycrisp Apples, 3 lb");
    assert.strictEqual(uffItems[0].price, 6.99);
    assert.strictEqual(uffItems[0].quantity, 2);
    assert.strictEqual(uffItems[0].seller, "Whole Foods Market");
    assert.strictEqual(uffItems[1].title, "Organic Barista Oat Milk, 32 fl oz");
    assert.strictEqual(uffItems[1].price, 4.49);
  } finally {
    env.cleanup();
  }
});

test("Worker pool E2E: runItemizationInContentScript() uses local cache, fetches uncached orders, and concludes", async () => {
  const env = mountHtml("<!doctype html><html><body></body></html>");
  const physicalHtml = loadFixture("order-details-physical.html");
  const uffHtml = loadFixture("order-details-uff.html");

  const cachedTx = {
    id: "112-0000000-0000000-2026-11-01-15.00-0",
    orderId: "112-0000000-0000000",
    items: [
      {
        title: "Cached USB-C Cable",
        asin: "B09CACHED1",
        price: 15.0,
        quantity: 1,
        seller: "Amazon.com",
        url: "https://www.amazon.com/gp/product/B09CACHED1",
        imageUrl: "",
      },
    ],
    summary: {
      orderSubtotal: 15.0,
      shippingHandling: 0,
      orderTax: 0,
      orderTotal: 15.0,
      refundSubtotal: 0,
      refundTax: 0,
      refundTotal: 0,
    },
  };

  const chromeMock = createMockChrome({ transactions: [cachedTx] });
  const origFetch = globalThis.fetch;
  const fetchedUrls = [];

  globalThis.fetch = async (url) => {
    fetchedUrls.push(url);
    if (url.includes("/uff/")) {
      return { ok: true, status: 200, url, text: async () => uffHtml };
    }
    return { ok: true, status: 200, url, text: async () => physicalHtml };
  };

  try {
    scrapingState.active = true;
    scrapingState.pageCount = 1;
    scrapingState.scrapedTransactions = [
      {
        id: cachedTx.id,
        orderId: cachedTx.orderId,
        date: "2026-11-01",
        paymentAmount: 15.0,
        description: "Amazon.com (Order #112-0000000-0000000)",
        orderDetailsUrl:
          "https://www.amazon.com/gp/your-account/order-details?orderID=112-0000000-0000000",
      },
      {
        id: "112-1111111-1111111-2026-12-02-84.76-0",
        orderId: "112-1111111-1111111",
        date: "2026-12-02",
        paymentAmount: 84.76,
        description: "Amazon.com (Order #112-1111111-1111111)",
        orderDetailsUrl:
          "https://www.amazon.com/gp/your-account/order-details?orderID=112-1111111-1111111",
      },
      {
        id: "112-3333333-3333333-2026-11-29-18.47-0",
        orderId: "112-3333333-3333333",
        date: "2026-11-29",
        paymentAmount: 18.47,
        description: "Whole Foods Market (Order #112-3333333-3333333)",
        orderDetailsUrl:
          "https://www.amazon.com/uff/your-account/order-details/ref=ppx_hzod_rd_dt_b_fresh_uff_rd?_encoding=UTF8&orderID=112-3333333-3333333&page=itemmod",
      },
    ];

    await withFastTimers(async () => {
      await runItemizationInContentScript();
    });

    // Cached order should NOT have triggered a network fetch
    assert.strictEqual(fetchedUrls.length, 2);
    assert.ok(
      !fetchedUrls.some((u) => u.includes("112-0000000-0000000")),
      "Cached order should be loaded from storage without fetching",
    );

    const [txCached, txPhysical, txUff] = scrapingState.scrapedTransactions;
    assert.strictEqual(txCached.items[0].title, "Cached USB-C Cable");
    assert.strictEqual(txCached.summary.orderTotal, 15.0);

    assert.strictEqual(txPhysical.items.length, 2);
    assert.strictEqual(txPhysical.summary.orderTotal, 84.76);

    assert.strictEqual(txUff.items.length, 2);
    assert.strictEqual(txUff.items[0].seller, "Whole Foods Market");

    const finishedMsg = chromeMock.messages.find(
      (m) => m.action === "SCRAPE_FINISHED",
    );
    assert.ok(
      finishedMsg,
      "SCRAPE_FINISHED should be dispatched on completion",
    );
    assert.strictEqual(finishedMsg.payload.transactions.length, 3);
  } finally {
    globalThis.fetch = origFetch;
    chromeMock.restore();
    env.cleanup();
  }
});

test("Worker pool E2E: runItemizationInContentScript() aborts cleanly on /ap/signin auth expiration", async () => {
  const env = mountHtml("<!doctype html><html><body></body></html>");
  const chromeMock = createMockChrome();
  const origFetch = globalThis.fetch;

  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    url: "https://www.amazon.com/ap/signin?openid.pape.max_auth_age=0",
    text: async () => "<html><body>Sign in</body></html>",
  });

  try {
    scrapingState.active = true;
    scrapingState.pageCount = 1;
    scrapingState.scrapedTransactions = [
      {
        id: "112-1111111-1111111-2026-12-02-55.20-0",
        orderId: "112-1111111-1111111",
        date: "2026-12-02",
        paymentAmount: 55.2,
        description: "Amazon.com (Order #112-1111111-1111111)",
        orderDetailsUrl:
          "https://www.amazon.com/gp/your-account/order-details?orderID=112-1111111-1111111",
      },
    ];

    await withFastTimers(async () => {
      await runItemizationInContentScript();
    });

    assert.strictEqual(scrapingState.active, false);

    const errorMsg = chromeMock.messages.find(
      (m) => m.action === "SCRAPE_STATUS" && m.payload.status === "ERROR",
    );
    assert.ok(errorMsg, "Should emit SCRAPE_STATUS ERROR on auth redirect");
    assert.ok(errorMsg.payload.message.includes("session expired"));

    const finishedMsg = chromeMock.messages.find(
      (m) => m.action === "SCRAPE_FINISHED",
    );
    assert.strictEqual(
      finishedMsg,
      undefined,
      "Should NOT emit SCRAPE_FINISHED after auth failure",
    );
  } finally {
    globalThis.fetch = origFetch;
    chromeMock.restore();
    env.cleanup();
  }
});
