/**
 * Omo Metrics Dashboard - Frontend Application
 */

// API Configuration
const API_BASE = '/api';

// State
let state = {
  vaults: [],
  metrics: [],
  userActivity: [],
  period: '7d',
  charts: {}
};

// Chart.js defaults for dark mode
Chart.defaults.color = '#8b949e';
Chart.defaults.borderColor = '#30363d';

// Initialize dashboard
document.addEventListener('DOMContentLoaded', () => {
  initEventListeners();
  loadDashboardData();
});

// Event Listeners
function initEventListeners() {
  // Refresh button
  document.getElementById('refreshBtn').addEventListener('click', () => {
    loadDashboardData();
  });

  // Period buttons
  document.querySelectorAll('.btn-period').forEach(btn => {
    btn.addEventListener('click', (e) => {
      document.querySelectorAll('.btn-period').forEach(b => b.classList.remove('active'));
      e.target.classList.add('active');
      state.period = e.target.dataset.period;
      loadDashboardData();
    });
  });
}

// Load all dashboard data
async function loadDashboardData() {
  try {
    showLoading(true);
    
    // Fetch data in parallel
    const [vaults, metrics, activity] = await Promise.all([
      fetchData('/vaults'),
      fetchData(`/metrics?period=${state.period}`),
      fetchData(`/activity?period=${state.period}`)
    ]);

    state.vaults = vaults || getMockVaults();
    state.metrics = metrics || getMockMetrics();
    state.userActivity = activity || getMockActivity();

    // Update UI
    updateSummaryCards();
    updateVaultList();
    updateWhaleList();
    renderCharts();
    updateLastUpdated();
    
  } catch (error) {
    console.error('Failed to load dashboard data:', error);
    // Use mock data on error
    state.vaults = getMockVaults();
    state.metrics = getMockMetrics();
    state.userActivity = getMockActivity();
    updateSummaryCards();
    updateVaultList();
    updateWhaleList();
    renderCharts();
    updateLastUpdated();
  } finally {
    showLoading(false);
  }
}

// Fetch data from API
async function fetchData(endpoint) {
  try {
    const response = await fetch(`${API_BASE}${endpoint}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } catch (error) {
    console.warn(`API fetch failed for ${endpoint}, using mock data`);
    return null;
  }
}

// Update Summary Cards
function updateSummaryCards() {
  const totalTvl = state.metrics.reduce((sum, m) => sum + (m.tvl || 0), 0);
  const avgApy = state.metrics.length > 0
    ? state.metrics.reduce((sum, m) => sum + (m.apy || 0), 0) / state.metrics.length
    : 0;
  const latestActivity = state.userActivity[state.userActivity.length - 1] || {};
  
  document.getElementById('totalTvl').textContent = formatCurrency(totalTvl);
  document.getElementById('vaultCount').textContent = state.vaults.length;
  document.getElementById('dauCount').textContent = formatNumber(latestActivity.daily_active_users || 0);
  document.getElementById('avgApy').textContent = `${avgApy.toFixed(2)}%`;

  // Calculate changes (mock for demo)
  const tvlChange = ((Math.random() - 0.3) * 10).toFixed(2);
  const dauChange = ((Math.random() - 0.4) * 15).toFixed(1);
  
  const tvlChangeEl = document.getElementById('tvlChange');
  tvlChangeEl.textContent = `${tvlChange > 0 ? '+' : ''}${tvlChange}% (24h)`;
  tvlChangeEl.className = `card-change ${tvlChange >= 0 ? 'positive' : 'negative'}`;

  const dauChangeEl = document.getElementById('dauChange');
  dauChangeEl.textContent = `${dauChange > 0 ? '+' : ''}${dauChange}% (24h)`;
  dauChangeEl.className = `card-change ${dauChange >= 0 ? 'positive' : 'negative'}`;
}

// Update Vault List
function updateVaultList() {
  const container = document.getElementById('vaultList');
  
  if (state.vaults.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">📭</div>
        <p>No vaults found</p>
      </div>
    `;
    return;
  }

  // Join vault data with latest metrics
  const vaultData = state.vaults.map(vault => {
    const metric = state.metrics.find(m => m.vault_id === vault.id) || {};
    return { ...vault, ...metric };
  });

  // Sort by TVL descending
  vaultData.sort((a, b) => (b.tvl || 0) - (a.tvl || 0));

  container.innerHTML = vaultData.map(vault => `
    <div class="vault-item">
      <div class="vault-info">
        <span class="vault-name">${escapeHtml(vault.name)}</span>
        <span class="vault-chain">${escapeHtml(vault.chain)}</span>
      </div>
      <div class="vault-stats">
        <div class="vault-tvl">${formatCurrency(vault.tvl || 0)}</div>
        <div class="vault-apy">${(vault.apy || 0).toFixed(2)}% APY</div>
      </div>
    </div>
  `).join('');
}

// Update Whale List
function updateWhaleList() {
  const container = document.getElementById('whaleList');
  const latestActivity = state.userActivity[state.userActivity.length - 1] || {};
  const whales = latestActivity.whale_movements || getMockWhales();

  if (whales.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">🐋</div>
        <p>No whale activity</p>
      </div>
    `;
    return;
  }

  container.innerHTML = whales.slice(0, 5).map(whale => `
    <div class="whale-item ${whale.action}">
      <div>
        <div class="whale-address">${truncateAddress(whale.address)}</div>
        <div style="font-size: 0.75rem; color: var(--text-muted);">
          ${whale.action === 'deposit' ? '➕' : '➖'} ${whale.action}
        </div>
      </div>
      <div class="whale-amount ${whale.action}">
        ${whale.action === 'deposit' ? '+' : '-'}${formatCurrency(whale.amount)}
      </div>
    </div>
  `).join('');
}

// Render all charts
function renderCharts() {
  renderTvlChart();
  renderUserActivityChart();
  renderVolumeChart();
  renderChainChart();
}

// TVL Over Time Chart
function renderTvlChart() {
  const ctx = document.getElementById('tvlChart').getContext('2d');
  
  if (state.charts.tvl) {
    state.charts.tvl.destroy();
  }

  const labels = generateDateLabels(state.period);
  const data = generateTvlData(labels.length);

  state.charts.tvl = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: 'Total TVL',
        data,
        borderColor: '#58a6ff',
        backgroundColor: 'rgba(88, 166, 255, 0.1)',
        fill: true,
        tension: 0.4,
        pointRadius: 0,
        pointHoverRadius: 6
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (ctx) => formatCurrency(ctx.raw)
          }
        }
      },
      scales: {
        x: { grid: { display: false } },
        y: {
          ticks: {
            callback: (value) => formatCompactNumber(value)
          }
        }
      }
    }
  });
}

// User Activity Chart
function renderUserActivityChart() {
  const ctx = document.getElementById('userActivityChart').getContext('2d');
  
  if (state.charts.userActivity) {
    state.charts.userActivity.destroy();
  }

  const labels = generateDateLabels(state.period);
  
  state.charts.userActivity = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'Daily Active Users',
          data: state.userActivity.map(a => a.daily_active_users) || generateRandomData(labels.length, 500, 2000),
          backgroundColor: '#7ee787',
          borderRadius: 4
        },
        {
          label: 'New Depositors',
          data: state.userActivity.map(a => a.new_depositors) || generateRandomData(labels.length, 50, 300),
          backgroundColor: '#a371f7',
          borderRadius: 4
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'bottom',
          labels: { boxWidth: 12, padding: 15 }
        }
      },
      scales: {
        x: { grid: { display: false } },
        y: { beginAtZero: true }
      }
    }
  });
}

// Volume Chart
function renderVolumeChart() {
  const ctx = document.getElementById('volumeChart').getContext('2d');
  
  if (state.charts.volume) {
    state.charts.volume.destroy();
  }

  const labels = generateDateLabels(state.period);

  state.charts.volume = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'Deposits',
          data: generateRandomData(labels.length, 100000, 500000),
          backgroundColor: '#7ee787'
        },
        {
          label: 'Withdrawals',
          data: generateRandomData(labels.length, 50000, 300000),
          backgroundColor: '#f85149'
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'bottom',
          labels: { boxWidth: 12, padding: 15 }
        },
        tooltip: {
          callbacks: {
            label: (ctx) => `${ctx.dataset.label}: ${formatCurrency(ctx.raw)}`
          }
        }
      },
      scales: {
        x: { grid: { display: false } },
        y: {
          ticks: {
            callback: (value) => formatCompactNumber(value)
          }
        }
      }
    }
  });
}

// Chain Distribution Chart
function renderChainChart() {
  const ctx = document.getElementById('chainChart').getContext('2d');
  
  if (state.charts.chain) {
    state.charts.chain.destroy();
  }

  // Aggregate TVL by chain
  const chainTvl = {};
  state.vaults.forEach(vault => {
    const metric = state.metrics.find(m => m.vault_id === vault.id) || {};
    chainTvl[vault.chain] = (chainTvl[vault.chain] || 0) + (metric.tvl || 0);
  });

  const chains = Object.keys(chainTvl);
  const values = Object.values(chainTvl);

  // If no data, use mock
  if (chains.length === 0) {
    chains.push('Ethereum', 'Arbitrum', 'Optimism', 'Base');
    values.push(5000000, 2500000, 1500000, 1000000);
  }

  const colors = ['#58a6ff', '#7ee787', '#a371f7', '#f0883e', '#d29922', '#f85149'];

  state.charts.chain = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: chains,
      datasets: [{
        data: values,
        backgroundColor: colors.slice(0, chains.length),
        borderWidth: 0
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'bottom',
          labels: { boxWidth: 12, padding: 10 }
        },
        tooltip: {
          callbacks: {
            label: (ctx) => `${ctx.label}: ${formatCurrency(ctx.raw)}`
          }
        }
      }
    }
  });
}

// Utility Functions
function formatCurrency(value) {
  if (value >= 1000000) {
    return `$${(value / 1000000).toFixed(2)}M`;
  } else if (value >= 1000) {
    return `$${(value / 1000).toFixed(2)}K`;
  }
  return `$${value.toFixed(2)}`;
}

function formatNumber(value) {
  return new Intl.NumberFormat().format(value);
}

function formatCompactNumber(value) {
  if (value >= 1000000) return `$${(value / 1000000).toFixed(1)}M`;
  if (value >= 1000) return `$${(value / 1000).toFixed(0)}K`;
  return `$${value}`;
}

function truncateAddress(address) {
  if (!address || address.length < 10) return address;
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function generateDateLabels(period) {
  const days = period === '7d' ? 7 : period === '30d' ? 30 : 90;
  const labels = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = new Date();
    date.setDate(date.getDate() - i);
    labels.push(date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }));
  }
  return labels;
}

function generateRandomData(length, min, max) {
  return Array.from({ length }, () => Math.floor(Math.random() * (max - min) + min));
}

function generateTvlData(length) {
  let value = 8000000 + Math.random() * 2000000;
  return Array.from({ length }, () => {
    value += (Math.random() - 0.4) * 500000;
    return Math.max(value, 5000000);
  });
}

function showLoading(show) {
  document.body.classList.toggle('loading', show);
}

function updateLastUpdated() {
  const now = new Date();
  document.getElementById('lastUpdated').textContent = 
    `Last updated: ${now.toLocaleTimeString()}`;
}

// Mock Data Functions
function getMockVaults() {
  return [
    { id: 'vault-1', name: 'ETH Yield Optimizer', chain: 'Ethereum', strategy: 'Compound' },
    { id: 'vault-2', name: 'USDC Stable Farm', chain: 'Arbitrum', strategy: 'Aave' },
    { id: 'vault-3', name: 'BTC Growth Vault', chain: 'Optimism', strategy: 'Yearn' },
    { id: 'vault-4', name: 'Multi-Chain DeFi', chain: 'Base', strategy: 'Custom' },
    { id: 'vault-5', name: 'Liquid Staking', chain: 'Ethereum', strategy: 'Lido' }
  ];
}

function getMockMetrics() {
  return [
    { vault_id: 'vault-1', tvl: 5200000, apy: 8.5, deposit_volume_24h: 150000, withdrawal_volume_24h: 75000, user_count: 1250 },
    { vault_id: 'vault-2', tvl: 3100000, apy: 5.2, deposit_volume_24h: 200000, withdrawal_volume_24h: 100000, user_count: 890 },
    { vault_id: 'vault-3', tvl: 2800000, apy: 12.1, deposit_volume_24h: 80000, withdrawal_volume_24h: 45000, user_count: 450 },
    { vault_id: 'vault-4', tvl: 1500000, apy: 9.8, deposit_volume_24h: 60000, withdrawal_volume_24h: 30000, user_count: 320 },
    { vault_id: 'vault-5', tvl: 4200000, apy: 4.5, deposit_volume_24h: 180000, withdrawal_volume_24h: 90000, user_count: 780 }
  ];
}

function getMockActivity() {
  const days = 30;
  const activity = [];
  for (let i = 0; i < days; i++) {
    const date = new Date();
    date.setDate(date.getDate() - (days - 1 - i));
    activity.push({
      date: date.toISOString().split('T')[0],
      daily_active_users: 800 + Math.floor(Math.random() * 600),
      new_depositors: 50 + Math.floor(Math.random() * 100),
      churned_users: 10 + Math.floor(Math.random() * 30),
      whale_movements: i === days - 1 ? getMockWhales() : []
    });
  }
  return activity;
}

function getMockWhales() {
  return [
    { address: '0x742d35Cc6634C0532925a3b844Bc9e7595f8C', action: 'deposit', amount: 500000, vault_id: 'vault-1', timestamp: new Date().toISOString() },
    { address: '0x8ba1f109551bD432803012645Ac1', action: 'withdrawal', amount: 250000, vault_id: 'vault-2', timestamp: new Date().toISOString() },
    { address: '0xdD870fA1b7C4700F2BD7f44238821C26f73', action: 'deposit', amount: 180000, vault_id: 'vault-3', timestamp: new Date().toISOString() },
    { address: '0x583031D1113aD414F02576BD6afaBf', action: 'deposit', amount: 120000, vault_id: 'vault-1', timestamp: new Date().toISOString() },
    { address: '0x4B0897b0513fdC7C541B6d9D7E929C4e5', action: 'withdrawal', amount: 95000, vault_id: 'vault-5', timestamp: new Date().toISOString() }
  ];
}
