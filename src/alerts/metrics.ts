import { VaultMetrics, WhaleMovement } from '../core/types.js';
import { readJSON, writeJSON } from '../core/storage.js';

// Alert thresholds
const TVL_DROP_THRESHOLD = 0.05;      // 5% drop triggers alert
const WHALE_DEPOSIT_THRESHOLD = 50000; // $50k USD
const APY_CHANGE_THRESHOLD = 0.10;    // 10% relative change

// Historical data storage path
const METRICS_HISTORY_PATH = 'data/metrics-history.json';

interface MetricSnapshot {
  vault_id: string;
  timestamp: number;
  tvl: number;
  apy: number;
}

interface MetricsHistory {
  snapshots: MetricSnapshot[];
  lastAlertTime: number;
}

interface Alert {
  type: 'tvl_drop' | 'whale_deposit' | 'apy_change';
  severity: 'warning' | 'critical';
  message: string;
  timestamp: string;
  data: Record<string, unknown>;
}

/**
 * Send alert via Telegram
 * Uses TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID from environment
 */
async function sendTelegramAlert(alert: Alert): Promise<boolean> {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;

  if (!botToken || !chatId) {
    console.warn('Telegram credentials not configured. Alert not sent:', alert.message);
    return false;
  }

  const emoji = alert.severity === 'critical' ? '🚨' : '⚠️';
  const typeLabels: Record<Alert['type'], string> = {
    tvl_drop: '📉 TVL Drop',
    whale_deposit: '🐳 Whale Deposit',
    apy_change: '📊 APY Change'
  };

  const text = `${emoji} *${typeLabels[alert.type]}*\n\n${alert.message}\n\n_${alert.timestamp}_`;

  try {
    const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'Markdown'
      })
    });

    if (!response.ok) {
      const error = await response.text();
      console.error('Telegram API error:', error);
      return false;
    }

    return true;
  } catch (error) {
    console.error('Failed to send Telegram alert:', error);
    return false;
  }
}

/**
 * Get metrics from 1 hour ago for comparison
 */
function getMetricsFromOneHourAgo(
  history: MetricsHistory,
  vaultId: string
): MetricSnapshot | null {
  const oneHourAgo = Date.now() - 60 * 60 * 1000;
  
  // Find the closest snapshot to 1 hour ago for this vault
  const vaultSnapshots = history.snapshots
    .filter(s => s.vault_id === vaultId && s.timestamp <= oneHourAgo)
    .sort((a, b) => b.timestamp - a.timestamp);

  return vaultSnapshots[0] || null;
}

/**
 * Check for TVL drop alerts
 */
function checkTVLDrop(
  current: VaultMetrics,
  history: MetricsHistory
): Alert | null {
  const previousSnapshot = getMetricsFromOneHourAgo(history, current.vault_id);
  
  if (!previousSnapshot || previousSnapshot.tvl === 0) {
    return null;
  }

  const dropPercent = (previousSnapshot.tvl - current.tvl) / previousSnapshot.tvl;
  
  if (dropPercent > TVL_DROP_THRESHOLD) {
    const severity = dropPercent > 0.15 ? 'critical' : 'warning';
    return {
      type: 'tvl_drop',
      severity,
      message: `Vault *${current.vault_id}* TVL dropped by ${(dropPercent * 100).toFixed(2)}% in the last hour.\n` +
               `Previous: $${previousSnapshot.tvl.toLocaleString()}\n` +
               `Current: $${current.tvl.toLocaleString()}`,
      timestamp: new Date().toISOString(),
      data: {
        vault_id: current.vault_id,
        previous_tvl: previousSnapshot.tvl,
        current_tvl: current.tvl,
        drop_percent: dropPercent
      }
    };
  }

  return null;
}

/**
 * Check for whale deposit alerts
 */
function checkWhaleDeposits(movements: WhaleMovement[]): Alert[] {
  const alerts: Alert[] = [];

  for (const movement of movements) {
    if (movement.action === 'deposit' && movement.amount >= WHALE_DEPOSIT_THRESHOLD) {
      const severity = movement.amount >= 100000 ? 'critical' : 'warning';
      alerts.push({
        type: 'whale_deposit',
        severity,
        message: `New whale deposit detected!\n` +
                 `Amount: $${movement.amount.toLocaleString()}\n` +
                 `Vault: ${movement.vault_id}\n` +
                 `Address: \`${movement.address.slice(0, 10)}...${movement.address.slice(-8)}\``,
        timestamp: movement.timestamp,
        data: {
          address: movement.address,
          amount: movement.amount,
          vault_id: movement.vault_id
        }
      });
    }
  }

  return alerts;
}

/**
 * Check for significant APY changes
 */
function checkAPYChange(
  current: VaultMetrics,
  history: MetricsHistory
): Alert | null {
  const previousSnapshot = getMetricsFromOneHourAgo(history, current.vault_id);
  
  if (!previousSnapshot || previousSnapshot.apy === 0) {
    return null;
  }

  const changePercent = Math.abs(current.apy - previousSnapshot.apy) / previousSnapshot.apy;
  
  if (changePercent > APY_CHANGE_THRESHOLD) {
    const direction = current.apy > previousSnapshot.apy ? 'increased' : 'decreased';
    const severity = changePercent > 0.25 ? 'critical' : 'warning';
    
    return {
      type: 'apy_change',
      severity,
      message: `Vault *${current.vault_id}* APY ${direction} by ${(changePercent * 100).toFixed(2)}%.\n` +
               `Previous: ${previousSnapshot.apy.toFixed(2)}%\n` +
               `Current: ${current.apy.toFixed(2)}%`,
      timestamp: new Date().toISOString(),
      data: {
        vault_id: current.vault_id,
        previous_apy: previousSnapshot.apy,
        current_apy: current.apy,
        change_percent: changePercent,
        direction
      }
    };
  }

  return null;
}

/**
 * Save current metrics to history
 */
async function saveToHistory(
  metrics: VaultMetrics[],
  history: MetricsHistory
): Promise<MetricsHistory> {
  const now = Date.now();
  
  // Add new snapshots
  for (const m of metrics) {
    history.snapshots.push({
      vault_id: m.vault_id,
      timestamp: now,
      tvl: m.tvl,
      apy: m.apy
    });
  }

  // Prune old snapshots (keep last 24 hours)
  const dayAgo = now - 24 * 60 * 60 * 1000;
  history.snapshots = history.snapshots.filter(s => s.timestamp > dayAgo);

  await writeJSON(METRICS_HISTORY_PATH, history);
  return history;
}

/**
 * Main function to check all metric alert conditions
 * @param currentMetrics - Array of current vault metrics
 * @param whaleMovements - Recent whale movements to check
 * @returns Array of triggered alerts
 */
export async function checkMetricAlerts(
  currentMetrics: VaultMetrics[],
  whaleMovements: WhaleMovement[] = []
): Promise<Alert[]> {
  // Load or initialize history
  let history = await readJSON<MetricsHistory>(METRICS_HISTORY_PATH);
  if (!history) {
    history = { snapshots: [], lastAlertTime: 0 };
  }

  const alerts: Alert[] = [];

  // Check each vault for TVL and APY alerts
  for (const metrics of currentMetrics) {
    const tvlAlert = checkTVLDrop(metrics, history);
    if (tvlAlert) {
      alerts.push(tvlAlert);
    }

    const apyAlert = checkAPYChange(metrics, history);
    if (apyAlert) {
      alerts.push(apyAlert);
    }
  }

  // Check whale deposits
  const whaleAlerts = checkWhaleDeposits(whaleMovements);
  alerts.push(...whaleAlerts);

  // Send all alerts via Telegram
  for (const alert of alerts) {
    await sendTelegramAlert(alert);
  }

  // Update history with current metrics
  await saveToHistory(currentMetrics, history);

  return alerts;
}

/**
 * Export alert types and thresholds for external configuration
 */
export {
  Alert,
  TVL_DROP_THRESHOLD,
  WHALE_DEPOSIT_THRESHOLD,
  APY_CHANGE_THRESHOLD
};
