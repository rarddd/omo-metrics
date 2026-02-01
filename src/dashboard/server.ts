import express, { Request, Response } from 'express';
import { createServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import path from 'path';
import { Vault, VaultMetrics, UserActivity } from '../core/types';
import { readJSON, listFiles } from '../core/storage';

const PORT = 3941;
const DATA_DIR = path.join(process.cwd(), 'data');

const app = express();
app.use(express.json());

// CORS middleware for dashboard access
app.use((_req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept');
  next();
});

/**
 * GET /api/vaults
 * Returns list of configured vaults
 */
app.get('/api/vaults', async (_req: Request, res: Response) => {
  try {
    const vaults = await readJSON<Vault[]>(path.join(DATA_DIR, 'vaults.json'));
    res.json(vaults || []);
  } catch (error) {
    console.error('Error fetching vaults:', error);
    res.status(500).json({ error: 'Failed to fetch vaults' });
  }
});

/**
 * GET /api/metrics
 * Returns latest metrics for all vaults
 * Query params: vault_id (optional), from (optional), to (optional)
 */
app.get('/api/metrics', async (req: Request, res: Response) => {
  try {
    const { vault_id, from, to } = req.query;
    const vaultsDir = path.join(DATA_DIR, 'vaults');
    const files = await listFiles(vaultsDir, /\.json$/);
    
    const metrics: VaultMetrics[] = [];
    
    for (const file of files) {
      const data = await readJSON<VaultMetrics>(path.join(vaultsDir, file));
      if (!data) continue;
      
      // Filter by vault_id if specified
      if (vault_id && data.vault_id !== vault_id) continue;
      
      // Filter by date range if specified
      const date = data.timestamp.split('T')[0];
      if (from && date < from) continue;
      if (to && date > to) continue;
      
      metrics.push(data);
    }
    
    // Sort by timestamp descending
    metrics.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    
    res.json(metrics);
  } catch (error) {
    console.error('Error fetching metrics:', error);
    res.status(500).json({ error: 'Failed to fetch metrics' });
  }
});

/**
 * GET /api/users
 * Returns user activity data
 * Query params: from (optional), to (optional)
 */
app.get('/api/users', async (req: Request, res: Response) => {
  try {
    const { from, to } = req.query;
    const usersDir = path.join(DATA_DIR, 'users');
    const files = await listFiles(usersDir, /\.json$/);
    
    const activities: UserActivity[] = [];
    
    for (const file of files) {
      const data = await readJSON<UserActivity>(path.join(usersDir, file));
      if (!data) continue;
      
      // Filter by date range if specified
      if (from && data.date < from) continue;
      if (to && data.date > to) continue;
      
      activities.push(data);
    }
    
    // Sort by date descending
    activities.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    
    res.json(activities);
  } catch (error) {
    console.error('Error fetching user activity:', error);
    res.status(500).json({ error: 'Failed to fetch user activity' });
  }
});

/**
 * Health check endpoint
 */
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Create HTTP server
const server = createServer(app);

// WebSocket server for real-time updates
const wss = new WebSocketServer({ server, path: '/ws' });

// Connected clients
const clients = new Set<WebSocket>();

wss.on('connection', (ws: WebSocket) => {
  console.log('WebSocket client connected');
  clients.add(ws);
  
  // Send welcome message
  ws.send(JSON.stringify({ type: 'connected', timestamp: new Date().toISOString() }));
  
  ws.on('close', () => {
    console.log('WebSocket client disconnected');
    clients.delete(ws);
  });
  
  ws.on('error', (error) => {
    console.error('WebSocket error:', error);
    clients.delete(ws);
  });
});

/**
 * Broadcast message to all connected clients
 */
export function broadcast(type: string, data: unknown): void {
  const message = JSON.stringify({ type, data, timestamp: new Date().toISOString() });
  
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  }
}

/**
 * Broadcast metrics update
 */
export function broadcastMetricsUpdate(metrics: VaultMetrics): void {
  broadcast('metrics_update', metrics);
}

/**
 * Broadcast user activity update
 */
export function broadcastUserActivityUpdate(activity: UserActivity): void {
  broadcast('user_activity_update', activity);
}

/**
 * Start the dashboard server
 */
export function startServer(): Promise<void> {
  return new Promise((resolve) => {
    server.listen(PORT, () => {
      console.log(`Dashboard server running on http://localhost:${PORT}`);
      console.log(`WebSocket available at ws://localhost:${PORT}/ws`);
      resolve();
    });
  });
}

/**
 * Stop the dashboard server
 */
export function stopServer(): Promise<void> {
  return new Promise((resolve, reject) => {
    // Close all WebSocket connections
    for (const client of clients) {
      client.close();
    }
    clients.clear();
    
    server.close((err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

// Start server if run directly
if (require.main === module) {
  startServer().catch(console.error);
}
