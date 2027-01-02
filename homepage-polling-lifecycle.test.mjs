import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { parseHTML } from 'linkedom';

const dashboardCoreSource = readFileSync(new URL('./dashboard-core.js', import.meta.url), 'utf8');
const indexSource = readFileSync(new URL('./index.js', import.meta.url), 'utf8');

function createStorage() {
  const store = new Map();
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => {
      store.set(key, String(value));
    },
    removeItem: (key) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

function createHomepageContext(options = {}) {
  const { window, document } = parseHTML(`<!DOCTYPE html>
    <html>
      <body>
        <div class="stats-grid">
          <div id="priceValue">N/A</div>
          <div id="priceChange"><i id="priceArrow"></i> <span id="priceChangePercent">No canonical DEX market</span></div>
          <div id="marketCapValue">N/A</div>
          <div id="stakedValue">N/A</div>
          <div id="holdersValue">Snapshot tracked</div>
          <div id="liveHoldersCount">Verified snapshot</div>
        </div>
      </body>
    </html>`);

  const localStorage = createStorage();
  const intervals = [];
  const observers = [];

  Object.defineProperty(document, 'readyState', {
    configurable: true,
    value: 'complete',
  });
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    writable: true,
    value: options.visibilityState || 'visible',
  });

  window.localStorage = localStorage;
  window.alert = () => {};
  window.open = () => {};
  window.console = console;

  class FakeIntersectionObserver {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe() {
      this.callback([{ isIntersecting: true }]);
    }
    disconnect() {}
  }

  const ethers = {
    providers: {
      Web3Provider: function Web3Provider() {},
      JsonRpcProvider: function JsonRpcProvider() {},
    },
    Contract: function Contract() {
      return {
        totalStaked: async () => ({ toString: () => '0' }),
        totalSupply: async () => ({ toString: () => '0' }),
        balanceOf: async () => ({ toString: () => '0' }),
      };
    },
    utils: {
      formatEther: (value) => String(Number(value) / 1e18),
      parseEther: (value) => value,
    },
  };
  window.ethers = ethers;
  window.AETHERON_PRESALE_CONFIG = {
    liquidityAuthorized: options.liquidityAuthorized === true,
    aethTokenAddress: '0xecf7E17faE148C01E1b5008A31Dfd2d1B6608E4e',
  };
  window.IntersectionObserver = FakeIntersectionObserver;

  const context = vm.createContext({
    window,
    document,
    localStorage,
    navigator: window.navigator,
    location: window.location,
    console: {
      log() {},
      warn() {},
      error() {},
    },
    alert: window.alert,
    setTimeout: () => 0,
    clearTimeout() {},
    setInterval: (callback, delay) => {
      const handle = { callback, delay };
      intervals.push(handle);
      return handle;
    },
    clearInterval() {},
    CustomEvent: window.CustomEvent,
    Event: window.Event,
    Node: window.Node,
    HTMLElement: window.HTMLElement,
    URL,
    ethers,
    fetch: options.fetch || (async () => ({
      ok: true,
      json: async () => ({ pairs: [] }),
    })),
    IntersectionObserver: FakeIntersectionObserver,
  });

  context.global = context;
  context.globalThis = context;
  context.self = window;
  window.fetch = context.fetch;

  vm.runInContext(dashboardCoreSource, context, { filename: 'dashboard-core.js' });
  vm.runInContext(indexSource, context, { filename: 'index.js' });

  return { window, document, context, intervals, observers };
}

async function waitFor(predicate, timeoutMs = 1000) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error('Timed out waiting for homepage polling startup');
    }
    await new Promise((resolve) => setImmediate(resolve));
  }
}

async function startHomepage(harness) {
  harness.window.dispatchEvent(new harness.window.Event('load'));
  await waitFor(() => harness.intervals.length >= 4);
}

test('homepage polling setup is idempotent when start runs twice', async () => {
  const harness = createHomepageContext();
  await startHomepage(harness);
  const firstDelays = harness.intervals.map(({ delay }) => delay).sort((a, b) => a - b);
  assert.deepEqual(firstDelays, [10000, 30000, 30000, 60000]);

  harness.window.dispatchEvent(new harness.window.Event('load'));
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  const secondDelays = harness.intervals.map(({ delay }) => delay).sort((a, b) => a - b);
  assert.deepEqual(secondDelays, [10000, 30000, 30000, 60000]);
  assert.equal(harness.intervals.length, 4);
});

test('homepage polling skips timer work while the document is hidden', async () => {
  let fetchCalls = 0;
  const harness = createHomepageContext({
    liquidityAuthorized: true,
    fetch: async () => {
      fetchCalls += 1;
      return {
        ok: true,
        json: async () => ({ pairs: [{ priceUsd: '1.25', priceChange: { h24: '0' }, volume: { h24: '0' }, liquidity: { usd: '0' }, fdv: '0' }] }),
      };
    },
  });

  await startHomepage(harness);
  const fetchesAfterStart = fetchCalls;
  assert.ok(fetchesAfterStart >= 1, 'visible startup should still fetch live homepage data');

  harness.document.visibilityState = 'hidden';

  for (const interval of harness.intervals) {
    await interval.callback();
  }
  assert.equal(fetchCalls, fetchesAfterStart);

  harness.document.visibilityState = 'visible';
  for (const interval of harness.intervals) {
    await interval.callback();
  }
  assert.ok(fetchCalls > fetchesAfterStart, 'visible timer ticks should resume homepage polling work');
});

test('homepage stats polling allows only one in-flight updateStats request', async () => {
  let fetchCalls = 0;
  let resolveFetch;
  const harness = createHomepageContext({
    liquidityAuthorized: true,
    fetch: () => {
      fetchCalls += 1;
      return new Promise((resolve) => {
        resolveFetch = resolve;
      });
    },
  });

  const firstUpdate = harness.context.updateStats();
  const overlappingUpdate = harness.context.updateStats();
  assert.equal(fetchCalls, 1);

  resolveFetch({
    ok: true,
    json: async () => ({ pairs: [{ priceUsd: '1.25', priceChange: { h24: '1.5' }, volume: { h24: '0' }, liquidity: { usd: '0' }, fdv: '1000' }] }),
  });
  await Promise.all([firstUpdate, overlappingUpdate]);

  const recovered = harness.context.updateStats();
  assert.equal(fetchCalls, 2);
  resolveFetch({
    ok: true,
    json: async () => ({ pairs: [{ priceUsd: '1.50', priceChange: { h24: '1.5' }, volume: { h24: '0' }, liquidity: { usd: '0' }, fdv: '1000' }] }),
  });
  await recovered;
});

test('homepage price polling skips a second tick while the first request is pending', async () => {
  let fetchCalls = 0;
  let resolveFetch;
  const harness = createHomepageContext({
    liquidityAuthorized: true,
    fetch: () => {
      fetchCalls += 1;
      return new Promise((resolve) => {
        resolveFetch = resolve;
      });
    },
  });

  const firstUpdate = harness.context.updatePriceWithChange();
  const overlappingUpdate = harness.context.updatePriceWithChange();
  assert.equal(fetchCalls, 1);

  resolveFetch({
    ok: true,
    json: async () => ({ pairs: [{ priceUsd: '1.25', priceChange: { h24: '1.5' } }] }),
  });
  await Promise.all([firstUpdate, overlappingUpdate]);

  const recovered = harness.context.updatePriceWithChange();
  assert.equal(fetchCalls, 2);
  resolveFetch({
    ok: true,
    json: async () => ({ pairs: [{ priceUsd: '1.50', priceChange: { h24: '1.5' } }] }),
  });
  await recovered;
});

test('homepage stats polling recovers the in-flight guard after a rejected fetch', async () => {
  let fetchCalls = 0;
  const harness = createHomepageContext({
    liquidityAuthorized: true,
    fetch: async () => {
      fetchCalls += 1;
      if (fetchCalls === 1) {
        throw new Error('network down');
      }
      return {
        ok: true,
        json: async () => ({ pairs: [{ priceUsd: '1.25', priceChange: { h24: '0' }, volume: { h24: '0' }, liquidity: { usd: '0' }, fdv: '0' }] }),
      };
    },
  });

  await harness.context.updateStats();
  await harness.context.updateStats();
  assert.equal(fetchCalls, 2);
});
