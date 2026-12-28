import './utils/install-console-policy';
import './services/repair/startCheck'; // broken settings files are put right before anything below reads them
import path from 'path';
// @group Configuration : Load .env.local first (local overrides), then .env (defaults)
// Must happen before any code reads process.env
// eslint-disable-next-line @typescript-eslint/no-var-requires
const dotenv = require('dotenv');
dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

import express from 'express';
import http from 'http';
import { Server as SocketIOServer } from 'socket.io';
import pm2 from 'pm2';
import os from 'os';
import { execSync } from 'child_process';

// Import routes
import clusterManagementRoutes from './routes/clusterManagement';
import deployApplicationRoutes from './routes/deployApplication';
import moduleRoutes from './routes/modules';
import remoteConnectionRoutes from './routes/remoteConnections';
import cronJobsRoutes from './routes/cronJobs';
import cronJobs from './services/CronJobService';
import updatesRoutes from './routes/updates';
import pageAuthRoutes from './routes/pageAuth';
import phoneHealthRoutes from './routes/phoneHealth';
import projectUploadRoutes from './routes/projectUpload';
import waArchiveRoutes from './routes/waArchive';
import projectsRoutes from './routes/projects';
import programRoutes from './routes/programs';
import systemRoutes from './routes/system';
import selfRepairRoutes from './routes/selfRepair';
import { startSelfRepair } from './services/selfRepair';
import { listProcesses, userPrograms } from './utils/processList';
import { isSystemProgram, systemGuard } from './utils/systemPrograms';
import { isRepairing, notWhileRepairing } from './utils/serverBusy';
import { totalCpu } from './utils/procStats';
import { startLocalDoor, startOwnerDoor } from './owner/ownerDoor';
import { startKeyDoor } from './owner/keyDoor';
import keyDoorRoutes from './routes/keyDoor';
import { startAutoRules } from './services/autoRules';
import { enforceMemoryLimits } from './services/memoryLimit';
import { setupTerminal } from './routes/terminal';
import { adminRouter as guestAdminRouter, startGuestPortal, setGuestNotifier } from './guest/guest';
import { alertsChanged, recordHealthEvent, setAlert } from './routes/phoneHealth';
import { executePM2Command, disconnectFromPM2 } from './utils/pm2-connection';
import { remoteConnectionManager } from './utils/remote-connection';
import { metricsHistory, Range, RANGES } from './utils/metrics-history';
import programLogRoutes from './routes/programLogs';
import { systemMetrics, setAppsCpu } from './utils/realSystem';
import remoteMetricsRoutes from './routes/remoteMetrics';
import { remoteMetricsPoller } from './utils/remote-metrics-poller';
import { requireAuth, authorizeSocket } from './middleware/requireAuth';
import { setRevokeListener } from './utils/auth-tokens';
import { getConfigDir } from './utils/config-dir';
import { pageFiles, sendPage } from './utils/pageFiles';
import logAnalysisRoutes from './routes/logAnalysis';
import { createMonitoringRouter, monitoringBodyError } from './routes/monitoring';
import { MonitoringService } from './services/MonitoringService';
import { createMonitoringTargetCollector, readMonitoringRemoteProcesses } from './services/MonitoringTargets';
import { listProviders } from './services/LogAnalysisService';

/**
 * Create and configure the express server
 */
export function createServer() {
  // Initialize Express app
  const app = express();
  app.disable('x-powered-by');
  const server = http.createServer(app);
  const io = new SocketIOServer(server, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST']
    },
    // Increase ping timeout to prevent false positive disconnections in VPN/remote scenarios
    pingTimeout: 20000,  // How long to wait for a pong response (increased from 10s to 20s)
    pingInterval: 25000, // How often to send ping packets (default: 25000ms)
    // Allow reconnection attempts
    allowEIO3: true,
    // Transport configuration
    transports: ['websocket', 'polling'],
    // Upgrade timeout
    upgradeTimeout: 20000  // Increased from 10s to 20s for slow VPN connections
  });
  
  // Configure middleware
  app.use(express.json());
  
  // Serve static files from the React app build directory
  const staticPath = path.join(__dirname, '../../src/client/build');
  console.log('Config directory:', getConfigDir());
  pageFiles(app, staticPath);

  // Guard all API routes/sockets. No-op until a password is configured, then
  // a valid session token is required (see middleware/requireAuth).
  app.use('/api', requireAuth);
  io.use(authorizeSocket); app.set('io', io);
  // nothing below may stop, restart, delete or change a program the server itself runs on
  app.use('/api', systemGuard());
  setupTerminal(io);
  app.use('/api/guests', guestAdminRouter);
  setGuestNotifier(msg => { try { recordHealthEvent('guest', 'info', msg); } catch { /* ignore */ } });
  if (process.env.EZ_GUEST_PORTAL !== '0') startGuestPortal(parseInt(process.env.EZ_GUEST_PORT || '3201', 10), process.env.EZ_GUEST_HOST || '127.0.0.1');

  // When all tokens are revoked (password set/changed/removed), force live
  // sockets to reconnect so they must re-authenticate with a current token.
  setRevokeListener(() => {
    try {
      io.disconnectSockets(true);
    } catch {
      /* ignore */
    }
  });

  // Register routes
  app.use('/api/process', programRoutes);
  app.use('/api/system', systemRoutes);
  app.use('/api/self-repair', selfRepairRoutes);
  app.use('/api/cluster', notWhileRepairing, clusterManagementRoutes);
  app.use('/api/deploy', notWhileRepairing, deployApplicationRoutes);
  app.use('/api/modules', moduleRoutes);
  app.use('/api/remote', remoteConnectionRoutes);
  app.use('/api/cron-jobs', notWhileRepairing, cronJobsRoutes);
  app.use('/api/update', updatesRoutes);
  app.use('/api/auth', pageAuthRoutes);
  app.use('/api/key-door', keyDoorRoutes);
  app.use('/api/remote-metrics', remoteMetricsRoutes);
  app.use('/api/log-analysis', logAnalysisRoutes);
  app.use('/api/phone-health', phoneHealthRoutes);
  app.use('/api/project-upload', projectUploadRoutes);
  app.use('/api/wa-archive', waArchiveRoutes);
  app.use('/api/projects', projectsRoutes);

  const collectMonitoringTargets = createMonitoringTargetCollector({
    sources: () => [
      { connectionId: 'local', name: 'Local server', connected: true,
        list: listProcesses },
      ...Array.from(remoteConnectionManager.getAllConnections().entries()).map(([id, connection]) => ({
        connectionId: id, name: connection.name || connection.host, connected: connection.isConnected(),
        list: () => readMonitoringRemoteProcesses(connection),
      })),
    ],
    cacheMs: 10000, // rules look at minutes, not seconds: asking PM2 less often keeps the phone cooler
  });
  const monitoring = new MonitoringService({ collectTargets: collectMonitoringTargets,
    // a rule that fires also shows up with the phone's own alerts (the pop-ups in the corner), and clears itself there
    onEvent: e => { try { const source = monitoring.getSnapshot().config.rules.find(r => r.id === e.ruleId)?.source; setAlert(`mon:${e.ruleId}`, source === 'offline' || source === 'health' ? 'crit' : 'warn', e.ruleName, e.kind === 'firing'); } catch { /* ignore */ } } });
  app.use('/api/monitoring', createMonitoringRouter(monitoring));
  app.use('/api/monitoring', monitoringBodyError);
  const stopAutoRules = startAutoRules(monitoring);

  // Start remote metrics poller (30-second interval, polls all connected servers)
  remoteMetricsPoller.start();
  
  // PM2 API endpoints
  app.get('/api/processes', async (req, res) => {
    try {
      res.json(await userPrograms());
    } catch (err) {
      console.error('Failed to get PM2 processes:', err);
      
      // Check if error is about PM2 not being installed
      if (err instanceof Error && err.message.includes('PM2 is not installed')) {
        res.status(500).json({ 
          error: 'PM2 is not installed. Please install PM2 globally using: npm install -g pm2',
          pmNotInstalled: true
        });
      } else {
        res.status(500).json({ error: 'Failed to get PM2 processes' });
      }
    }
  });
  
  // Get system metrics
  app.get('/api/metrics', (req, res) => {
    const metrics = systemMetrics();
    res.json(metrics);
  });

  // @group MetricsHistory : what one program used, or all of them: ?range=live|day|week
  app.get('/api/metrics/history', (req, res) => {
    const range = (['live', 'day', 'week'].includes(String(req.query.range)) ? req.query.range : 'day') as Range, one = req.query.name ? String(req.query.name) : '';
    res.json({ range, step: RANGES[range].step, programs: Object.fromEntries((one ? [one] : metricsHistory.names()).map(n => [n, metricsHistory.get(n, range)])) });
  });
  app.use('/api', programLogRoutes);

  // @group MetricsHistory : Server-level polling — records PM2 process metrics into the history store
  // This runs once regardless of how many clients are connected so the ring buffer fills consistently.
  let historyPollInterval: NodeJS.Timeout | undefined, polls = 0;
  const startBackground = () => {
    monitoring.start();
    startSelfRepair();
    cronJobs.start();
    historyPollInterval ??= setInterval(async () => {
      try {
        const processList = await listProcesses();
        metricsHistory.record(processList.filter(p => !isSystemProgram(p)));
        setAppsCpu(processList, totalCpu());
        if (++polls % 5 === 0 && !isRepairing()) await enforceMemoryLimits(processList); // every 15 s
      } catch {
        // silent — best-effort recording; don't crash the server
      }
    }, 3000);
  };
  const stopBackground = () => { metricsHistory.save(); monitoring.stop(); stopAutoRules(); clearInterval(historyPollInterval); historyPollInterval = undefined; };
  server.on('listening', startBackground);
  server.on('close', stopBackground);

  // WebSocket for real-time updates
  io.on('connection', (socket) => {
    console.log('Client connected');

    // Send process updates every 3 seconds using shared pooled connection
    const processInterval = setInterval(async () => {
      try {
        socket.emit('processes', await userPrograms());
      } catch (err) {
        console.error('Failed to list PM2 processes:', err);
      }
    }, 3000);

    // Send system metrics every 2 seconds
    const metricsInterval = setInterval(() => {
      const metrics = systemMetrics();
      socket.emit('metrics', { ...metrics, alerts: alertsChanged() });
    }, 2000);

    socket.on('disconnect', () => {
      console.log('Client disconnected');
      clearInterval(processInterval);
      clearInterval(metricsInterval);
    });
  });

  // Catch-all route to return the React app
  app.get('*', (_req, res) => sendPage(res, staticPath));

  // Return the server instance
  return server;
}

// Only start the server if this file is run directly
if (require.main === module) {
  const PORT = parseInt(process.env.PORT || '3101', 10);

  // The dashboard is never on the network, whatever HOST says: it answers on this phone itself only. Two ways lead there: the owner's
  // door (from the internet, through the tunnel) and a computer on the USB cable.
  const server = createServer();
  if (process.env.EZ_OWNER_DOOR !== '0') startOwnerDoor(server, { port: parseInt(process.env.EZ_OWNER_PORT || '3202', 10),
    onEntry: e => { console.info(`[owner door] opened from ${e.ip} ${e.country}`); recordHealthEvent('owner', 'info', `دخول للداشبورد من الإنترنت بحسابك: ${e.country || '?'} · ${e.ip}`); } });
  if (process.env.EZ_KEY_DOOR === '1') startKeyDoor(server, { port: parseInt(process.env.EZ_KEY_PORT || '3203', 10),
    onEntry: e => { console.info(`[key door] opened with a ${e.how} from ${e.ip} ${e.country}`); recordHealthEvent('owner', 'info', `دخول للداشبورد من الإنترنت ${e.how === 'code' ? 'برمز من السلك' : e.how === 'new fingerprint' ? 'ببصمة جديدة' : 'ببصمتك'}: ${e.country || '?'} · ${e.ip}`); } });
  const local = startLocalDoor(server, PORT, e => { console.error('Dashboard could not start:', e.message); process.exit(1); });
  local.once('listening', () => {
    console.info(`Server running on http://127.0.0.1:${PORT}`);
    server.emit('listening'); // alerts, self-repair and the graphs begin here
    void listProviders().catch(error => {
      console.error('Initial AI provider discovery failed. Use Refresh providers to retry.', error);
    });
  });

  // PM2 asks politely first and pulls the plug 1.6 seconds later
  let leaving = false;
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, async () => {
    if (leaving) return; leaving = true; console.info('\nGracefully shutting down...');
    metricsHistory.save();
    try { await logAnalysisRoutes.closeHistory(); await disconnectFromPM2(); await remoteConnectionManager.closeAllConnections(); } catch (error) { console.error('Error during shutdown:', error); }
    server.close();
    process.exit(0);
  });
}
