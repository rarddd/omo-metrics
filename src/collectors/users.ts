import { UserActivity, WhaleMovement } from '../core/types.js';
import { writeJSON, readJSON, listFiles } from '../core/storage.js';

const WHALE_THRESHOLD = 10_000; // $10k USD

export interface RetentionMetrics {
  date: string;
  day1_retention: number;   // % of users active after 1 day
  day7_retention: number;   // % of users active after 7 days
  day30_retention: number;  // % of users active after 30 days
  avg_session_frequency: number;
}

export interface UserActivitySnapshot {
  activity: UserActivity;
  retention: RetentionMetrics;
  collected_at: string;
}

/**
 * Identify whale movements from transaction data
 * Whale = any single transaction > $10k
 */
export function identifyWhaleMovements(
  transactions: Array<{
    address: string;
    action: 'deposit' | 'withdrawal';
    amount: number;
    vault_id: string;
    timestamp: string;
  }>
): WhaleMovement[] {
  return transactions
    .filter(tx => tx.amount >= WHALE_THRESHOLD)
    .map(tx => ({
      address: tx.address,
      action: tx.action,
      amount: tx.amount,
      vault_id: tx.vault_id,
      timestamp: tx.timestamp
    }));
}

/**
 * Calculate daily active users from activity logs
 */
export function calculateDAU(activeAddresses: Set<string>): number {
  return activeAddresses.size;
}

/**
 * Identify new depositors (first-time users)
 * @param todayDepositors - Addresses that deposited today
 * @param historicalUsers - Set of all known previous users
 */
export function calculateNewDepositors(
  todayDepositors: Set<string>,
  historicalUsers: Set<string>
): number {
  let count = 0;
  for (const addr of todayDepositors) {
    if (!historicalUsers.has(addr)) {
      count++;
    }
  }
  return count;
}

/**
 * Calculate churned users (inactive for 30+ days)
 * @param lastActiveMap - Map of address -> last active timestamp
 * @param currentDate - Current date for comparison
 */
export function calculateChurnedUsers(
  lastActiveMap: Map<string, Date>,
  currentDate: Date
): number {
  const thirtyDaysAgo = new Date(currentDate);
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  
  let churned = 0;
  for (const [, lastActive] of lastActiveMap) {
    if (lastActive < thirtyDaysAgo) {
      churned++;
    }
  }
  return churned;
}

/**
 * Calculate retention metrics
 * @param cohortData - User cohort tracking data
 */
export function calculateRetentionMetrics(
  cohortData: {
    day1Active: number;
    day7Active: number;
    day30Active: number;
    totalCohortSize: number;
    totalSessions: number;
    totalUsers: number;
  }
): Omit<RetentionMetrics, 'date'> {
  const { day1Active, day7Active, day30Active, totalCohortSize, totalSessions, totalUsers } = cohortData;
  
  return {
    day1_retention: totalCohortSize > 0 ? (day1Active / totalCohortSize) * 100 : 0,
    day7_retention: totalCohortSize > 0 ? (day7Active / totalCohortSize) * 100 : 0,
    day30_retention: totalCohortSize > 0 ? (day30Active / totalCohortSize) * 100 : 0,
    avg_session_frequency: totalUsers > 0 ? totalSessions / totalUsers : 0
  };
}

/**
 * Load historical user data for comparison
 */
export async function loadHistoricalUsers(): Promise<Set<string>> {
  const users = new Set<string>();
  const files = await listFiles('data/users', /\.json$/);
  
  for (const file of files) {
    const data = await readJSON<UserActivitySnapshot>(`data/users/${file}`);
    if (data?.activity?.whale_movements) {
      for (const whale of data.activity.whale_movements) {
        users.add(whale.address);
      }
    }
  }
  
  return users;
}

/**
 * Collect and store user activity metrics
 * Main entry point for user activity tracking
 */
export async function collectUserActivity(
  transactions: Array<{
    address: string;
    action: 'deposit' | 'withdrawal';
    amount: number;
    vault_id: string;
    timestamp: string;
  }> = [],
  activeAddresses: Set<string> = new Set(),
  lastActiveMap: Map<string, Date> = new Map(),
  cohortData?: {
    day1Active: number;
    day7Active: number;
    day30Active: number;
    totalCohortSize: number;
    totalSessions: number;
    totalUsers: number;
  }
): Promise<UserActivitySnapshot> {
  const now = new Date();
  const date = now.toISOString().split('T')[0];
  
  // Load historical data for new depositor calculation
  const historicalUsers = await loadHistoricalUsers();
  
  // Extract depositors from today's transactions
  const todayDepositors = new Set(
    transactions
      .filter(tx => tx.action === 'deposit')
      .map(tx => tx.address)
  );
  
  // Calculate metrics
  const whaleMovements = identifyWhaleMovements(transactions);
  const dailyActiveUsers = calculateDAU(activeAddresses);
  const newDepositors = calculateNewDepositors(todayDepositors, historicalUsers);
  const churnedUsers = calculateChurnedUsers(lastActiveMap, now);
  
  // Build activity object
  const activity: UserActivity = {
    date,
    daily_active_users: dailyActiveUsers,
    new_depositors: newDepositors,
    churned_users: churnedUsers,
    whale_movements: whaleMovements
  };
  
  // Calculate retention if cohort data provided
  const retentionBase = cohortData 
    ? calculateRetentionMetrics(cohortData)
    : { day1_retention: 0, day7_retention: 0, day30_retention: 0, avg_session_frequency: 0 };
  
  const retention: RetentionMetrics = {
    date,
    ...retentionBase
  };
  
  // Build snapshot
  const snapshot: UserActivitySnapshot = {
    activity,
    retention,
    collected_at: now.toISOString()
  };
  
  // Persist to storage
  const path = `data/users/activity_${date}.json`;
  await writeJSON(path, snapshot);
  
  console.log(`[Users] Collected activity for ${date}: ${dailyActiveUsers} DAU, ${newDepositors} new, ${churnedUsers} churned, ${whaleMovements.length} whale movements`);
  
  return snapshot;
}

/**
 * Get user activity for a specific date
 */
export async function getUserActivity(date: string): Promise<UserActivitySnapshot | null> {
  return readJSON<UserActivitySnapshot>(`data/users/activity_${date}.json`);
}

/**
 * Get whale movements above a custom threshold
 */
export async function getWhaleMovements(
  date: string,
  threshold: number = WHALE_THRESHOLD
): Promise<WhaleMovement[]> {
  const snapshot = await getUserActivity(date);
  if (!snapshot) return [];
  
  return snapshot.activity.whale_movements.filter(m => m.amount >= threshold);
}
