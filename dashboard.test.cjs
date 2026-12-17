const fs = require('fs');
const path = require('path');
const vm = require('vm');
let parseHTML;
beforeAll(async () => {
  ({ parseHTML } = await import('linkedom'));
});

function createStorage() {
  const store = new Map();

  return {
    getItem: jest.fn((key) => (store.has(key) ? store.get(key) : null)),
    setItem: jest.fn((key, value) => {
      store.set(key, String(value));
    }),
    removeItem: jest.fn((key) => {
      store.delete(key);
    }),
    clear: jest.fn(() => {
      store.clear();
    }),
  };
}

function createDashboardContext(html, options = {}) {
  const dom = parseHTML(html);
  const { window, document } = dom;
  const localStorage = createStorage();

  Object.defineProperty(document, 'readyState', {
    configurable: true,
    value: options.readyState || 'complete',
  });

  window.localStorage = localStorage;
  window.alert = jest.fn();
  window.open = jest.fn();
  window.showToast = jest.fn();
  window.navigator.clipboard = {
    writeText: jest.fn().mockResolvedValue(undefined),
  };
  window.console = console;
  window.dashboard = {
    walletAccount: null,
  };

  const ethers = {
    providers: {
      Web3Provider: jest.fn((providerLike) => ({
        providerLike,
        getSigner: () => ({
          getAddress: async () =>
            options.connectedAccount || providerLike.accounts?.[0] || '0x0000000000000000000000000000000000000001',
        }),
        getBalance: async () => '1000000000000000000',
      })),
    },
    utils: {
      formatEther: (value) => String(Number(value) / 1e18),
      parseEther: (value) => value,
    },
    Contract: jest.fn(() => ({
      balanceOf: async () => '2500000000000000000',
      transfer: jest.fn(),
      stake: jest.fn(),
    })),
  };

  const context = vm.createContext({
    window,
    document,
    localStorage,
    navigator: window.navigator,
    location: window.location,
    console,
    alert: window.alert,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    CustomEvent: window.CustomEvent,
    Event: window.Event,
    Node: window.Node,
    HTMLElement: window.HTMLElement,
    URL,
    ethers,
  });

  context.global = context;
  context.globalThis = context;
  context.self = window;
  context.navigator.clipboard = window.navigator.clipboard;
  window.ethers = ethers;

  return { window, document, localStorage, context };
}

function runScript(context, filename) {
  const scriptPath = path.join(__dirname, filename);
  const scriptSource = fs.readFileSync(scriptPath, 'utf8');
  vm.runInContext(scriptSource, context, { filename });
}

describe('Dashboard wallet wiring', () => {
  test('renders chooser options for injected wallets and WalletConnect', () => {
    const { window, document, context } = createDashboardContext(`
      <!DOCTYPE html>
      <html>
        <body>
          <button id="connectBtn">Connect</button>
          <div id="walletInfo"></div>
          <span id="walletType">-</span>
          <span id="accountAddress">-</span>
          <span id="ethBalance">-</span>
          <span id="aethBalance">-</span>
        </body>
      </html>
    `);

    window.ethereum = {
      providers: [
        { isMetaMask: true },
        { isCoinbaseWallet: true },
      ],
    };

    runScript(context, 'dashboard-main.js');

    window.openWalletChooser();

    const options = document.getElementById('walletChooserOptions');
    expect(options).toBeTruthy();
    expect(options.textContent).toContain('MetaMask');
    expect(options.textContent).toContain('Coinbase Wallet');
    expect(options.textContent).toContain('WalletConnect');
  });

  test('WalletConnect uses the main dashboard connection path', async () => {
    const account = '0x1234567890abcdef1234567890abcdef12345678';
    const { window, document, localStorage, context } = createDashboardContext(
      `
        <!DOCTYPE html>
        <html>
          <body>
            <button id="connectBtn">Connect</button>
            <button id="walletConnectBtn">WalletConnect</button>
            <div id="walletInfo"></div>
            <span id="walletStatusText"></span>
            <span id="walletStatusIcon"></span>
            <span id="walletType">-</span>
            <span id="accountAddress">-</span>
            <span id="ethBalance">-</span>
            <span id="aethBalance">-</span>
          </body>
        </html>
      `,
      {
        connectedAccount: account,
      },
    );

    const wcProvider = {
      accounts: [account],
      connect: jest.fn().mockResolvedValue([account]),
      on: jest.fn(),
      request: jest.fn().mockRejectedValue({ code: -32601 }),
    };

    window['@walletconnect/ethereum-provider'] = {
      EthereumProvider: {
        init: jest.fn().mockResolvedValue(wcProvider),
      },
    };
    window.AETHERON_WALLETCONNECT_PROJECT_ID = 'test-project-id';

    runScript(context, 'dashboard-main.js');
    runScript(context, 'dashboard-wallet.js');

    await window.connectWalletConnect();

    expect(
      window['@walletconnect/ethereum-provider'].EthereumProvider.init,
    ).toHaveBeenCalled();
    expect(wcProvider.connect).toHaveBeenCalled();
    expect(localStorage.setItem).toHaveBeenCalledWith(
      'aetheron_connected_wallet',
      'walletconnect',
    );
    expect(localStorage.setItem).toHaveBeenCalledWith(
      'aetheron_connected',
      account,
    );
    expect(document.getElementById('walletType').textContent).toBe('WalletConnect');
    expect(document.getElementById('walletStatusText').textContent).toBe(
      'Wallet connected',
    );
    expect(window.dashboard.walletAccount).toBe(account);
  });

  test('WalletConnect passes app metadata into the v2 connector', async () => {
    const account = '0x9999999999999999999999999999999999999999';
    const { window, document, context } = createDashboardContext(
      `
        <!DOCTYPE html>
        <html>
          <head>
            <meta name="walletconnect-project-id" content="test-project-id">
          </head>
          <body>
            <button id="connectBtn">Connect</button>
            <button id="walletConnectBtn">WalletConnect</button>
            <div id="walletInfo"></div>
            <span id="walletStatusText"></span>
            <span id="walletStatusIcon"></span>
            <span id="walletType">-</span>
            <span id="accountAddress">-</span>
            <span id="ethBalance">-</span>
            <span id="aethBalance">-</span>
          </body>
        </html>
      `,
      {
        connectedAccount: account,
      },
    );

    const wcProvider = {
      accounts: [account],
      connect: jest.fn().mockResolvedValue([account]),
      on: jest.fn(),
      request: jest.fn().mockRejectedValue({ code: -32601 }),
    };
    window['@walletconnect/ethereum-provider'] = {
      EthereumProvider: {
        init: jest.fn().mockResolvedValue(wcProvider),
      },
    };

    runScript(context, 'dashboard-main.js');
    runScript(context, 'dashboard-wallet.js');

    await window.connectWalletConnect();

    expect(
      window['@walletconnect/ethereum-provider'].EthereumProvider.init,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({
          description: 'Aetheron Platform Dashboard',
          name: 'Aetheron Platform',
        }),
        optionalChains: [8453],
        projectId: 'test-project-id',
        showQrModal: true,
      }),
    );
    expect(document.getElementById('walletType').textContent).toBe('WalletConnect');
  });

  test('WalletConnect falls back to browser wallets when no project ID is configured', async () => {
    const { window, context } = createDashboardContext(
      `
        <!DOCTYPE html>
        <html>
          <body>
            <button id="connectBtn">Connect</button>
            <button id="walletConnectBtn">WalletConnect</button>
            <span id="walletStatusText"></span>
            <span id="walletStatusIcon"></span>
            <span id="walletType">-</span>
            <span id="accountAddress">-</span>
            <span id="ethBalance">-</span>
            <span id="aethBalance">-</span>
          </body>
        </html>
      `,
    );

    window.ethereum = { isMetaMask: true };
    window.AETHERON_WALLETCONNECT_PROJECT_ID = '';
    window.WalletConnectProvider = undefined;
    window.connectWallet = jest.fn().mockResolvedValue(true);

    runScript(context, 'dashboard-wallet.js');

    await window.connectWalletConnect();

    expect(window.connectWallet).toHaveBeenCalledWith({
      auto: false,
      walletType: 'browser',
    });
    expect(window.showToast).toHaveBeenCalled();
  });

  test('MetaMask falls back to the multichain bridge when no extension is installed', async () => {
    const account = '0x2222222222222222222222222222222222222222';
    const { window, document, localStorage, context } = createDashboardContext(
      `
        <!DOCTYPE html>
        <html>
          <body>
            <button id="connectBtn">Connect</button>
            <div id="walletInfo"></div>
            <span id="walletType">-</span>
            <span id="accountAddress">-</span>
            <span id="ethBalance">-</span>
            <span id="aethBalance">-</span>
          </body>
        </html>
      `,
      {
        connectedAccount: account,
      },
    );

    const multichainProvider = {
      accounts: [account],
      isAetheronMetaMaskMultichain: true,
      isMetaMask: true,
      on: jest.fn(),
      removeListener: jest.fn(),
      request: jest.fn(async ({ method }) => {
        if (method === 'eth_accounts' || method === 'eth_requestAccounts') {
          return [account];
        }

        if (
          method === 'wallet_switchEthereumChain' ||
          method === 'wallet_addEthereumChain'
        ) {
          return null;
        }

        if (method === 'eth_chainId') {
          return '0x89';
        }

        return null;
      }),
    };

    window.AetheronMetaMaskMultichain = {
      isReady: jest.fn(() => true),
      connect: jest.fn().mockResolvedValue(multichainProvider),
      getProvider: jest.fn(() => multichainProvider),
    };

    runScript(context, 'dashboard-main.js');

    await window.connectWallet({
      auto: false,
      walletType: 'metamask',
    });

    expect(window.AetheronMetaMaskMultichain.connect).toHaveBeenCalledWith({
      forceRequest: true,
    });
    expect(localStorage.setItem).toHaveBeenCalledWith(
      'aetheron_connected_wallet',
      'metamask',
    );
    expect(localStorage.setItem).toHaveBeenCalledWith(
      'aetheron_connected',
      account,
    );
    expect(document.getElementById('walletType').textContent).toBe('MetaMask');
    expect(window.dashboard.walletAccount).toBe(account);
  });

  test('body actions wire profile and referral buttons', async () => {
    const account = '0xabc1230000000000000000000000000000000000';
    const { window, document, context } = createDashboardContext(
      `
        <!DOCTYPE html>
        <html>
          <body>
            <a class="skip-to-content" href="#mainContent">Skip</a>
            <main id="mainContent"></main>
            <button id="editProfileBtn1">Edit Profile</button>
            <button id="copyReferralBtn">Copy referral</button>
            <input id="referralLink" value="" />
            <div id="profileModal" class="modal-bg" hidden>
              <div class="modal">
                <button class="close-modal-btn" type="button">x</button>
                <input id="nicknameInput" />
                <button id="closeProfileModal" type="button">Cancel</button>
              </div>
            </div>
            <span id="accountAddress">${account}</span>
          </body>
        </html>
      `,
      {
        connectedAccount: account,
      },
    );

    runScript(context, 'dashboard-body-init.js');

    document
      .getElementById('editProfileBtn1')
      .dispatchEvent(new window.Event('click', { bubbles: true }));

    expect(document.getElementById('profileModal').hidden).toBe(false);

    document
      .getElementById('copyReferralBtn')
      .dispatchEvent(new window.Event('click', { bubbles: true }));

    await Promise.resolve();

    expect(document.getElementById('referralLink').value).toContain(account);
    expect(window.showToast).toHaveBeenCalled();
  });
});

describe('Dashboard polling lifecycle', () => {
  test('starts polling once and skips timer work while the document is hidden', () => {
    const { window, document, context } = createDashboardContext(
      '<!DOCTYPE html><html><body></body></html>',
    );
    const intervals = [];
    context.setInterval = jest.fn((callback, delay) => {
      const handle = { callback, delay };
      intervals.push(handle);
      return handle;
    });
    context.setTimeout = jest.fn();
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });

    runScript(context, 'dashboard.js');

    const dashboard = window.dashboard;
    const updateLiveStats = jest
      .spyOn(dashboard, 'updateLiveStats')
      .mockResolvedValue(undefined);
    const updateCommunityStats = jest
      .spyOn(dashboard, 'updateCommunityStats')
      .mockImplementation(() => {});
    const checkTradingMilestones = jest
      .spyOn(dashboard, 'checkTradingMilestones')
      .mockImplementation(() => {});

    dashboard.startRealTimeUpdates();
    expect(intervals).toHaveLength(2);
    expect(intervals.map(({ delay }) => delay)).toEqual([30000, 300000]);

    intervals[0].callback();
    intervals[1].callback();
    expect(updateLiveStats).not.toHaveBeenCalled();
    expect(updateCommunityStats).not.toHaveBeenCalled();
    expect(checkTradingMilestones).not.toHaveBeenCalled();

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    intervals[0].callback();
    intervals[1].callback();
    expect(updateLiveStats).toHaveBeenCalledTimes(1);
    expect(updateCommunityStats).toHaveBeenCalledTimes(1);
    expect(checkTradingMilestones).toHaveBeenCalledTimes(1);
    expect(context.setInterval).toHaveBeenCalledTimes(2);
  });

  test('allows only one live-stat request at a time', async () => {
    const { window, document, context } = createDashboardContext(
      '<!DOCTYPE html><html><body></body></html>',
    );
    let resolveFetch;
    context.setInterval = jest.fn();
    context.fetch = jest.fn(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );
    context.setTimeout = jest.fn();

    runScript(context, 'dashboard.js');

    for (const id of ['live-price', 'live-volume', 'live-holders']) {
      const element = document.createElement('span');
      element.id = id;
      document.body.appendChild(element);
    }

    const priceElement = document.getElementById('live-price');
    const dashboard = window.dashboard;
    dashboard.communityStats = { totalHolders: 12 };

    const firstUpdate = dashboard.updateLiveStats();
    const overlappingUpdate = dashboard.updateLiveStats();
    expect(context.fetch).toHaveBeenCalledTimes(1);

    resolveFetch({
      json: async () => ({ pairs: [{ priceUsd: '0.123456' }] }),
    });
    await Promise.all([firstUpdate, overlappingUpdate]);

    expect(priceElement.textContent).toBe('$0.123456');
    expect(dashboard.liveStatsUpdateInFlight).toBe(false);

    const subsequentUpdate = dashboard.updateLiveStats();
    expect(context.fetch).toHaveBeenCalledTimes(2);
    resolveFetch({
      json: async () => ({ pairs: [{ priceUsd: '0.654321' }] }),
    });
    await subsequentUpdate;
    expect(priceElement.textContent).toBe('$0.654321');
  });
});

describe('Dashboard rendering lifecycle', () => {
  test('memoizes unchanged transaction, reward, and achievement rows', () => {
    const { window, document, localStorage, context } = createDashboardContext(`
      <!DOCTYPE html>
      <html>
        <body>
          <table id="txHistoryTable"><tbody></tbody></table>
          <select id="txTypeFilter"><option value="all">All</option></select>
          <input id="txDateFilter" />
          <div id="volume-progress"></div>
          <span id="volume-text"></span>
          <ul id="trading-rewards"></ul>
          <ul id="achievements-list"></ul>
        </body>
      </html>
    `);
    context.setInterval = jest.fn();
    context.setTimeout = jest.fn();

    runScript(context, 'dashboard.js');
    const dashboard = window.dashboard;

    localStorage.setItem(
      'aetheron-tx-history',
      JSON.stringify([
        {
          date: '2026-11-12',
          type: 'stake',
          amount: '10',
          token: 'AETH',
          status: 'confirmed',
        },
      ]),
    );
    dashboard.renderTxHistory();
    const transactionRow = document.querySelector('#txHistoryTable tbody tr');
    dashboard.renderTxHistory();
    expect(document.querySelector('#txHistoryTable tbody tr')).toBe(transactionRow);

    const rewardRow = document.querySelector('#trading-rewards li');
    dashboard.tradingRewards.currentProgress = 10;
    dashboard.updateTradingRewards();
    expect(document.querySelector('#trading-rewards li')).toBe(rewardRow);

    const achievementRow = document.querySelector('#achievements-list li');
    dashboard.updateAchievements();
    expect(document.querySelector('#achievements-list li')).toBe(achievementRow);

    dashboard.tradingRewards.currentProgress = 100;
    dashboard.updateTradingRewards();
    expect(document.querySelector('#trading-rewards li')).not.toBe(rewardRow);
  });

  test('refreshes cached dashboard elements after a node is replaced', () => {
    const { window, document, context } = createDashboardContext(
      '<!DOCTYPE html><html><body><span id="cached-target">old</span></body></html>',
    );
    context.setInterval = jest.fn();
    context.setTimeout = jest.fn();
    const getElementById = jest.spyOn(document, 'getElementById');

    runScript(context, 'dashboard.js');

    const dashboard = window.dashboard;
    getElementById.mockClear();
    const original = dashboard.getDashboardElement('cached-target');
    expect(dashboard.getDashboardElement('cached-target')).toBe(original);
    expect(getElementById).toHaveBeenCalledTimes(1);

    original.remove();
    const replacement = document.createElement('span');
    replacement.id = 'cached-target';
    document.body.appendChild(replacement);

    expect(dashboard.getDashboardElement('cached-target')).toBe(replacement);
    expect(getElementById).toHaveBeenCalledTimes(2);
  });

  test('updates an existing chart instance when canvas and type are unchanged', () => {
    const { window, document, context } = createDashboardContext(
      '<!DOCTYPE html><html><body><canvas id="chart"></canvas></body></html>',
    );
    context.setInterval = jest.fn();
    context.setTimeout = jest.fn();
    const canvas = document.getElementById('chart');
    const charts = [];
    context.Chart = jest.fn((chartCanvas, config) => {
      const chart = {
        canvas: chartCanvas,
        config: { type: config.type },
        data: config.data,
        options: config.options,
        update: jest.fn(),
        destroy: jest.fn(),
      };
      charts.push(chart);
      return chart;
    });
    window.Chart = context.Chart;

    runScript(context, 'dashboard.js');

    const firstConfig = {
      type: 'line',
      data: { labels: ['first'], datasets: [{ data: [1] }] },
      options: { responsive: true },
    };
    const first = context.renderChartInstance('testChart', canvas, firstConfig);
    const nextConfig = {
      type: 'line',
      data: { labels: ['next'], datasets: [{ data: [2] }] },
      options: { responsive: false },
    };
    const updated = context.renderChartInstance('testChart', canvas, nextConfig);

    expect(updated).toBe(first);
    expect(context.Chart).toHaveBeenCalledTimes(1);
    expect(first.update).toHaveBeenCalledTimes(1);
    expect(first.destroy).not.toHaveBeenCalled();
    expect(first.data.labels).toEqual(['next']);
    expect(first.options).toEqual({ responsive: false });

    const replacementCanvas = document.createElement('canvas');
    const replacement = context.renderChartInstance(
      'testChart',
      replacementCanvas,
      nextConfig,
    );
    expect(replacement).not.toBe(first);
    expect(first.destroy).toHaveBeenCalledTimes(1);
    expect(charts).toHaveLength(2);
  });
});

describe('Dashboard shared core', () => {
  test('runs DOM-ready callbacks once and handles scripts loaded after readiness', () => {
    const { window, document, context } = createDashboardContext(
      '<!DOCTYPE html><html><body></body></html>',
      { readyState: 'loading' },
    );
    const addEventListener = jest.spyOn(document, 'addEventListener');

    runScript(context, 'dashboard-core.js');

    const callback = jest.fn();
    window.AetheronDashboardCore.onDomReady('test-init', callback);
    window.AetheronDashboardCore.onDomReady('test-init', jest.fn());
    expect(addEventListener).toHaveBeenCalledTimes(1);
    expect(addEventListener).toHaveBeenCalledWith(
      'DOMContentLoaded',
      callback,
      { once: true },
    );

    document.dispatchEvent(new window.Event('DOMContentLoaded'));
    expect(callback).toHaveBeenCalledTimes(1);
    window.AetheronDashboardCore.onDomReady('test-init', jest.fn());
    expect(callback).toHaveBeenCalledTimes(1);

    Object.defineProperty(document, 'readyState', {
      configurable: true,
      value: 'complete',
    });
    const lateCallback = jest.fn();
    window.AetheronDashboardCore.onDomReady('late-init', lateCallback);
    expect(lateCallback).toHaveBeenCalledTimes(1);
  });

  test('preserves cache expiry behavior and loads before the shipped app entry', () => {
    const { window, context } = createDashboardContext(
      '<!DOCTYPE html><html><body></body></html>',
    );

    runScript(context, 'dashboard-core.js');

    const { cache } = window.AetheronDashboardCore;
    cache.set('transaction-history', ['entry']);
    expect(cache.get('transaction-history')).toEqual(['entry']);
    window.localStorage.setItem(
      'aeth_cache_transaction-history',
      JSON.stringify({ value: ['entry'], expiry: 0 }),
    );
    expect(cache.get('transaction-history')).toBeNull();
    expect(window.localStorage.removeItem).toHaveBeenCalledWith(
      'aeth_cache_transaction-history',
    );

    const indexHtml = fs.readFileSync(
      path.join(__dirname, 'index.html'),
      'utf8',
    );
    expect(indexHtml.indexOf('dashboard-core.js')).toBeLessThan(
      indexHtml.indexOf('index.js?v='),
    );
    expect(fs.readFileSync(path.join(__dirname, 'index.js'), 'utf8')).toContain(
      'window.AetheronDashboardCore',
    );
  });
});
