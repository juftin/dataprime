/**
 * Shared happy-dom & Chrome API test harness for DataPrime integration tests.
 */

const fs = require("node:fs");
const path = require("node:path");
const { Window } = require("happy-dom");

const FIXTURES_DIR = path.join(__dirname, "..", "fixtures");

/**
 * Loads a sanitized HTML fixture from tests/fixtures/.
 * @param {string} filename - Fixture filename (e.g. "transactions-rnw.html").
 * @returns {string}
 */
function loadFixture(filename) {
  return fs.readFileSync(path.join(FIXTURES_DIR, filename), "utf8");
}

/**
 * Defines layout & scroll geometry properties on a happy-dom element so
 * visibility and scroll-container heuristics behave identically to Chrome.
 * @param {HTMLElement} el
 * @param {Object} dims
 */
function setElementGeometry(
  el,
  {
    offsetWidth = 800,
    offsetHeight = 600,
    clientHeight = offsetHeight,
    scrollHeight = offsetHeight,
  } = {},
) {
  Object.defineProperty(el, "offsetWidth", {
    configurable: true,
    value: offsetWidth,
  });
  Object.defineProperty(el, "offsetHeight", {
    configurable: true,
    value: offsetHeight,
  });
  Object.defineProperty(el, "clientHeight", {
    configurable: true,
    value: clientHeight,
  });
  Object.defineProperty(el, "scrollHeight", {
    configurable: true,
    writable: true,
    value: scrollHeight,
  });
  el.getClientRects = () =>
    offsetWidth > 0 || offsetHeight > 0
      ? [{ width: offsetWidth, height: offsetHeight }]
      : [];
}

/**
 * Mounts an HTML document in a fresh happy-dom Window and binds browser globals.
 * @param {string} html - Full HTML markup.
 * @param {Object} [options]
 * @param {string} [options.url] - Page URL.
 * @returns {{ window: Window, document: Document, cleanup: Function }}
 */
function mountHtml(
  html,
  { url = "https://www.amazon.com/cpe/yourpayments/transactions" } = {},
) {
  const prevGlobals = {
    window: globalThis.window,
    document: globalThis.document,
    DOMParser: globalThis.DOMParser,
    Event: globalThis.Event,
    NodeFilter: globalThis.NodeFilter,
    HTMLElement: globalThis.HTMLElement,
  };

  const win = new Window({ url });
  win.document.write(html);
  win.document.close();

  globalThis.window = win;
  globalThis.document = win.document;
  globalThis.DOMParser = win.DOMParser;
  globalThis.Event = win.Event;
  globalThis.NodeFilter = win.NodeFilter;
  globalThis.HTMLElement = win.HTMLElement;

  // Reset cached HUD nodes inside hud.js so a previous test's DOM never leaks into this window
  if (typeof globalThis.removeHUD === "function") {
    globalThis.removeHUD();
  }

  return {
    window: win,
    document: win.document,
    cleanup() {
      if (typeof globalThis.removeHUD === "function") {
        globalThis.removeHUD();
      }
      win.close();
      for (const [key, val] of Object.entries(prevGlobals)) {
        if (val === undefined) {
          delete globalThis[key];
        } else {
          globalThis[key] = val;
        }
      }
    },
  };
}

/**
 * Creates and installs an in-memory mock for chrome.storage.local and chrome.runtime.
 * @param {Object} [initialStorage={}]
 * @returns {{ chrome: Object, storage: Object, messages: Array<Object>, restore: Function }}
 */
function createMockChrome(initialStorage = {}) {
  const prevChrome = globalThis.chrome;
  const storage = { ...initialStorage };
  const messages = [];

  const mockChrome = {
    storage: {
      local: {
        get(keys, callback) {
          let result = {};
          if (keys == null) {
            result = { ...storage };
          } else if (typeof keys === "string") {
            if (keys in storage) result[keys] = storage[keys];
          } else if (Array.isArray(keys)) {
            keys.forEach((k) => {
              if (k in storage) result[k] = storage[k];
            });
          } else if (typeof keys === "object") {
            for (const [k, defVal] of Object.entries(keys)) {
              result[k] = k in storage ? storage[k] : defVal;
            }
          }
          if (callback) callback(result);
          return Promise.resolve(result);
        },
        set(data, callback) {
          Object.assign(storage, data);
          if (callback) callback();
          return Promise.resolve();
        },
        remove(keys, callback) {
          const list = Array.isArray(keys) ? keys : [keys];
          list.forEach((k) => delete storage[k]);
          if (callback) callback();
          return Promise.resolve();
        },
      },
    },
    runtime: {
      onMessage: {
        addListener() {},
      },
      sendMessage(msg, callback) {
        messages.push(msg);
        if (callback) callback({});
      },
    },
  };

  globalThis.chrome = mockChrome;

  return {
    chrome: mockChrome,
    storage,
    messages,
    restore() {
      if (prevChrome === undefined) {
        delete globalThis.chrome;
      } else {
        globalThis.chrome = prevChrome;
      }
    },
  };
}

/**
 * Runs an async test callback with compressed timers and a synchronized virtual clock.
 * Sleep delays resolve in <=2ms while advancing Date.now() by the requested duration,
 * allowing full timeout/nudge/concurrency loops to execute deterministically in milliseconds.
 * @param {Function} fn
 * @returns {Promise<*>}
 */
async function withFastTimers(fn) {
  const origSetTimeout = globalThis.setTimeout;
  const origDateNow = Date.now;
  let virtualOffset = 0;

  Date.now = () => origDateNow() + virtualOffset;
  globalThis.setTimeout = (cb, ms = 0, ...args) => {
    const requested = Math.max(0, Number(ms) || 0);
    return origSetTimeout(
      () => {
        virtualOffset += requested;
        cb(...args);
      },
      Math.min(requested, 2),
    );
  };

  try {
    return await fn();
  } finally {
    globalThis.setTimeout = origSetTimeout;
    Date.now = origDateNow;
  }
}

/**
 * Builds a realistic React Native for Web transaction card snippet (matches live Amazon DOM).
 * @param {Object} tx
 * @returns {string}
 */
function buildRnwCardHtml({
  date,
  merchant = "AMZN Mktp US",
  brand = "Visa",
  last4 = "4242",
  orderId,
  amount,
  status = "Charged",
}) {
  return `
    <div class="css-g5y9jx">
      <a href="#" role="link" tabindex="0" class="css-g5y9jx r-1loqt21 r-1otgn73" data-testid="transaction-link">
        <div class="css-g5y9jx">
          <div class="css-g5y9jx" data-testid="transaction-link-content-wrapper-outline">
            <div class="css-g5y9jx" data-testid="transaction-link-content-wrapper">
              <div class="css-g5y9jx">
                <div dir="auto" class="css-146c3p1">
                  <span class="css-1jxf684" data-testid="text">${date}</span>
                  <div class="css-g5y9jx" style="display: inline-flex; width: 4px"></div>
                  <span class="css-1jxf684" data-testid="text">·</span>
                  <div class="css-g5y9jx" style="display: inline-flex; width: 4px"></div>
                  <span class="css-1jxf684" data-testid="text">${merchant}</span>
                </div>
                <div dir="auto" class="css-146c3p1" data-testid="method-details-text-wrapper">
                  <span class="css-1jxf684" data-testid="method-details-name">${brand}</span>
                  <div class="css-g5y9jx" style="display: inline-flex; width: 4px"></div>
                  <span class="css-1jxf684" data-testid="method-details-prefix">••••</span>
                  <div class="css-g5y9jx" style="display: inline-flex; width: 4px"></div>
                  <span class="css-1jxf684" data-testid="method-details-number">${last4}</span>
                </div>
                <div class="css-g5y9jx">
                  <div dir="auto" class="css-146c3p1" data-testid="text">Order #${orderId}</div>
                </div>
              </div>
              <div class="css-g5y9jx">
                <div dir="auto" class="css-146c3p1" data-testid="text">${amount}</div>
                <div dir="auto" class="css-146c3p1" data-testid="text">${status}</div>
              </div>
            </div>
          </div>
        </div>
      </a>
    </div>
  `;
}

/**
 * Builds a legacy AUI transaction block for pagination tests.
 * @param {Object} tx
 * @returns {string}
 */
function buildLegacyCardHtml({
  date,
  description,
  amount,
  paymentMethod = "Visa ending in 4242",
  orderId,
}) {
  return `
    <div class="apx-transaction-date-container"><span>${date}</span></div>
    <div class="pmts-portal-component">
      <div class="apx-transactions-line-item-component-container">
        <div class="apx-transactions-line-item-description">${description}</div>
        <div class="apx-transactions-line-item-amount">${amount}</div>
        <div class="apx-transaction-payment-method">${paymentMethod}</div>
        <a href="https://www.amazon.com/gp/your-account/order-details?orderID=${orderId}">
          Order #${orderId}
        </a>
      </div>
    </div>
  `;
}

module.exports = {
  loadFixture,
  setElementGeometry,
  mountHtml,
  createMockChrome,
  withFastTimers,
  buildRnwCardHtml,
  buildLegacyCardHtml,
};
