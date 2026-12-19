import { renderWalletStatus, renderTransactions, createIndexWalletChooserModal, renderUserStakes } from './index-safe-renderers.js';

const CONFIG = window.AETHERON_PRESALE_CONFIG || {};
const TOKEN = CONFIG.aethTokenAddress || CONFIG.tokenAddress || '0xecf7E17faE148C01E1b5008A31Dfd2d1B6608E4e';
const PRESALE = CONFIG.presaleContractAddress || CONFIG.presaleAddress || '0xe0A3B6368312dFd3E7E76202e673f895f8235A3d';
const MINIMUM = CONFIG.minContribution || CONFIG.minimumPurchaseEth || '0.0003';
const RATE = Number(CONFIG.tokensPerEth || 1000000);
const BASESCAN_TOKEN = `https://basescan.org/token/${TOKEN}`;
const BASESCAN_PRESALE = `https://basescan.org/address/${PRESALE}#code`;

window.BASE_RPC_URLS = CONFIG.publicRpcUrls || CONFIG.rpcUrls || ['https://mainnet.base.org', 'https://base.drpc.org', 'https://rpc.ankr.com/base'];
// Backward-compatible alias for older homepage runtime code. Values are Base RPC endpoints only.
window.POLYGON_RPC_URLS = window.BASE_RPC_URLS;

function replaceText(root, replacements) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach((node) => {
    let value = node.nodeValue;
    replacements.forEach(([from, to]) => { value = value.split(from).join(to); });
    node.nodeValue = value;
  });
}

function setMeta(selector, content) {
  const node = document.querySelector(selector);
  if (node) node.setAttribute('content', content);
}

function setCardCopy(card, title, description) {
  if (!card) return;
  const heading = card.querySelector('h3');
  const copy = card.querySelector('p');
  if (heading) heading.textContent = title;
  if (copy) copy.textContent = description;
}

function makeButtonLink(button, href) {
  if (!button) return;
  button.removeAttribute('onclick');
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    window.location.assign(href);
  }, true);
}

function lockPublicAdminControls() {
  // The public homepage is intentionally read-only. Owner write operations belong in a
  // separately reviewed operator workflow, not in a consumer-facing page.
  const adminPanel = document.getElementById('adminPanel');
  if (adminPanel) adminPanel.remove();
}

function reconcilePublicHomepage() {
  document.title = 'Aetheron (AETH) | Base Mainnet Platform';
  const description = 'Explore Aetheron on Base Mainnet. V1 is the legacy deployed token; the recorded presale window has ended and refunds are available. V2 is prepared but not deployed. Canonical liquidity remains unavailable until a verified Base pool is published.';
  setMeta('meta[name="description"]', description);
  setMeta('meta[property="og:title"]', 'Aetheron (AETH) | Base Mainnet Platform');
  setMeta('meta[property="og:description"]', description);
  setMeta('meta[name="twitter:title"]', 'Aetheron (AETH) | Base Mainnet Platform');
  setMeta('meta[name="twitter:description"]', description);

  replaceText(document.body, [
    ['0xecf7E17faE148C01E1b5008A31Dfd2d1B6608E4e', TOKEN],
    ['0xAb5a...9671e', `${TOKEN.slice(0, 8)}...${TOKEN.slice(-4)}`],
    ['Polygon Mainnet', 'Base Mainnet'],
    ['PolygonScan', 'BaseScan'],
    ['Polygon DeFi Command', 'Base DeFi Command'],
    ['MATIC', 'ETH'],
    ['QuickSwap', 'Base launch'],
    ['1 ETH = 1000 AETH', `1 ETH = ${RATE.toLocaleString()} AETH`],
    ['Min 0.001 ETH', `Min ${MINIMUM} ETH`],
    ['Minimum: 0.001 ETH', `Minimum: ${MINIMUM} ETH`],
    ['100+ Holders', 'Canonical Base token'],
    ['futuristic staking, analytics', 'Base token status, analytics'],
    ['staking, analytics, and live ecosystem tracking', 'token status, analytics, and ecosystem tracking'],
    ['trading opportunities', 'platform and launch notices']
  ]);

  document.querySelectorAll('a').forEach((link) => {
    const href = link.getAttribute('href') || '';
    if (/quickswap|dexscreener\.com\/polygon/i.test(href)) {
      link.href = 'presale.html';
      link.removeAttribute('target');
    } else if (/polygonscan/i.test(href)) {
      link.href = BASESCAN_TOKEN;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
  });

  const oldStakingNav = [...document.querySelectorAll('a.nav-link')].find((link) => link.getAttribute('href') === '#staking');
  if (oldStakingNav) {
    oldStakingNav.href = 'presale.html';
    oldStakingNav.textContent = 'Launch Status';
  }

  const copy = document.getElementById('copyContractBtn');
  if (copy) copy.dataset.contract = TOKEN;
  const copyText = document.getElementById('copyBtnText');
  if (copyText) copyText.textContent = TOKEN;
  document.querySelectorAll('.contract-address, .contract-address-info').forEach((node) => { node.textContent = TOKEN; });

  const holderCount = document.getElementById('liveHoldersCount');
  if (holderCount) {
    holderCount.textContent = 'Base';
    const container = holderCount.parentElement;
    if (container) container.lastChild.textContent = ' on Base';
  }

  const presaleInput = document.getElementById('presaleMaticInput');
  if (presaleInput) {
    presaleInput.min = MINIMUM;
    presaleInput.step = '0.0001';
    presaleInput.placeholder = `Min ${MINIMUM} ETH`;
    presaleInput.setAttribute('aria-describedby', 'presaleRate');
  }
  const rate = document.getElementById('presaleRate');
  if (rate) rate.textContent = `(1 ETH = ${RATE.toLocaleString()} AETH)`;
  makeButtonLink(document.getElementById('presaleBuyBtn'), 'presale.html');
  makeButtonLink(document.getElementById('viewOnScanBtn'), BASESCAN_TOKEN);

  window.calcPresaleTokens = function () {
    const input = document.getElementById('presaleMaticInput');
    const output = document.getElementById('presaleTokenOutput');
    if (!input || !output) return;
    const amount = Number(input.value) || 0;
    output.value = `${(amount * RATE).toLocaleString(undefined, { maximumFractionDigits: 2 })} AETH`;
  };
  window.connectWalletForPresale = () => window.location.assign('presale.html');

  document.querySelectorAll('.hero-panel-card').forEach((card) => {
    const label = card.querySelector('.hero-panel-label');
    const value = card.querySelector('.hero-panel-value');
    if (!label || !value) return;
    if (label.textContent.trim() === 'Network') value.textContent = 'Base Mainnet';
    if (label.textContent.trim() === 'Max APY') { label.textContent = 'Launch Status'; value.textContent = 'Market setup pending'; }
    if (label.textContent.trim() === 'Contract') value.textContent = `${TOKEN.slice(0, 8)}...${TOKEN.slice(-4)}`;
    if (label.textContent.trim() === 'Utility') value.textContent = 'Verify, track, and explore on Base';
  });

  document.querySelectorAll('a.feature-card[href="presale.html"]').forEach((card) => {
    setCardCopy(card, 'AETH Base Launch Status', 'Review the Base deployment and launch status. Public purchases and canonical liquidity remain unavailable.');
  });
  document.querySelectorAll('a.feature-card[href="#staking"]').forEach((card) => {
    card.href = 'staking-calculator.html';
    setCardCopy(card, 'Staking Planner', 'Model potential scenarios while the public Base staking program remains in planning.');
  });
  setCardCopy(document.querySelector('a.feature-card[href="social-trading/index.html"]'), 'Social Trading Roadmap', 'Preview the planned community trading and signal-sharing experience.');
  setCardCopy(document.querySelector('a.feature-card[href="yield-aggregator/index.html"]'), 'Yield Tools Roadmap', 'Explore the planned Base yield research and comparison toolkit.');
  setCardCopy(document.querySelector('a.feature-card[href="nft-integration/index.html"]'), 'NFT Integration Roadmap', 'Preview planned NFT utility and ecosystem integrations.');

  const priceCard = document.getElementById('priceValue')?.closest('.stat-card');
  if (priceCard) {
    const label = priceCard.querySelector('.label');
    if (label) label.textContent = 'Recorded Presale Rate';
  }
  const factualStats = () => {
    const value = document.getElementById('priceValue');
    if (value && value.textContent !== '1M AETH / ETH') value.textContent = '1M AETH / ETH';
    const change = document.getElementById('priceChange');
    if (change) change.innerHTML = '<i class="fas fa-shield-check"></i> <span>No canonical DEX market</span>';
  };
  factualStats();
  const statObserver = new MutationObserver(factualStats);
  const priceValue = document.getElementById('priceValue');
  if (priceValue) statObserver.observe(priceValue, { childList: true, characterData: true, subtree: true });

  const tradeLink = document.querySelector('.price-action-row a');
  if (tradeLink) {
    tradeLink.href = 'presale.html';
    tradeLink.removeAttribute('target');
    const title = tradeLink.querySelector('.fw-600');
    const subtitle = tradeLink.querySelector('.text-sm');
    if (title) title.textContent = 'AETH Launch Status';
    if (subtitle) subtitle.textContent = 'Canonical liquidity unavailable';
  }

  const calculatorTitle = [...document.querySelectorAll('.card-title')].find((node) => node.textContent.trim() === 'Rewards Calculator');
  if (calculatorTitle) calculatorTitle.textContent = 'Rewards Planner';
  const calcLabel = document.querySelector('label[for="calcAmount"]');
  if (calcLabel) calcLabel.textContent = 'Illustrative AETH amount';
  const calcButton = document.getElementById('calcBtn');
  if (calcButton) calcButton.innerHTML = '<i class="fas fa-calculator"></i> Estimate Scenario';

  const faqAnswers = document.querySelectorAll('.faq-answer');
  if (faqAnswers[0]) faqAnswers[0].innerHTML = `<p>Public AETH purchases are paused because the recorded presale window has ended.</p><p>The on-chain tradingEnabled flag is true, but it is not evidence of public market readiness; canonical liquidity remains unavailable until a verified Base pool is published.</p><p>Use the <a class="primary-link" href="presale.html">Base launch-status page</a> for the canonical contracts and current release state.</p>`;
  if (faqAnswers[1]) faqAnswers[1].innerHTML = '<p>Public staking is not advertised as active. The calculator is a planning tool until a verified Base staking contract and final reward schedule are published.</p>';
  if (faqAnswers[2]) faqAnswers[2].innerHTML = '<p>The legacy V1 contract stores historical 3% buy and 5% sell settings, but no canonical Base DEX pool is configured. The prepared V2 candidate uses standard ERC-20 transfers with no transfer tax.</p>';
  if (faqAnswers[3]) faqAnswers[3].innerHTML = `<p>The presale and AETH token source code are verified on BaseScan. Source verification is not the same as an independent security audit. The recorded presale window has ended, so no public purchase should be attempted from this page.</p><p><a class="primary-link" target="_blank" rel="noopener noreferrer" href="${BASESCAN_PRESALE}">View verified presale contract</a></p>`;
  if (faqAnswers[4]) faqAnswers[4].innerHTML = '<p>Staking is not live. Withdrawal mechanics and rewards are not available or guaranteed.</p><p>Public AETH staking is not active. There is currently no verified Base staking deployment, lock period, reward schedule, or public unstaking and emergency-withdrawal feature to use.</p><p>The staking calculator is illustrative only. Do not transfer tokens to any staking address based on projected rewards.</p>';
  if (faqAnswers[5]) faqAnswers[5].innerHTML = `<p>Click “Add to MetaMask,” or add the token manually:</p><ul><li><strong>Network:</strong> Base Mainnet</li><li><strong>Contract:</strong> ${TOKEN}</li><li><strong>Symbol:</strong> AETH</li><li><strong>Decimals:</strong> 18</li></ul>`;

  lockPublicAdminControls();
}

function patchSafeRenderers() {
  window.checkWalletStatus = async function () {
    const status = document.getElementById('walletStatus');
    if (!status) return false;
    const wallet = window.resolveInjectedProvider?.() || window.ethereum;
    renderWalletStatus(status, wallet ? 'detected' : 'missing', wallet?.isCoinbaseWallet ? 'Coinbase Wallet' : wallet?.isMetaMask ? 'MetaMask' : 'Browser Wallet');
    return Boolean(wallet);
  };
  window.displayTransactions = function (transactions) {
    const list = document.getElementById('txList');
    if (list) renderTransactions(list, Array.isArray(transactions) ? transactions : []);
  };
  window.ensureWalletChooser = function () {
    let modal = document.getElementById('walletChooserModal');
    if (!modal) { modal = createIndexWalletChooserModal(); document.body.appendChild(modal); }
    return modal;
  };
  window.displayUserStakes = function (stakes) {
    const list = document.getElementById('userStakesList');
    if (list) renderUserStakes(list, Array.isArray(stakes) ? stakes : []);
  };
  window.showQRCode = function () {
    const modal = document.getElementById('qrModal');
    const container = document.getElementById('qrcode');
    if (!modal || !container || typeof QRCode === 'undefined') return;
    container.replaceChildren();
    new QRCode(container, { text: TOKEN, width: 256, height: 256, correctLevel: QRCode.CorrectLevel.H });
    modal.style.display = 'block';
  };
}

function init() {
  patchSafeRenderers();
  reconcilePublicHomepage();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
