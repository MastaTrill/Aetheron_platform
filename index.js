// index.js - Extracted from index.html inline <script>
// Homepage uses lazy ethers loading; wallet interactions load the library on demand.

const { cache, onDomReady } = window.AetheronDashboardCore;

// Contract Addresses - UPDATED for Base Mainnet
const AETH_ADDRESS = window.AETHERON_PRESALE_CONFIG?.aethTokenAddress || "0xecf7E17faE148C01E1b5008A31Dfd2d1B6608E4e";
const STAKING_ADDRESS = "0x896D9d37A67B0bBf81dde0005975DA7850FFa638";
const OWNER_ADDRESS = "0xDF5A2b892254C42F80000A029dfE8b311f777Bd5".toLowerCase();
const BASE_CHAIN_ID = '0x2105'; // 8453 in hex
const BASE_RPC_URLS = [
    'https://mainnet.base.org',
    'https://base.drpc.org',
    'https://rpc.ankr.com/base'
];

// ABIs
const AETH_ABI = [
    "function name() view returns (string)",
    "function symbol() view returns (string)",
    "function balanceOf(address) view returns (uint256)",
    "function transfer(address to, uint256 amount) returns (bool)",
    "function approve(address spender, uint256 amount) returns (bool)",
    "function decimals() view returns (uint8)",
    "function totalSupply() view returns (uint256)",
    "function owner() view returns (address)",
    "function tradingEnabled() view returns (bool)",
    "event Transfer(address indexed from, address indexed to, uint256 value)",
    "event Approval(address indexed owner, address indexed spender, uint256 value)"
];

const STAKING_ABI = [
    "function stake(uint256 poolId, uint256 amount)",
    "function unstake(uint256 stakeId)",
    "function claimRewards(uint256 stakeId)",
    "function calculateReward(address user, uint256 stakeId) view returns (uint256)",
    "function pools(uint256) view returns (uint256 lockDuration, uint256 rewardRate, uint256 totalStaked, bool isActive)",
    "function getUserStakesCount(address user) view returns (uint256)",
    "function getUserStake(address user, uint256 stakeId) view returns (uint256 amount, uint256 startTime, uint256 lastClaimTime, uint256 poolId, uint256 pendingReward, uint256 unlockTime)",
    "function totalStaked() view returns (uint256)",
    "function rewardBalance() view returns (uint256)",
    "event Staked(address indexed user, uint256 poolId, uint256 amount)",
    "event Unstaked(address indexed user, uint256 stakeId, uint256 amount)",
    "event RewardClaimed(address indexed user, uint256 stakeId, uint256 reward)"
];

let provider, signer, account;
let aethContract, stakingContract;
let readOnlyProvider; // For reading data without wallet connection
let injectedProvider;
let _transactions = [];
let priceWebSocket; // WebSocket for real-time price updates
let _reconnectAttempts = 0;
const _MAX_RECONNECT_ATTEMPTS = 5;
const _APP_VERSION = '1.4.3';

let _detectionAttempts = 0;
const _maxAttempts = 5;

let homepageReadOnlyPollingStarted = false;
let homepageLivePollingStarted = false;
let homepagePriceStreamStarted = false;
let statsUpdateInFlight = false;
let priceUpdateInFlight = false;
let holderCountUpdateInFlight = false;
let priceWithChangeUpdateInFlight = false;

function isHomepageDocumentHidden() {
    return document.visibilityState === 'hidden';
}

// The homepage's status, navigation and wallet chooser do not need the ethers
// bundle at first paint. Load it when chain stats enter view or on wallet action.
// Reuse one promise to avoid concurrent duplicate loads and preserve ordering.
let ethersLoadingPromise;
function ensureEthersReady() {
    if (window.ethers?.providers?.Web3Provider) return Promise.resolve(window.ethers);
    if (ethersLoadingPromise) return ethersLoadingPromise;
    ethersLoadingPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/ethers@5.7.2/dist/ethers.umd.min.js';
        script.async = true;
        script.crossOrigin = 'anonymous';
        script.onload = () => {
            if (window.ethers?.providers?.Web3Provider) resolve(window.ethers);
            else reject(new Error('Ethers loaded without the expected wallet API'));
        };
        script.onerror = () => reject(new Error('Unable to load the wallet library'));
        document.head.appendChild(script);
    }).catch((error) => {
        ethersLoadingPromise = null;
        throw error;
    });
    return ethersLoadingPromise;
}

// Initialize read-only provider for live data
function initReadOnlyProvider() {
    // Try multiple RPC endpoints for reliability
    for (const rpcUrl of BASE_RPC_URLS) {
        try {
            readOnlyProvider = new ethers.providers.JsonRpcProvider(rpcUrl);
            console.log('✅ Read-only provider initialized:', rpcUrl);
            
            // Initialize read-only contracts for displaying stats
            const readOnlyAethContract = new ethers.Contract(AETH_ADDRESS, AETH_ABI, readOnlyProvider);
            const readOnlyStakingContract = new ethers.Contract(STAKING_ADDRESS, STAKING_ABI, readOnlyProvider);
            
            return { aethContract: readOnlyAethContract, stakingContract: readOnlyStakingContract, rpcUrl };
        } catch (error) {
            console.warn(`⚠️ Failed to connect to ${rpcUrl}:`, error.message);
            continue;
        }
    }
    
    console.error('❌ All RPC endpoints failed');
    return null;
}

// Initialize
onDomReady('index-dom-ready', () => {
    initConnectButton();
    setDefaultValues();
});

function initConnectButton() {
    const connectBtn = document.getElementById('connectBtn');
    const disconnectBtn = document.getElementById('disconnectWalletBtn');
    if (disconnectBtn && disconnectBtn.dataset.walletBound !== 'true') {
        disconnectBtn.dataset.walletBound = 'true';
        disconnectBtn.addEventListener('click', async (event) => {
            event.preventDefault();
            event.stopPropagation();
            await disconnectWallet();
        });
    }
    if (!connectBtn || connectBtn.dataset.walletBound === 'true') {
        return;
    }

    connectBtn.dataset.walletBound = 'true';
    connectBtn.type = 'button';
    connectBtn.addEventListener('click', async (event) => {
        event.preventDefault();
        event.stopPropagation();
        await openWalletChooser();
    });
}

window.addEventListener('load', async () => {
    console.log('🚀 Aetheron Dashboard Loading...');
    
    // Initialize theme first
    initTheme();
    
    // Set default values immediately to avoid "Loading..." stuck state
    setDefaultValues();
    
    // Keep the connect wallet button bound even with late-loading scripts
    initConnectButton();
    
    // Preserve immediate navigation, wallet discovery and touch controls.
    // Read-only RPC data is secondary to the published launch-status notice.
    const startReadOnlyData = async () => {
        if (homepageReadOnlyPollingStarted) {
            return;
        }
        homepageReadOnlyPollingStarted = true;
        try {
            await ensureEthersReady();
            const readOnlyContracts = initReadOnlyProvider();
            if (readOnlyContracts) {
                if (!aethContract) aethContract = readOnlyContracts.aethContract;
                if (!stakingContract) stakingContract = readOnlyContracts.stakingContract;
                await updateStats();
                initializeWebSocket();
                setInterval(() => {
                    if (isHomepageDocumentHidden()) {
                        return;
                    }
                    void updateStats();
                }, 30000);
            } else {
                homepageReadOnlyPollingStarted = false;
            }
        } catch (error) {
            homepageReadOnlyPollingStarted = false;
            console.warn('Read-only chain data unavailable; published status remains visible:', error.message);
        }
    };
    // Public launch information is available in HTML before any chain request.
    // Initialize optional chain stats only when their section approaches view,
    // rather than consuming main-thread time while the visitor reads the hero.
    const statsSection = document.querySelector('.stats-grid');
    if (statsSection && 'IntersectionObserver' in window) {
        const statsObserver = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
                statsObserver.disconnect();
                void startReadOnlyData();
            }
        }, { rootMargin: '200px 0px' });
        statsObserver.observe(statsSection);
    } else {
        window.addEventListener('scroll', () => { void startReadOnlyData(); }, { once: true, passive: true });
    }

    // Then check for wallet
    detectWalletWithRetry();
    window.addEventListener('ethereum#initialized', handleEthereumInit, { once: true });
    setTimeout(() => {
        if (!window.ethereum) {
            console.log('Final check: Wallet still not detected');
            checkWalletStatus();
        }
    }, 5000);
    
    console.log('✅ Dashboard initialized!');
    
    // Initialize mobile menu
    initMobileMenu();
    
    // Initialize progressive features
    initProgressBar();
    
    // Avoid staggered first-load animations that can move the homepage
    // while Lighthouse and mobile users are reading the launch status.
    // Hover/focus transitions remain available through CSS.
});

// Set default values to avoid stuck "Loading..." states
function setDefaultValues() {
    const defaults = [
        { id: 'priceValue', value: 'N/A' },
        { id: 'priceChange', value: 'No canonical DEX market' },
        { id: 'marketCapValue', value: 'N/A' },
        { id: 'marketCapChange', value: 'No canonical DEX market' },
        { id: 'stakedValue', value: 'N/A' },
        { id: 'stakedChange', value: 'No active public staking' },
        { id: 'holdersValue', value: 'Snapshot tracked' },
        { id: 'holdersChange', value: 'Use verified migration ledger' }
    ];
    
    defaults.forEach(({ id, value }) => {
        const el = document.getElementById(id);
        if (el && (el.textContent === 'Loading...' || el.textContent === '--')) {
            el.textContent = value;
        }
    });
    
    console.log('✅ Default values set');
}

function handleEthereumInit() {
    console.log('Ethereum initialized event fired');
    checkWalletStatus();
}

function getInjectedProviders() {
    if (!window.ethereum) {
        return [];
    }

    return Array.isArray(window.ethereum.providers)
        ? window.ethereum.providers
        : [window.ethereum];
}

function resolveInjectedProvider(preferredWalletType = '') {
    const providers = getInjectedProviders();
    if (providers.length === 0) {
        injectedProvider = null;
        return null;
    }

    if (preferredWalletType === 'metamask') {
        injectedProvider = providers.find((candidate) => candidate?.isMetaMask && !candidate?.isBraveWallet)
            || providers.find((candidate) => candidate?.isMetaMask)
            || null;
        return injectedProvider;
    }

    if (preferredWalletType === 'coinbase') {
        injectedProvider = providers.find((candidate) => candidate?.isCoinbaseWallet) || null;
        return injectedProvider;
    }

    const exactMetaMask = providers.find((candidate) => candidate?.isMetaMask && !candidate?.isBraveWallet);
    const anyMetaMask = providers.find((candidate) => candidate?.isMetaMask);
    const coinbase = providers.find((candidate) => candidate?.isCoinbaseWallet);

    injectedProvider = exactMetaMask || anyMetaMask || coinbase || window.ethereum;
    return injectedProvider;
}

function getWalletName(targetProvider) {
    if (!targetProvider) {
        return '';
    }

    if (targetProvider.isCoinbaseWallet) {
        return 'Coinbase Wallet';
    }

    if (targetProvider.isMetaMask) {
        return 'MetaMask';
    }

    return 'Browser Wallet';
}

function ensureWalletChooser() {
    let modal = document.getElementById('walletChooserModal');
    if (modal) {
        return modal;
    }

    modal = document.createElement('div');
    modal.id = 'walletChooserModal';
    modal.className = 'modal';
    modal.style.display = 'none';
    modal.innerHTML = `
        <div class="modal-content" role="dialog" aria-modal="true" aria-labelledby="walletChooserTitle">
            <span class="close-modal" id="walletChooserClose" role="button" tabindex="0" aria-label="Close wallet chooser">&times;</span>
            <h2 id="walletChooserTitle">Choose Wallet</h2>
            <p class="text-gray paragraph-spacing">Select the wallet you want to connect on this device.</p>
            <div class="quick-actions" style="margin-top:1rem;">
                <button id="walletChooserMetaMask" class="quick-action-btn" type="button">
                    <i class="fas fa-wallet"></i> MetaMask
                </button>
                <button id="walletChooserCoinbase" class="quick-action-btn" type="button">
                    <i class="fas fa-wallet"></i> Coinbase Wallet
                </button>
                <button id="walletChooserBrowser" class="quick-action-btn" type="button">
                    <i class="fas fa-plug"></i> Browser Wallet
                </button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    const closeChooser = () => {
        modal.style.display = 'none';
        modal.classList.remove('show');
    };

    modal.querySelector('#walletChooserClose').addEventListener('click', closeChooser);
    modal.addEventListener('mousedown', (event) => {
        const content = modal.querySelector('.modal-content');
        if (content && !content.contains(event.target)) {
            closeChooser();
        }
    });

    modal.querySelector('#walletChooserMetaMask').addEventListener('click', async () => {
        closeChooser();
        await connectWallet({ walletType: 'metamask' });
    });

    modal.querySelector('#walletChooserCoinbase').addEventListener('click', async () => {
        closeChooser();
        await connectWallet({ walletType: 'coinbase' });
    });

    modal.querySelector('#walletChooserBrowser').addEventListener('click', async () => {
        closeChooser();
        await connectWallet();
    });

    return modal;
}

function openWalletChooser() {
    const providers = getInjectedProviders();

    if (providers.length <= 1) {
        return connectWallet();
    }

    const modal = ensureWalletChooser();
    const metaMaskBtn = modal.querySelector('#walletChooserMetaMask');
    const coinbaseBtn = modal.querySelector('#walletChooserCoinbase');
    const browserBtn = modal.querySelector('#walletChooserBrowser');

    metaMaskBtn.style.display = providers.some((candidate) => candidate?.isMetaMask) ? '' : 'none';
    coinbaseBtn.style.display = providers.some((candidate) => candidate?.isCoinbaseWallet) ? '' : 'none';
    browserBtn.style.display = '';

    modal.style.display = 'block';
    modal.classList.add('show');
}

async function detectWalletWithRetry() {
    const delays = [500, 1000, 2000, 3000, 4000];
    for (let i = 0; i < delays.length; i++) {
        await new Promise(resolve => setTimeout(resolve, delays[i]));
        console.log(`Detection attempt ${i + 1}/${delays.length}`);
        const detected = await checkWalletStatus();
        if (detected) {
            console.log('Wallet detected successfully!');
            try {
                const wallet = resolveInjectedProvider();
                const accounts = wallet ? await wallet.request({ method: 'eth_accounts' }) : [];
                if (accounts.length > 0) {
                    // Existing permission does not authorize a new connection prompt.
                    await checkWalletStatus();

                }
            } catch (error) {
                console.log('Could not check existing accounts:', error);
            }
            break;
        }
    }
}

async function checkWalletStatus() {
    const statusDiv = document.getElementById('walletStatus');
    if (!statusDiv) {
        console.warn('Wallet status element not found - page may not be fully loaded');
        return false;
    }
    console.log('Checking wallet status...');
    console.log('window.ethereum exists:', !!window.ethereum);
    console.log('window.ethereum.isMetaMask:', window.ethereum?.isMetaMask);
    console.log('window.ethereum.isCoinbaseWallet:', window.ethereum?.isCoinbaseWallet);
    console.log('window.ethereum providers:', window.ethereum?.providers);
    const wallet = resolveInjectedProvider();
    const walletName = getWalletName(wallet);
    
    if (wallet?.isCoinbaseWallet) {
        console.log('Found Coinbase Wallet in providers array');
    } else if (wallet?.isMetaMask) {
        console.log('Found MetaMask in providers array');
    }
    
    
    
    if (wallet) {
        statusDiv.innerHTML = `<i class="fas fa-check-circle" style="color: var(--success);"></i> ${walletName} Detected ✓<br><small style="color: #6b7280;">Ready to connect</small>`;
        statusDiv.style.background = 'linear-gradient(135deg, rgba(16, 185, 129, 0.1), rgba(5, 150, 105, 0.1))';
        statusDiv.style.border = '2px solid var(--success)';
        return true;
    } else if (window.ethereum) {
        statusDiv.innerHTML = '<i class="fas fa-exclamation-triangle" style="color: var(--warning);"></i> Other wallet detected<br><small style="color: #6b7280;">Coinbase Wallet or MetaMask not found</small>';
        statusDiv.style.background = 'linear-gradient(135deg, rgba(245, 158, 11, 0.1), rgba(217, 119, 6, 0.1))';
        statusDiv.style.border = '2px solid var(--warning)';
        return false;
    } else {
        statusDiv.innerHTML = '<i class="fas fa-times-circle" style="color: var(--danger);"></i> Wallet Not Detected<br><small style="color: #6b7280;">Install Coinbase Wallet or MetaMask & refresh page</small>';
        statusDiv.style.background = 'linear-gradient(135deg, rgba(239, 68, 68, 0.1), rgba(220, 38, 38, 0.1))';
        statusDiv.style.border = '2px solid var(--danger)';
        return false;
    }
}

async function recheckWallet() {
    const statusDiv = document.getElementById('walletStatus');
    if (!statusDiv) {
        console.warn('Wallet status element not found');
        return;
    }
    statusDiv.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Rechecking...';
    let detected = false;
    for (let i = 0; i < 3; i++) {
        await new Promise(resolve => setTimeout(resolve, 500));
        detected = await checkWalletStatus();
        if (detected) break;
    }
    if (detected) {
        alert('✅ Wallet detected!\n\nYou can now click the "Connect Wallet" button in the navbar to connect your wallet.');
    } else {
        const action = confirm(
            '❌ Wallet still not detected.\n\n' +
            'Troubleshooting steps:\n' +
            '1. Close and reopen your browser\n' +
            '2. Make sure your wallet extension is enabled\n' +
            '3. Click the wallet extension icon once\n' +
            '4. Refresh this page (F5 or Ctrl+R)\n\n' +
            'Press OK to see debug info, or Cancel to try installing Coinbase Wallet.'
        );
        if (action) {
            alert('Debug Info:\n\n' +
                'window.ethereum exists: ' + !!window.ethereum + '\n' +
                'window.ethereum.isCoinbaseWallet: ' + window.ethereum?.isCoinbaseWallet + '\n' +
                'window.ethereum.isMetaMask: ' + window.ethereum?.isMetaMask + '\n' +
                'Browser: ' + navigator.userAgent + '\n\n' +
                'Check browser console (F12) for more details.');
        } else {
            window.open('https://www.coinbase.com/wallet', '_blank');
        }
    }
}

// Staking function
/* eslint-disable-next-line no-unused-vars */
async function stakeTokens(poolId) {
    if (!account) {
        showAlert('Please connect your wallet first', 'error', 'stakingAlert');
        return;
    }

    const amountInput = document.getElementById(`stakeAmount${poolId}`);
    const amount = amountInput.value;

    if (!amount || amount <= 0) {
        showAlert('Please enter a valid amount to stake', 'error', 'stakingAlert');
        return;
    }

    const stakeBtn = document.getElementById(`stakeBtn${poolId}`);
    const originalText = stakeBtn.innerHTML;
    stakeBtn.disabled = true;
    stakeBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Processing...';

    try {
        showAlert('Approving tokens for staking...', 'info', 'stakingAlert');

        // Approve tokens
        const amountWei = ethers.utils.parseEther(amount);
        const approvalTx = await aethContract.approve(STAKING_ADDRESS, amountWei);
        await approvalTx.wait();

        showAlert('Staking tokens...', 'info', 'stakingAlert');

        // Stake tokens
        const stakeTx = await stakingContract.stake(poolId, amountWei);
        await stakeTx.wait();

        showToast('Success!', `${amount} AETH staked successfully!`, 'success');
        showAlert(`Successfully staked ${amount} AETH in pool ${poolId + 1}!`, 'success', 'stakingSuccess');
        amountInput.value = '';

        // Update stats
        await updateStats();
        await loadUserStakes();

    } catch (error) {
        console.error('Staking error:', error);
        showToast('Staking Failed', error.message || 'Failed to stake tokens', 'error');
        showAlert('Staking failed: ' + error.message, 'error', 'stakingAlert');
    } finally {
        stakeBtn.disabled = false;
        stakeBtn.innerHTML = originalText;
    }
}

// Show wallet feedback even when the generic shared UI module is unavailable.
function showToast(title, message, type = 'info') {
    const combined = [title, message].filter(Boolean).join(': ');
    if (typeof window.aetheronPlatform?.showToast === 'function') {
        window.aetheronPlatform.showToast(combined, type);
        return;
    }
    let notice = document.getElementById('aetheronWalletNotice');
    if (!notice) {
        notice = document.createElement('div');
        notice.id = 'aetheronWalletNotice';
        notice.setAttribute('role', 'status');
        notice.setAttribute('aria-live', 'polite');
        notice.className = 'toast toast-wallet';
        document.body.appendChild(notice);
    }
    notice.textContent = combined;
    notice.hidden = false;
    if (showToast.dismissTimer) clearTimeout(showToast.dismissTimer);
    showToast.dismissTimer = setTimeout(() => { notice.hidden = true; }, 5000);
}

function displayWalletConnected(address) {
    const btn = document.getElementById('connectBtn');
    if (btn) {
        btn.textContent = address.slice(0, 6) + '…' + address.slice(-4);
        btn.title = 'Wallet connected on Base Mainnet. Select to manage your connection.';
        btn.setAttribute('aria-label', 'Connected wallet ' + address.slice(0, 6) + '…' + address.slice(-4) + ' on Base Mainnet');
        btn.classList.add('connected');
    }
    const status = document.getElementById('walletConnectionStatus');
    if (status) {
        status.textContent = 'Connected to Base Mainnet: ' + address.slice(0, 6) + '…' + address.slice(-4);
        status.hidden = false;
    }
    const disconnectBtn = document.getElementById('disconnectWalletBtn');
    if (disconnectBtn) disconnectBtn.hidden = false;
    document.getElementById('walletConnected')?.classList.remove('hidden');
    document.getElementById('walletNotConnected')?.classList.add('hidden');
    const addressEl = document.getElementById('walletAddress');
    if (addressEl) addressEl.textContent = address.slice(0, 6) + '...' + address.slice(-4);
    document.getElementById('txNotConnected')?.classList.add('hidden');
    document.getElementById('txConnected')?.classList.remove('hidden');
}

function displayWalletDisconnected() {
    const btn = document.getElementById('connectBtn');
    if (btn) {
        btn.textContent = 'Connect Wallet';
        btn.title = 'Connect wallet on Base Mainnet';
        btn.setAttribute('aria-label', 'Connect Wallet');
        btn.classList.remove('connected');
    }
    const status = document.getElementById('walletConnectionStatus');
    if (status) {
        status.textContent = '';
        status.hidden = true;
    }
    const disconnectBtn = document.getElementById('disconnectWalletBtn');
    if (disconnectBtn) disconnectBtn.hidden = true;
    document.getElementById('walletConnected')?.classList.add('hidden');
    document.getElementById('walletNotConnected')?.classList.remove('hidden');
    document.getElementById('txConnected')?.classList.add('hidden');
    document.getElementById('txNotConnected')?.classList.remove('hidden');
}

// Helper function to show alerts
function showAlert(message, type, alertId) {
    const alertEl = document.getElementById(alertId);
    if (alertEl) {
        alertEl.textContent = message;
        alertEl.className = `alert alert-${type}`;
        alertEl.classList.remove('hidden');
        setTimeout(() => {
            alertEl.classList.add('hidden');
        }, 5000);
    }
}

// Update stats function
async function updateStats() {
    if (statsUpdateInFlight) {
        return;
    }
    statsUpdateInFlight = true;
    try {
        // Update price from DexScreener
        await updatePrice();

        // Update contract stats if connected
        if (aethContract && account) {
            await updateBalances();
        }

        // Update staking pool stats
        if (stakingContract) {
            await updateStakingStats();
        }

        console.log('Stats updated successfully');
    } catch (error) {
        console.error('Error updating stats:', error);
    } finally {
        statsUpdateInFlight = false;
    }
}

// Update price from DexScreener
async function updatePrice() {
    if (priceUpdateInFlight) {
        return;
    }
    priceUpdateInFlight = true;
    try {
    if (window.AETHERON_PRESALE_CONFIG?.liquidityAuthorized !== true) {
        const priceEl = document.getElementById('priceValue');
        const changeEl = document.getElementById('priceChange');
        const marketCapEl = document.getElementById('marketCapValue');
        if (priceEl) priceEl.textContent = 'N/A';
        if (changeEl) changeEl.textContent = 'No canonical DEX market';
        if (marketCapEl) marketCapEl.textContent = 'N/A';
        return;
    }
    try {
        console.log('📊 Fetching live price data...');
        const response = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${AETH_ADDRESS}`);
        
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        
        const data = await response.json();

        if (data.pairs && data.pairs.length > 0) {
            const pair = data.pairs[0];
            const price = parseFloat(pair.priceUsd) || 0;
            const priceChange = parseFloat(pair.priceChange?.h24 || 0);
            const volume24h = parseFloat(pair.volume?.h24 || 0);
            const liquidity = parseFloat(pair.liquidity?.usd || 0);
            const fdv = parseFloat(pair.fdv || 0);

            // Update price
            const priceEl = document.getElementById('priceValue');
            if (priceEl) {
                if (price > 0) {
                    priceEl.textContent = price >= 0.01 ? `$${price.toFixed(4)}` : `$${price.toFixed(8)}`;
                } else {
                    priceEl.textContent = 'N/A';
                }
            }
            
            // Update price change
            const changeEl = document.getElementById('priceChange');
            if (changeEl) {
                changeEl.textContent = `${priceChange >= 0 ? '+' : ''}${priceChange.toFixed(2)}% (24h)`;
                changeEl.className = `change ${priceChange >= 0 ? 'positive' : 'negative'}`;
            }

            // Update market cap (using FDV or calculating from price)
            const marketCapEl = document.getElementById('marketCapValue');
            if (marketCapEl) {
                let marketCap = fdv;
                if (!marketCap && price > 0 && aethContract) {
                    try {
                        const totalSupply = await aethContract.totalSupply();
                        const supply = parseFloat(ethers.utils.formatEther(totalSupply));
                        marketCap = price * supply;
                    } catch (e) {
                        marketCap = price * 1000000000; // Fallback: use 1B tokens
                    }
                }
                
                if (marketCap >= 1000000) {
                    marketCapEl.textContent = `$${(marketCap / 1000000).toFixed(2)}M`;
                } else if (marketCap >= 1000) {
                    marketCapEl.textContent = `$${(marketCap / 1000).toFixed(1)}K`;
                } else {
                    marketCapEl.textContent = `$${marketCap.toFixed(0)}`;
                }
            }
            
            // Update market cap change
            const marketCapChangeEl = document.getElementById('marketCapChange');
            if (marketCapChangeEl) {
                marketCapChangeEl.textContent = `${priceChange >= 0 ? '+' : ''}${priceChange.toFixed(2)}% (24h)`;
                marketCapChangeEl.className = `change ${priceChange >= 0 ? 'positive' : 'negative'}`;
            }

            // Update volume
            const volumeEl = document.getElementById('volumeValue');
            if (volumeEl) {
                if (volume24h >= 1000000) {
                    volumeEl.textContent = `$${(volume24h / 1000000).toFixed(2)}M`;
                } else if (volume24h >= 1000) {
                    volumeEl.textContent = `$${(volume24h / 1000).toFixed(1)}K`;
                } else {
                    volumeEl.textContent = `$${volume24h.toFixed(0)}`;
                }
            }
            
            // Update liquidity
            const liquidityEl = document.getElementById('liquidityValue');
            if (liquidityEl) {
                if (liquidity >= 1000000) {
                    liquidityEl.textContent = `$${(liquidity / 1000000).toFixed(2)}M`;
                } else if (liquidity >= 1000) {
                    liquidityEl.textContent = `$${(liquidity / 1000).toFixed(1)}K`;
                } else {
                    liquidityEl.textContent = `$${liquidity.toFixed(0)}`;
                }
            }
            
            console.log('✅ Live price updated:', price, '| Market Cap:', marketCap);
        } else {
            console.warn('⚠️  No price data available yet - showing defaults');
            // Show default values instead of "Loading..."
            const priceEl = document.getElementById('priceValue');
            if (priceEl && priceEl.textContent === 'Loading...') {
                priceEl.textContent = 'N/A';
            }
            const marketCapEl = document.getElementById('marketCapValue');
            if (marketCapEl && marketCapEl.textContent === 'Loading...') {
                marketCapEl.textContent = 'N/A';
            }
        }
    } catch (error) {
        console.error('❌ Error updating price:', error);
        // Show friendly error message
        const priceEl = document.getElementById('priceValue');
        if (priceEl && priceEl.textContent === 'Loading...') {
            priceEl.textContent = 'N/A';
        }
    }
    } finally {
        priceUpdateInFlight = false;
    }
}

// Update user balances
async function updateBalances() {
    try {
        if (!account || !aethContract) return;

        const aethBalance = await aethContract.balanceOf(account);
        const balance = parseFloat(ethers.utils.formatEther(aethBalance));

        const balanceEl = document.getElementById('userBalance');
        if (balanceEl) balanceEl.textContent = balance.toFixed(2) + ' AETH';

        // Calculate USD value (need current price)
        const priceResponse = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${AETH_ADDRESS}`);
        const priceData = await priceResponse.json();
        if (priceData.pairs && priceData.pairs.length > 0) {
            const price = parseFloat(priceData.pairs[0].priceUsd);
            const usdValue = balance * price;
            const usdEl = document.getElementById('userBalanceUSD');
            if (usdEl) usdEl.textContent = `$${usdValue.toFixed(2)} USD`;
        }
        
        console.log('✅ Balance updated:', balance, 'AETH');
    } catch (error) {
        console.error('❌ Error updating balances:', error);
    }
}

// Update staking pool statistics
async function updateStakingStats() {
    try {
        if (!stakingContract) {
            console.warn('⚠️  Staking contract not initialized - keeping defaults');
            return;
        }

        console.log('📊 Fetching live staking data...');
        
        // Add timeout to prevent hanging
        const timeout = new Promise((_, reject) => 
            setTimeout(() => reject(new Error('Timeout')), 10000)
        );
        
        // Race between the blockchain call and timeout
        const totalStakedPromise = stakingContract.totalStaked();
        const totalStaked = await Promise.race([totalStakedPromise, timeout]);
        
        const total = parseFloat(ethers.utils.formatEther(totalStaked));

        const stakedEl = document.getElementById('stakedValue');
        if (stakedEl) {
            if (total >= 1000000) {
                stakedEl.textContent = `${(total / 1000000).toFixed(2)}M AETH`;
            } else if (total >= 1000) {
                stakedEl.textContent = `${(total / 1000).toFixed(1)}K AETH`;
            } else if (total > 0) {
                stakedEl.textContent = `${total.toFixed(0)} AETH`;
            } else {
                stakedEl.textContent = '0 AETH';
            }
        }
        
        // Update change text
        const stakedChangeEl = document.getElementById('stakedChange');
        if (stakedChangeEl) {
            stakedChangeEl.textContent = '150M AETH Pool';
        }

        // Get token total supply for percentage calculation
        if (aethContract) {
            try {
                const totalSupplyPromise = aethContract.totalSupply();
                const totalSupply = await Promise.race([totalSupplyPromise, timeout]);
                const supply = parseFloat(ethers.utils.formatEther(totalSupply));
                const stakedPercentage = (total / supply) * 100;
                
                const stakedPctEl = document.getElementById('stakedPercentage');
                if (stakedPctEl) stakedPctEl.textContent = `${stakedPercentage.toFixed(1)}% of supply`;
            } catch (e) {
                console.warn('⚠️  Could not fetch total supply:', e.message);
            }
        }
        
        // Update holders count (estimate)
        const holdersEl = document.getElementById('holdersValue');
        if (holdersEl) {
            if (total > 0) {
                const estimatedHolders = Math.max(1, Math.floor(total / 10000));
                holdersEl.textContent = `${estimatedHolders}+`;
            } else {
                holdersEl.textContent = '1+';
            }
        }
        
        console.log('✅ Staking stats updated:', total, 'AETH staked');

    } catch (error) {
        if (error.message === 'Timeout') {
            console.warn('⚠️  Blockchain call timed out - keeping previous values');
        } else {
            console.error('❌ Error updating staking stats:', error.message);
        }
        // Keep the default values that were already set - don't revert to "Loading..."
    }
}

// Connect wallet function

// Track wallet account and network changes without requesting new permissions.
let observedWallet = null;
function bindWalletEvents(wallet) {
    if (!wallet?.on || observedWallet === wallet) return;
    observedWallet = wallet;
    wallet.on('accountsChanged', (accounts) => {
        if (!Array.isArray(accounts) || !accounts.length) {
            disconnectWallet();
            return;
        }
        // Never retain a signer or account from a different selected address.
        if (account && accounts[0].toLowerCase() !== account.toLowerCase()) {
            disconnectWallet();
            showToast('Account changed', 'Reconnect to use the selected account.', 'info');
        }
    });
    wallet.on('chainChanged', (chainId) => {
        if (String(chainId).toLowerCase() !== BASE_CHAIN_ID) {
            disconnectWallet();
            showToast('Unsupported network', 'Switch to Base Mainnet (8453) and reconnect.', 'info');
        } else if (account) {
            // Revalidate the selected account after network changes.
            disconnectWallet();
            showToast('Network changed', 'Reconnect to verify your wallet.', 'info');
        }
    });
}

async function connectWallet(options = {}) {
    const wallet = options?.provider || resolveInjectedProvider(options?.walletType || '');

    if (!wallet) {
        alert('No Ethereum wallet detected! Please:\n1. Install MetaMask or Coinbase Wallet\n2. Refresh this page\n3. Make sure you\'re using a compatible browser');
        window.open('https://metamask.io/download/', '_blank');
        return { connected: false, reason: 'wallet_unavailable' };
    }

    try {
        bindWalletEvents(wallet);
        provider = new ethers.providers.Web3Provider(wallet, 'any');
        await wallet.request({ method: 'eth_requestAccounts' });
        signer = provider.getSigner();
        const selectedAccount = await signer.getAddress();

        // Switch to Base network
        try {
            await wallet.request({
                method: 'wallet_switchEthereumChain',
                params: [{ chainId: BASE_CHAIN_ID }],
            });
        } catch (switchError) {
            // This error code indicates that the chain has not been added to MetaMask
            if (switchError.code === 4902) {
                try {
                    await wallet.request({
                        method: 'wallet_addEthereumChain',
                        params: [{
                            chainId: BASE_CHAIN_ID,
                            chainName: 'Base Mainnet',
                            nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 },
                            rpcUrls: BASE_RPC_URLS,
                            blockExplorerUrls: ['https://basescan.org/']
                        }],
                    });
                } catch (addError) {
                    console.error('Error adding Base network:', addError);
                }
            }
        }

        const confirmedChain = await wallet.request({ method: 'eth_chainId' });
        if (String(confirmedChain).toLowerCase() !== BASE_CHAIN_ID) {
            throw new Error('Unsupported network. Switch to Base Mainnet (8453) to continue.');
        }
        account = selectedAccount;
        aethContract = new ethers.Contract(AETH_ADDRESS, AETH_ABI, signer);
        stakingContract = new ethers.Contract(STAKING_ADDRESS, STAKING_ABI, signer);
        
        console.log('\u2705 Wallet connected! Address:', account);
        console.log('\ud83d\udd17 Contracts initialized with wallet signer');

        document.getElementById('connectBtn').textContent = 'Connected ✓';
        document.getElementById('connectBtn').classList.add('connected');
        document.getElementById('walletConnected').classList.remove('hidden');
        document.getElementById('walletNotConnected').classList.add('hidden');
        document.getElementById('walletAddress').textContent = account.slice(0, 6) + '...' + account.slice(-4);

        // Update transaction history UI
        document.getElementById('txNotConnected').classList.add('hidden');
        document.getElementById('txConnected').classList.remove('hidden');

        // Load user data
        showProgress();
        await updateStats();
        await loadUserStakes();
        await loadTransactionHistory();
        hideProgress();
        
        showToast('Connected!', `${getWalletName(wallet)} ${account.slice(0, 6)}...${account.slice(-4)} connected`, 'success');
        return { connected: true, account, chainId: BASE_CHAIN_ID };

    } catch (error) {
        console.error('Error connecting:', error);
        hideProgress();
        // Refuse stale connected state after cancellation, RPC errors or wrong chain.
        await disconnectWallet();
        if (error?.code === 4001) {
            showToast('Connection cancelled', 'No wallet permissions or transactions were granted.', 'info');
            return { connected: false, reason: 'rejected' };
        }
        showToast('Connection Failed', error.message || 'Failed to connect wallet', 'error');
        showAlert('Failed to connect: ' + error.message, 'error', 'stakingAlert');
        return { connected: false, reason: 'error' };
    }
}

// Disconnect wallet function
async function disconnectWallet() {
    account = null;
    signer = null;
    aethContract = null;
    stakingContract = null;
    
    document.getElementById('connectBtn').textContent = 'Connect Wallet';
    document.getElementById('connectBtn').classList.remove('connected');
    document.getElementById('walletConnected').classList.add('hidden');
    document.getElementById('walletNotConnected').classList.remove('hidden');
    document.getElementById('txConnected').classList.add('hidden');
    document.getElementById('txNotConnected').classList.remove('hidden');
    
    // Remove user stakes container if exists
    const stakesContainer = document.getElementById('userStakesContainer');
    if (stakesContainer) stakesContainer.remove();
    
    showToast('Disconnected', 'Wallet disconnected successfully', 'info');
    console.log('\ud83d\udd0c Wallet disconnected');
}

window.connectWallet = connectWallet;
window.openWalletChooser = openWalletChooser;
window.disconnectWallet = disconnectWallet;
window.recheckWallet = recheckWallet;

// Add token to wallet function
/* eslint-disable-next-line no-unused-vars */
async function addTokenToWallet() {
    if (!window.ethereum) {
        alert('No Ethereum wallet detected!');
        return;
    }

    try {
        await window.ethereum.request({
            method: 'wallet_watchAsset',
            params: {
                type: 'ERC20',
                options: {
                    address: AETH_ADDRESS,
                    symbol: 'AETH',
                    decimals: 18,
                    image: 'https://raw.githubusercontent.com/MastaTrill/Aetheron_platform/main/aetheron-logo.svg'
                },
            },
        });
        showAlert('AETH token added to wallet!', 'success', 'stakingSuccess');
    } catch (error) {
        console.error('Error adding token:', error);
        showAlert('Failed to add token: ' + error.message, 'error', 'stakingAlert');
    }
}

// Calculate rewards function
/* eslint-disable-next-line no-unused-vars */
async function calculateRewards() {
    if (!account) {
        showAlert('Please connect your wallet first', 'error', 'stakingAlert');
        return;
    }

    const stakeId = document.getElementById('stakeId').value;
    if (!stakeId) {
        showAlert('Please enter a stake ID', 'error', 'stakingAlert');
        return;
    }

    try {
        const reward = await stakingContract.calculateReward(account, stakeId);
        document.getElementById('calculatedReward').textContent = ethers.utils.formatEther(reward) + ' AETH';
        showAlert('Reward calculated successfully!', 'success', 'stakingSuccess');
    } catch (error) {
        console.error('Error calculating reward:', error);
        showAlert('Failed to calculate reward: ' + error.message, 'error', 'stakingAlert');
    }
}

// Refresh transactions function
/* eslint-disable-next-line no-unused-vars */
async function refreshTransactions() {
    await updateStats();
    showAlert('Transactions refreshed!', 'success', 'stakingSuccess');
}

// Owner functions (only work if connected wallet is owner)
/* eslint-disable-next-line no-unused-vars */
async function updateTaxes() {
    if (!account || account.toLowerCase() !== OWNER_ADDRESS) {
        showAlert('Only contract owner can update taxes', 'error', 'stakingAlert');
        return;
    }

    const buyTax = document.getElementById('buyTax').value;
    const sellTax = document.getElementById('sellTax').value;

    try {
        const tx = await aethContract.updateTaxes(buyTax, sellTax);
        await tx.wait();
        showAlert('Taxes updated successfully!', 'success', 'stakingSuccess');
    } catch (error) {
        console.error('Error updating taxes:', error);
        showAlert('Failed to update taxes: ' + error.message, 'error', 'stakingAlert');
    }
}

/* eslint-disable-next-line no-unused-vars */
async function pauseTrading() {
    if (!account || account.toLowerCase() !== OWNER_ADDRESS) {
        showAlert('Only contract owner can pause trading', 'error', 'stakingAlert');
        return;
    }

    try {
        const tx = await aethContract.pause();
        await tx.wait();
        showAlert('Trading paused successfully!', 'success', 'stakingSuccess');
    } catch (error) {
        console.error('Error pausing trading:', error);
        showAlert('Failed to pause trading: ' + error.message, 'error', 'stakingAlert');
    }
}

/* eslint-disable-next-line no-unused-vars */
async function unpauseTrading() {
    if (!account || account.toLowerCase() !== OWNER_ADDRESS) {
        showAlert('Only contract owner can unpause trading', 'error', 'stakingAlert');
        return;
    }

    try {
        const tx = await aethContract.unpause();
        await tx.wait();
        showAlert('Trading unpaused successfully!', 'success', 'stakingSuccess');
    } catch (error) {
        console.error('Error unpausing trading:', error);
        showAlert('Failed to unpause trading: ' + error.message, 'error', 'stakingAlert');
    }
}

/* eslint-disable-next-line no-unused-vars */
async function withdrawTreasury() {
    if (!account || account.toLowerCase() !== OWNER_ADDRESS) {
        showAlert('Only contract owner can withdraw treasury', 'error', 'stakingAlert');
        return;
    }

    try {
        const tx = await aethContract.withdrawTreasury();
        await tx.wait();
        showAlert('Treasury withdrawn successfully!', 'success', 'stakingSuccess');
    } catch (error) {
        console.error('Error withdrawing treasury:', error);
        showAlert('Failed to withdraw treasury: ' + error.message, 'error', 'stakingAlert');
    }
}

/* eslint-disable-next-line no-unused-vars */
async function emergencyWithdraw() {
    if (!account || account.toLowerCase() !== OWNER_ADDRESS) {
        showAlert('Only contract owner can perform emergency withdraw', 'error', 'stakingAlert');
        return;
    }

    try {
        const tx = await stakingContract.emergencyWithdraw();
        await tx.wait();
        showAlert('Emergency withdraw completed!', 'success', 'stakingSuccess');
    } catch (error) {
        console.error('Error emergency withdraw:', error);
        showAlert('Failed emergency withdraw: ' + error.message, 'error', 'stakingAlert');
    }
}

/* eslint-disable-next-line no-unused-vars */
async function rescueTokens() {
    if (!account || account.toLowerCase() !== OWNER_ADDRESS) {
        showAlert('Only contract owner can rescue tokens', 'error', 'stakingAlert');
        return;
    }

    const tokenAddress = document.getElementById('rescueToken').value;
    const amount = document.getElementById('rescueAmount').value;

    try {
        const tx = await aethContract.rescueTokens(tokenAddress, ethers.utils.parseEther(amount));
        await tx.wait();
        showAlert('Tokens rescued successfully!', 'success', 'stakingSuccess');
    } catch (error) {
        console.error('Error rescuing tokens:', error);
        showAlert('Failed to rescue tokens: ' + error.message, 'error', 'stakingAlert');
    }
}

// ============================================
// NEW FEATURES - February 2026
// ============================================

// Add AETH to MetaMask
async function addToMetaMask() {
    if (typeof window.ethereum === 'undefined') {
        alert('Please install MetaMask first!');
        return;
    }

    try {
        const wasAdded = await window.ethereum.request({
            method: 'wallet_watchAsset',
            params: {
                type: 'ERC20',
                options: {
                    address: AETH_ADDRESS,
                    symbol: 'AETH',
                    decimals: 18,
                    image: 'https://raw.githubusercontent.com/MastaTrill/Aetheron_platform/main/assets/logo.png'
                }
            }
        });

        if (wasAdded) {
            showAlert('AETH added to MetaMask!', 'success');
        }
    } catch (error) {
        console.error('Error adding to MetaMask:', error);
        showAlert('Failed to add token to MetaMask', 'error');
    }
}

// Copy contract address
function copyContractAddress() {
    const contractAddress = AETH_ADDRESS;
    navigator.clipboard.writeText(contractAddress).then(() => {
        const btn = document.getElementById('copyBtnText');
        const copyBtn = document.getElementById('copyContractBtn');
        
        btn.textContent = 'Copied! ✓';
        copyBtn.classList.add('copied');

        setTimeout(() => {
            btn.textContent = '0xAb5a...71e';
            copyBtn.classList.remove('copied');
        }, 2000);
    }).catch(err => {
        console.error('Failed to copy:', err);
        alert('Failed to copy address');
    });
}

// Holder counts must come from a verified indexer or migration snapshot, never a DEX-volume estimate.
async function updateHolderCount() {
    if (holderCountUpdateInFlight) {
        return;
    }
    holderCountUpdateInFlight = true;
    try {
        const holdersCountEl = document.getElementById('liveHoldersCount');
        if (!holdersCountEl) return;
        holdersCountEl.textContent = 'Verified snapshot';
    } finally {
        holderCountUpdateInFlight = false;
    }
}

// Toggle FAQ accordion
/* eslint-disable-next-line no-unused-vars */
function toggleFAQ(index) {
    const answer = document.getElementById(`faq-answer-${index}`);
    const toggle = document.getElementById(`faq-toggle-${index}`);
    
    answer.classList.toggle('active');
    toggle.classList.toggle('active');
}

// Enhanced price update with change indicator
let _lastPrice = null;

async function updatePriceWithChange() {
    if (priceWithChangeUpdateInFlight) {
        return;
    }
    priceWithChangeUpdateInFlight = true;
    try {
        const priceValueEl = document.getElementById('priceValue');
        const arrow = document.getElementById('priceArrow');
        const changePercent = document.getElementById('priceChangePercent');
        const changeDiv = document.getElementById('priceChange');

        if (!priceValueEl || !arrow || !changePercent || !changeDiv) {
            return;
        }
        if (window.AETHERON_PRESALE_CONFIG?.liquidityAuthorized !== true) {
            priceValueEl.textContent = 'N/A';
            changeDiv.className = 'change';
            changePercent.textContent = 'No canonical DEX market';
            return;
        }

        try {
            const response = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${AETH_ADDRESS}`);
            const data = await response.json();
            
            if (data.pairs && data.pairs.length > 0) {
                const pair = data.pairs[0];
                const currentPrice = parseFloat(pair.priceUsd);
                const priceChange = parseFloat(pair.priceChange?.h24 || 0);
                
                // Update price value
                priceValueEl.textContent = `$${currentPrice.toFixed(8)}`;
                
                if (priceChange >= 0) {
                    arrow.className = 'fas fa-arrow-up';
                    changeDiv.className = 'change positive';
                    changePercent.textContent = `+${priceChange.toFixed(2)}%`;
                } else {
                    arrow.className = 'fas fa-arrow-down';
                    changeDiv.className = 'change negative';
                    changePercent.textContent = `${priceChange.toFixed(2)}%`;
                }
                
                _lastPrice = currentPrice;
            } else {
                priceValueEl.textContent = 'N/A';
                changeDiv.className = 'change positive';
                changePercent.textContent = 'No canonical DEX market';
            }
        } catch (error) {
            console.log('Could not update price with change:', error);
            priceValueEl.textContent = 'N/A';
            changeDiv.className = 'change positive';
            changePercent.textContent = 'No canonical DEX market';
        }
    } finally {
        priceWithChangeUpdateInFlight = false;
    }
}

// QR Code Modal Functions
function showQRCode() {
    const modal = document.getElementById('qrModal');
    const qrcodeContainer = document.getElementById('qrcode');
    
    // Clear previous QR code
    qrcodeContainer.innerHTML = '';
    
    // Generate new QR code
    new QRCode(qrcodeContainer, {
        text: AETH_ADDRESS,
        width: 256,
        height: 256,
        colorDark: "#000000",
        colorLight: "#ffffff",
        correctLevel: QRCode.CorrectLevel.H
    });
    
    modal.style.display = 'block';
    
    // Track event
    if (typeof gtag !== 'undefined') {
        gtag('event', 'show_qr_code', {
            'event_category': 'engagement',
            'event_label': 'contract_qr'
        });
    }
}

function closeQRModal() {
    document.getElementById('qrModal').style.display = 'none';
}

// Share Modal Functions
function showShareModal() {
    document.getElementById('shareModal').style.display = 'block';
    
    // Track event
    if (typeof gtag !== 'undefined') {
        gtag('event', 'show_share_modal', {
            'event_category': 'engagement',
            'event_label': 'share_button'
        });
    }
}

function closeShareModal() {
    document.getElementById('shareModal').style.display = 'none';
}

/* eslint-disable-next-line no-unused-vars */
function shareTwitter() {
    const text = encodeURIComponent('🚀 Join Aetheron (AETH) - Revolutionary DeFi platform with verified Base launch status and deployment details! 💎\n\n🎯 Features:\n✅ Gamified Leaderboards\n✅ Referral Rewards (5%)\n✅ Transparent Roadmap\n\n#Aetheron #DeFi #Crypto');
    const url = encodeURIComponent('https://aetrs.com/');
    window.open(`https://twitter.com/intent/tweet?text=${text}&url=${url}`, '_blank');
    trackShare('twitter');
}

/* eslint-disable-next-line no-unused-vars */
function shareFacebook() {
    const url = encodeURIComponent('https://aetrs.com/');
    window.open(`https://www.facebook.com/sharer/sharer.php?u=${url}`, '_blank');
    trackShare('facebook');
}

/* eslint-disable-next-line no-unused-vars */
function shareTelegram() {
    const text = encodeURIComponent('🚀 Join Aetheron (AETH) - Revolutionary DeFi platform with verified Base launch status and deployment details!');
    const url = encodeURIComponent('https://aetrs.com/');
    window.open(`https://t.me/share/url?url=${url}&text=${text}`, '_blank');
    trackShare('telegram');
}

/* eslint-disable-next-line no-unused-vars */
function shareLinkedIn() {
    const url = encodeURIComponent('https://aetrs.com/');
    window.open(`https://www.linkedin.com/sharing/share-offsite/?url=${url}`, '_blank');
    trackShare('linkedin');
}

/* eslint-disable-next-line no-unused-vars */
function copyShareLink() {
    const url = 'https://aetrs.com/';
    navigator.clipboard.writeText(url).then(() => {
        const btn = event.target.closest('.share-btn');
        const originalText = btn.innerHTML;
        btn.innerHTML = '<i class="fas fa-check"></i> Copied!';
        btn.style.background = 'var(--success)';
        
        setTimeout(() => {
            btn.innerHTML = originalText;
            btn.style.background = 'linear-gradient(135deg, var(--primary), var(--secondary))';
        }, 2000);
        
        trackShare('copy_link');
    }).catch(err => {
        console.error('Failed to copy:', err);
        alert('Failed to copy link');
    });
}

function trackShare(platform) {
    if (typeof gtag !== 'undefined') {
        gtag('event', 'share', {
            'event_category': 'social',
            'event_label': platform,
            'value': 1
        });
    }
}

// Close modals when clicking outside
window.onclick = function(event) {
    const qrModal = document.getElementById('qrModal');
    const shareModal = document.getElementById('shareModal');
    
    if (event.target === qrModal) {
        closeQRModal();
    }
    if (event.target === shareModal) {
        closeShareModal();
    }
}

// Theme Toggle Functionality
function initTheme() {
    const savedTheme = localStorage.getItem('theme') || 'dark';
    document.documentElement.setAttribute('data-theme', savedTheme);
    updateThemeIcon(savedTheme);
}

function toggleTheme() {
    const currentTheme = document.documentElement.getAttribute('data-theme') || 'dark';
    const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
    
    document.documentElement.setAttribute('data-theme', newTheme);
    localStorage.setItem('theme', newTheme);
    updateThemeIcon(newTheme);
    
    // Track event
    if (typeof gtag !== 'undefined') {
        gtag('event', 'theme_toggle', {
            'event_category': 'ui',
            'event_label': newTheme,
            'value': 1
        });
    }
}

function updateThemeIcon(theme) {
    const icon = document.getElementById('themeIcon');
    if (icon) {
        icon.className = theme === 'dark' ? 'fas fa-sun' : 'fas fa-moon';
    }
}

// Initialize theme on load
initTheme();

// Newsletter Signup Handler
async function handleNewsletterSignup(event) {
    event.preventDefault();
    
    const emailInput = document.getElementById('emailInput');
    const messageDiv = document.getElementById('newsletterMessage');
    const email = emailInput.value.trim();
    
    if (!email) return;
    
    // Validate email
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
        messageDiv.textContent = '❌ Please enter a valid email address';
        messageDiv.className = 'newsletter-message error';
        return;
    }
    
    // Store in localStorage (in production, send to backend)
    const preferences = {
        email,
        governance: document.querySelector('.notification-options input:nth-child(1)').checked,
        features: document.querySelector('.notification-options input:nth-child(2)').checked,
        priceAlerts: document.querySelector('.notification-options input:nth-child(3)').checked,
        digest: document.querySelector('.notification-options input:nth-child(4)').checked,
        timestamp: new Date().toISOString()
    };
    
    localStorage.setItem('emailNotificationPrefs', JSON.stringify(preferences));
    
    // Request push notification permission
    if ('Notification' in window && 'serviceWorker' in navigator) {
        try {
            const permission = await Notification.requestPermission();
            if (permission === 'granted') {
                // Subscribe to push notifications
                const registration = await navigator.serviceWorker.ready;
                try {
                    const vapidPublicKey = 'BLeZ8vK3fP2xN9wQ6rT4mY1uI8oV5bC7xD9eA2fG4hJ6kL8mO0pQ2rS4tU6vW8xY0zA3bC5dE7fG9hI1jK3lM5nO7p';
                    const subscription = await registration.pushManager.subscribe({
                        userVisibleOnly: true,
                        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey)
                    });
                    console.log('Push subscription:', subscription);
                } catch (err) {
                    console.log('Push subscription failed:', err);
                }
            }
        } catch (err) {
            console.log('Notification permission error:', err);
        }
    }
    
    messageDiv.textContent = '✅ Successfully subscribed! You\'ll receive notifications for selected topics.';
    messageDiv.className = 'newsletter-message success';
    emailInput.value = '';
    
    // Track event
    if (typeof gtag !== 'undefined') {
        gtag('event', 'newsletter_signup', {
            'event_category': 'engagement',
            'event_label': email,
            'value': 1
        });
    }
    
    // Show test notification
    setTimeout(() => {
        if (Notification.permission === 'granted') {
            new Notification('Welcome to Aetheron! 🚀', {
                body: 'You\'ll now receive updates about governance votes and platform features.',
                icon: './apple-touch-icon.png',
                badge: './favicon.ico'
            });
        }
    }, 1000);
}

// Helper function for push notifications
function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
        outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
}

// Initialize new features on page load
if (typeof window !== 'undefined') {
    window.addEventListener('load', () => {
        // Hook up MetaMask button
        const addToMetaMaskBtn = document.getElementById('addToMetaMaskBtn');
        if (addToMetaMaskBtn) {
            addToMetaMaskBtn.addEventListener('click', addToMetaMask);
        }

        // Hook up copy button
        const copyBtn = document.getElementById('copyContractBtn');
        if (copyBtn) {
            copyBtn.addEventListener('click', copyContractAddress);
        }

        // Start holder count updates
        if (!homepageLivePollingStarted) {
            homepageLivePollingStarted = true;
            updateHolderCount();
            setInterval(() => {
                if (isHomepageDocumentHidden()) {
                    return;
                }
                void updateHolderCount();
            }, 60000); // Update every minute

            // Enhanced price updates
            updatePriceWithChange();
            setInterval(() => {
                if (isHomepageDocumentHidden()) {
                    return;
                }
                void updatePriceWithChange();
            }, 30000); // Update every 30 seconds
        }
        
        // Hook up QR code and share buttons
        const qrBtn = document.getElementById('qrCodeBtn');
        if (qrBtn) {
            qrBtn.addEventListener('click', showQRCode);
        }
        
       const shareBtn = document.getElementById('shareBtn');
        if (shareBtn) {
            shareBtn.addEventListener('click', showShareModal);
        }
        
        // Hook up theme toggle
        const themeToggle = document.getElementById('themeToggle');
        if (themeToggle) {
            themeToggle.addEventListener('click', toggleTheme);
        }
        
        // Hook up newsletter form
        const newsletterForm = document.getElementById('newsletterForm');
        if (newsletterForm) {
            newsletterForm.addEventListener('submit', handleNewsletterSignup);
        }
    });
}

// ============================================================================
// WebSocket Real-Time Updates
// ============================================================================

function initializeWebSocket() {
    console.log('Real-time updates running in polling mode');
    _reconnectAttempts = 0;
    initializePriceStream();
}

function initializePriceStream() {
    if (homepagePriceStreamStarted) {
        return;
    }
    homepagePriceStreamStarted = true;
    // DexScreener doesn't provide WebSocket, so we'll use more frequent polling for price
    const priceUpdateInterval = setInterval(async () => {
        if (isHomepageDocumentHidden()) {
            return;
        }
        await updatePriceWithChange();
    }, 10000); // Update price every 10 seconds for near real-time experience
    
    console.log('📊 Real-time price updates initialized (10s interval)');
    
    // Clean up on page unload
    window.addEventListener('beforeunload', () => {
        clearInterval(priceUpdateInterval);
        if (priceWebSocket) {
            priceWebSocket.close();
        }
    });
}

// ============================================================================
// Service Worker Registration (Progressive Web App)
// ============================================================================

// ============================================================================
// Mobile Menu
// ============================================================================

function initMobileMenu() {
    const hamburger = document.getElementById('hamburger');
    const navLinks = document.getElementById('navLinks');
    const overlay = document.getElementById('mobileMenuOverlay');
    
    if (!hamburger || !navLinks || !overlay) return;
    
    function toggleMenu() {
        const isActive = hamburger.classList.toggle('active');
        navLinks.classList.toggle('active');
        overlay.classList.toggle('active');
        hamburger.setAttribute('aria-expanded', isActive);
        document.body.style.overflow = isActive ? 'hidden' : '';
    }
    
    function closeMenu() {
        hamburger.classList.remove('active');
        navLinks.classList.remove('active');
        overlay.classList.remove('active');
        hamburger.setAttribute('aria-expanded', 'false');
        document.body.style.overflow = '';
    }
    
    hamburger.addEventListener('click', toggleMenu);
    overlay.addEventListener('click', closeMenu);
    
    // Close menu when clicking nav links
    navLinks.querySelectorAll('.nav-link').forEach(link => {
        link.addEventListener('click', closeMenu);
    });
}

// ============================================================================
// Progress Bar
// ============================================================================

function initProgressBar() {
    const progressBar = document.getElementById('progressBar');
    if (!progressBar) return;
    
    // Show progress on page navigation
    document.querySelectorAll('a').forEach(link => {
        link.addEventListener('click', (_e) => {
            const targetUrl = new URL(link.href, window.location.href);
            if ((targetUrl.protocol === 'https:' || targetUrl.protocol === 'http:') && !link.target) {
                progressBar.classList.add('active');
            }
        });
    });
}

function showProgress() {
    const progressBar = document.getElementById('progressBar');
    if (progressBar) progressBar.classList.add('active');
}

function hideProgress() {
    const progressBar = document.getElementById('progressBar');
    if (progressBar) {
        setTimeout(() => progressBar.classList.remove('active'), 300);
    }
}

// ============================================================================
// User Stakes Dashboard
// ============================================================================

async function loadUserStakes() {
    if (!account || !stakingContract) {
        console.log('No account connected for stakes');
        return;
    }
    
    try {
        showProgress();
        
        const stakesCount = await stakingContract.getUserStakesCount(account);
        const stakes = [];
        
        for (let i = 0; i < stakesCount; i++) {
            try {
                const stake = await stakingContract.getUserStake(account, i);
                stakes.push({
                    id: i,
                    amount: ethers.utils.formatEther(stake.amount),
                    poolId: stake.poolId.toNumber(),
                    startTime: new Date(stake.startTime.toNumber() * 1000),
                    unlockTime: new Date(stake.unlockTime.toNumber() * 1000),
                    pendingReward: ethers.utils.formatEther(stake.pendingReward)
                });
            } catch (error) {
                console.warn(`Failed to load stake ${i}:`, error);
            }
        }
        
        displayUserStakes(stakes);
        hideProgress();
        
        if (stakes.length > 0) {
            showToast('Stakes Loaded', `Found ${stakes.length} active stake(s)`, 'success');
        }
        
    } catch (error) {
        console.error('Error loading user stakes:', error);
        hideProgress();
        showToast('Error', 'Failed to load your stakes', 'error');
    }
}

function displayUserStakes(stakes) {
    // Find or create stakes container
    let container = document.getElementById('userStakesContainer');
    if (!container) {
        const walletCard = document.querySelector('.card.mb-2');
        if (walletCard) {
            container = document.createElement('div');
            container.id = 'userStakesContainer';
            container.className = 'card mb-2';
            container.innerHTML = `
                <div class="card-header">
                    <h2 class="card-title">Your Active Stakes</h2>
                    <button class="btn btn-outline btn-sm" onclick="loadUserStakes()">
                        <i class="fas fa-sync-alt"></i> Refresh
                    </button>
                </div>
                <div class="user-stakes" id="userStakesList"></div>
            `;
            walletCard.parentNode.insertBefore(container, walletCard.nextSibling);
        }
    }
    
    const list = document.getElementById('userStakesList');
    if (!list) return;
    
    if (stakes.length === 0) {
        list.innerHTML = `
            <div class="wallet-section">
                <i class="fas fa-inbox empty-icon"></i>
                <p class="text-gray">No active stakes shown. Public staking is not currently launched.</p>
            </div>
        `;
        return;
    }
    
    const poolNames = ['30 Days', '90 Days', '180 Days'];
    
    list.innerHTML = stakes.map(stake => {
        const isUnlocked = new Date() >= stake.unlockTime;
        const status = isUnlocked ? 'completed' : 'active';
        const statusText = isUnlocked ? 'Unlocked' : 'Locked';
        
        return `
            <div class="stake-item slide-up">
                <div class="stake-header">
                    <div>
                        <div class="fw-600">${poolNames[stake.poolId] || 'Unknown Pool'}</div>
                        <div class="text-sm text-gray">Stake #${stake.id}</div>
                    </div>
                    <span class="stake-badge ${status}">${statusText}</span>
                </div>
                <div class="stake-details">
                    <div class="stake-detail-item">
                        <span class="stake-detail-label">Staked Amount</span>
                        <span class="stake-detail-value">${parseFloat(stake.amount).toFixed(2)} AETH</span>
                    </div>
                    <div class="stake-detail-item">
                        <span class="stake-detail-label">Pending Rewards</span>
                        <span class="stake-detail-value">${parseFloat(stake.pendingReward).toFixed(4)} AETH</span>
                    </div>
                    <div class="stake-detail-item">
                        <span class="stake-detail-label">Started</span>
                        <span class="stake-detail-value">${stake.startTime.toLocaleDateString()}</span>
                    </div>
                    <div class="stake-detail-item">
                        <span class="stake-detail-label">Unlock Date</span>
                        <span class="stake-detail-value">${stake.unlockTime.toLocaleDateString()}</span>
                    </div>
                </div>
                <div class="stake-actions">
                    ${parseFloat(stake.pendingReward) > 0 ? `
                        <button class="btn btn-success btn-sm" onclick="claimStakeRewards(${stake.id})" ${!isUnlocked ? 'disabled' : ''}>
                            <i class="fas fa-coins"></i> Claim Rewards
                        </button>
                    ` : ''}
                    ${isUnlocked ? `
                        <button class="btn btn-primary btn-sm" onclick="unstakeTokens(${stake.id})">
                            <i class="fas fa-unlock"></i> Unstake
                        </button>
                    ` : `
                        <button class="btn btn-warning btn-sm" onclick="emergencyUnstake(${stake.id})">
                            <i class="fas fa-exclamation-triangle"></i> Emergency Withdraw
                        </button>
                    `}
                </div>
            </div>
        `;
    }).join('');
}

// Claim rewards from specific stake
/* eslint-disable-next-line no-unused-vars */
async function claimStakeRewards(stakeId) {
    if (!stakingContract || !account) {
        showToast('Error', 'Please connect your wallet first', 'error');
        return;
    }
    
    try {
        showProgress();
        showToast('Processing', 'Claiming rewards...', 'info');
        
        const tx = await stakingContract.claimRewards(stakeId);
        showToast('Transaction Sent', 'Waiting for confirmation...', 'warning');
        
        await tx.wait();
        
        hideProgress();
        showToast('Success!', 'Rewards claimed successfully!', 'success');
        
        // Refresh stakes display
        await loadUserStakes();
        await updateBalances();
        
    } catch (error) {
        console.error('Error claiming rewards:', error);
        hideProgress();
        showToast('Error', error.message || 'Failed to claim rewards', 'error');
    }
}

// Unstake tokens
async function unstakeTokens(stakeId) {
    if (!stakingContract || !account) {
        showToast('Error', 'Please connect your wallet first', 'error');
        return;
    }
    
    try {
        showProgress();
        showToast('Processing', 'Unstaking tokens...', 'info');
        
        const tx = await stakingContract.unstake(stakeId);
        showToast('Transaction Sent', 'Waiting for confirmation...', 'warning');
        
        await tx.wait();
        
        hideProgress();
        showToast('Success!', 'Tokens unstaked successfully!', 'success');
        
        // Refresh displays
        await loadUserStakes();
        await updateBalances();
        
    } catch (error) {
        console.error('Error unstaking:', error);
        hideProgress();
        showToast('Error', error.message || 'Failed to unstake', 'error');
    }
}

// Emergency unstake (forfeit rewards)
/* eslint-disable-next-line no-unused-vars */
async function emergencyUnstake(stakeId) {
    const confirmed = confirm('Emergency withdraw will forfeit all rewards. Continue?');
    if (!confirmed) return;
    
    // Same as unstake but with warning
    await unstakeTokens(stakeId);
}

// ============================================================================
// Enhanced Transaction History
// ============================================================================

async function loadTransactionHistory() {
    if (!account) return;
    
    try {
        showProgress();
        
        // Check cache first
        const cacheKey = `tx_history_${account}`;
        const cached = cache.get(cacheKey);
        if (cached) {
            displayTransactions(cached);
            hideProgress();
            return;
        }
        
        // Fetch from blockchain
        const provider = readOnlyProvider || new ethers.providers.JsonRpcProvider(BASE_RPC_URLS[0]);
        const contract = new ethers.Contract(AETH_ADDRESS, AETH_ABI, provider);
        
        // Get Transfer events
        const filterFrom = contract.filters.Transfer(account, null);
        const filterTo = contract.filters.Transfer(null, account);
        
        const currentBlock = await provider.getBlockNumber();
        const fromBlock = Math.max(0, currentBlock - 10000); // Last ~10k blocks
        
        const [sentEvents, receivedEvents] = await Promise.all([
            contract.queryFilter(filterFrom, fromBlock),
            contract.queryFilter(filterTo, fromBlock)
        ]);
        
        const allEvents = [...sentEvents, ...receivedEvents]
            .sort((a, b) => b.blockNumber - a.blockNumber)
            .slice(0, 20); // Latest 20 transactions
        
        const transactions = await Promise.all(allEvents.map(async event => {
            const block = await provider.getBlock(event.blockNumber);
            return {
                hash: event.transactionHash,
                from: event.args.from,
                to: event.args.to,
                value: ethers.utils.formatEther(event.args.value),
                timestamp: new Date(block.timestamp * 1000),
                type: event.args.from.toLowerCase() === account.toLowerCase() ? 'send' : 'receive'
            };
        }));
        
        // Cache for 2 minutes
        cache.set(cacheKey, transactions, 120000);
        
        displayTransactions(transactions);
        hideProgress();
        
    } catch (error) {
        console.error('Error loading transaction history:', error);
        hideProgress();
        showToast('Error', 'Failed to load transaction history', 'error');
    }
}

function displayTransactions(transactions) {
    const list = document.getElementById('txList');
    if (!list) return;
    
    if (!transactions || transactions.length === 0) {
        document.getElementById('txEmpty').classList.remove('hidden');
        list.classList.add('hidden');
        return;
    }
    
    document.getElementById('txEmpty').classList.add('hidden');
    list.classList.remove('hidden');
    
    list.innerHTML = transactions.map(tx => `
        <div class="tx-item">
            <div>
                <span class="tx-type ${tx.type}">${tx.type === 'send' ? 'Sent' : 'Received'}</span>
                <div class="text-sm text-gray mt-05">${tx.timestamp.toLocaleString()}</div>
            </div>
            <div style="text-align: right;">
                <div class="fw-600">${parseFloat(tx.value).toFixed(4)} AETH</div>
                <a href="https://basescan.org/tx/${tx.hash}" target="_blank" rel="noopener" class="text-sm" style="color: var(--primary);">
                    View <i class="fas fa-external-link-alt"></i>
                </a>
            </div>
        </div>
    `).join('');
}
