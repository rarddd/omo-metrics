export interface Vault {
    id: string;
    name: string;
    chain: string;
    address: string;
    strategy: string;
}
export interface VaultMetrics {
    vault_id: string;
    timestamp: string;
    tvl: number;
    apy: number;
    deposit_volume_24h: number;
    withdrawal_volume_24h: number;
    user_count: number;
}
export interface UserActivity {
    date: string;
    daily_active_users: number;
    new_depositors: number;
    churned_users: number;
    whale_movements: WhaleMovement[];
}
export interface WhaleMovement {
    address: string;
    action: 'deposit' | 'withdrawal';
    amount: number;
    vault_id: string;
    timestamp: string;
}
//# sourceMappingURL=types.d.ts.map