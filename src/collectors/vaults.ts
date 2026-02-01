import { Vault, VaultMetrics } from '../core/types.js';
import { writeJSON } from '../core/storage.js';

export interface DefiLlamaResponse {
  tvl: number;
  chainTvls: Record<string, number>;
}

/**
 * Fetch TVL for a protocol from DefiLlama API
 * @param slug - DefiLlama protocol slug (e.g., 'aave', 'compound')
 * @returns TVL in USD or null if fetch fails
 */
export async function fetchTVL(slug: string): Promise<number | null> {
  try {
    const res = await fetch(`https://api.llama.fi/tvl/${slug}`);
    if (!res.ok) return null;
    const tvl = await res.json();
    return typeof tvl === 'number' ? tvl : null;
  } catch {
    return null;
  }
}

/**
 * Collect and store metrics for a vault
 * @param vault - Vault configuration
 * @returns Collected vault metrics
 */
export async function collectVaultMetrics(vault: Vault): Promise<VaultMetrics> {
  const now = new Date().toISOString();
  const date = now.split('T')[0];
  
  // Placeholder - would fetch from chain or API
  const metrics: VaultMetrics = {
    vault_id: vault.id,
    timestamp: now,
    tvl: 0,
    apy: 0,
    deposit_volume_24h: 0,
    withdrawal_volume_24h: 0,
    user_count: 0
  };
  
  // Save metrics
  const path = `data/vaults/${vault.id}_${date}.json`;
  await writeJSON(path, metrics);
  
  return metrics;
}

/**
 * Collect metrics for multiple vaults
 * @param vaults - Array of vault configurations
 * @returns Array of collected metrics
 */
export async function collectAllVaultMetrics(vaults: Vault[]): Promise<VaultMetrics[]> {
  const results: VaultMetrics[] = [];
  
  for (const vault of vaults) {
    try {
      const metrics = await collectVaultMetrics(vault);
      results.push(metrics);
    } catch (error) {
      console.error(`Failed to collect metrics for vault ${vault.id}:`, error);
    }
  }
  
  return results;
}
