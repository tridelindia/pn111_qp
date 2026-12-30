const WebSocket = require('ws');
const { URL } = require('url');
const { pool } = require('./db');
const { checkAndSendAlerts } = require('./services/sensorNotificationService');
const { verifyAccessToken } = require('./services/tokenService');
const { logAppEvent } = require('./services/appLogger');
const {
  startCameraWatcher,
  getLatestCameraPayload,
} = require('./cameraWatcher');

let wss = null;
let lastSeenIds = {};
let latestCache = {
  allStations: [],
  byStation: {},
  stationsConfig: [],
  lastUpdated: null
};

/**
 * Dynamically discover all buoy measurement tables and fetch the latest sensor records.
 */
async function fetchLatestSensorData() {
  try {
    // 1. Fetch all configured stations
    let stationsConfig = [];
    try {
      const configRes = await pool.query('SELECT * FROM tb_stations_config ORDER BY id ASC');
      stationsConfig = configRes.rows;
    } catch (e) {
      console.warn('[WebSocket] Error querying tb_stations_config:', e.message);
    }

    // 2. Discover all tables matching pattern 'tb_buoy_%_measurements'
    const tablesResult = await pool.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name LIKE 'tb_buoy_%_measurements'
      ORDER BY table_name ASC
    `);

    const tables = tablesResult.rows.map(r => r.table_name);
    const allStations = [];
    const byStation = {};
    let hasChanges = false;

    for (const tableName of tables) {
      try {
        const match = tableName.match(/^tb_buoy_(.*?)_measurements$/i);
        const rawStationId = match ? match[1] : null;
        if (!rawStationId) continue;

        const res = await pool.query(
          `SELECT * FROM ${tableName} ORDER BY id DESC LIMIT 1`
        );

        if (res.rows.length > 0) {
          const row = res.rows[0];
          // Ensure station_id is set
          const stationId = row.station_id || rawStationId.toUpperCase();
          row.station_id = stationId;

          // Check if this row is newer than what we last saw
          if (lastSeenIds[tableName] !== row.id) {
            hasChanges = true;
            lastSeenIds[tableName] = row.id;
          }

          allStations.push(row);
          byStation[stationId] = row;
          byStation[stationId.toLowerCase()] = row;
          byStation[stationId.toUpperCase()] = row;
        }
      } catch (tableErr) {
        // Table might be locked or momentarily unavailable
        // continue scanning other tables
      }
    }

    if (hasChanges || latestCache.allStations.length === 0) {
      latestCache = {
        allStations,
        byStation,
        stationsConfig,
        lastUpdated: new Date().toISOString()
      };
      return { changed: true, data: latestCache };
    }

    return { changed: false, data: latestCache };
  } catch (err) {
    console.error('[WebSocket] Error scanning sensor data:', err.message);
    return { changed: false, data: latestCache };
  }
}

/**
 * Broadcast message to all connected clients
 */
function broadcast(payload) {
  if (!wss) return;
  const message = typeof payload === 'string' ? payload : JSON.stringify(payload);
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(message);
      } catch (err) {
        console.error('[WebSocket] Send error:', err.message);
      }
    }
  });
}

function extractWsToken(req) {
  try {
    const parsedUrl = new URL(req.url || '/', 'http://localhost');
    const queryToken = parsedUrl.searchParams.get('token');
    if (queryToken) return queryToken.trim();
  } catch {
    // ignore URL parse errors
  }

  const authHeader = req.headers?.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

/**
 * Initialize WebSocket Server attached to HTTP server
 */
function initWebSocket(server) {
  wss = new WebSocket.Server({ server });

  console.log('[WebSocket] Server initialized on ws://localhost:3000');

  wss.on('connection', async (ws, req) => {
    const token = extractWsToken(req);
    if (!token) {
      logAppEvent({
        level: 'SECURITY',
        category: 'WEBSOCKET',
        action: 'WS_AUTH_FAILED',
        message: 'WebSocket rejected: missing token',
        req,
        status: 4001,
      });
      ws.close(4001, 'Unauthorized: authentication token required');
      return;
    }

    try {
      ws.user = verifyAccessToken(token);
    } catch (err) {
      logAppEvent({
        level: 'SECURITY',
        category: 'WEBSOCKET',
        action: 'WS_AUTH_FAILED',
        message: `WebSocket rejected: ${err.message}`,
        req,
        status: 4001,
      });
      ws.close(4001, 'Unauthorized: invalid or expired token');
      return;
    }

    console.log(`[WebSocket] Authenticated client (${ws.user.username}) connected from ${req.socket.remoteAddress}. Active clients: ${wss.clients.size}`);
    logAppEvent({
      level: 'INFO',
      category: 'WEBSOCKET',
      action: 'WS_CONNECTED',
      message: 'WebSocket client connected',
      req,
      user: { id: ws.user.sub, username: ws.user.username, role: ws.user.role },
      details: { activeClients: wss.clients.size },
    });

    // Immediately send cached latest data upon connection
    if (latestCache.allStations.length > 0) {
      ws.send(JSON.stringify({
        type: 'LIVE_SENSOR_DATA',
        timestamp: latestCache.lastUpdated,
        data: latestCache.allStations,
        byStation: latestCache.byStation,
        stationsConfig: latestCache.stationsConfig
      }));
    } else {
      // If cache is empty, fetch immediately
      const result = await fetchLatestSensorData();
      ws.send(JSON.stringify({
        type: 'LIVE_SENSOR_DATA',
        timestamp: result.data.lastUpdated,
        data: result.data.allStations,
        byStation: result.data.byStation,
        stationsConfig: result.data.stationsConfig
      }));
    }

    // Immediately send latest camera images for all stations on connect
    const cameraLatest = getLatestCameraPayload();
    if (cameraLatest.count > 0) {
      ws.send(JSON.stringify(cameraLatest));
    }

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw);
        if (msg.action === 'GET_LATEST') {
          ws.send(JSON.stringify({
            type: 'LIVE_SENSOR_DATA',
            timestamp: latestCache.lastUpdated,
            data: latestCache.allStations,
            byStation: latestCache.byStation,
            stationsConfig: latestCache.stationsConfig
          }));
          const cameraLatest = getLatestCameraPayload();
          if (cameraLatest.count > 0) {
            ws.send(JSON.stringify(cameraLatest));
          }
        }
      } catch (e) {
        // ignore non-json messages
      }
    });

    ws.on('close', () => {
      console.log(`[WebSocket] Client disconnected. Remaining clients: ${wss.clients.size}`);
      logAppEvent({
        level: 'INFO',
        category: 'WEBSOCKET',
        action: 'WS_DISCONNECTED',
        message: 'WebSocket client disconnected',
        req,
        user: ws.user ? { id: ws.user.sub, username: ws.user.username, role: ws.user.role } : null,
        details: { remainingClients: wss.clients.size },
      });
    });

    ws.on('error', (err) => {
      console.error('[WebSocket] Client socket error:', err.message);
    });
  });

  // Fast background loop: checks every 1.5s for database changes and broadcasts immediately


  // Background loop: check database changes every 1.5 seconds
  setInterval(async () => {
    try {
      const { changed, data } = await fetchLatestSensorData();

      if (!changed) return;

      // 1. Check all six alert types and send matching emails
      try {
        await checkAndSendAlerts(data);
      } catch (alertError) {
        console.error(
          '[WebSocket] Alert processing failed:',
          alertError.message
        );
      }

      // 2. Preserve existing live broadcast
      if (wss && wss.clients.size > 0) {
        broadcast({
          type: 'LIVE_SENSOR_DATA',
          timestamp: data.lastUpdated,
          data: data.allStations,
          byStation: data.byStation,
          stationsConfig: data.stationsConfig
        });
      }

    } catch (error) {
      console.error(
        '[WebSocket] Background processing failed:',
        error.message
      );
    }
  }, 1500);

  // Initial fetch to prime cache
  fetchLatestSensorData();

  // Start watching local camera folder and broadcast new images to all WS clients
  startCameraWatcher((imageData) => {
    console.log(`[CameraWatcher] Updated ${imageData.station}: ${imageData.fileName}`);
    broadcast({
      type: 'CAMERA_IMAGE',
      station: imageData.station,
      image: imageData.image,
      fileName: imageData.fileName,
      updatedAt: imageData.updatedAt,
    });
  });
}

/**
 * Trigger immediate scan and broadcast (e.g., when a station is created or edited)
 */
async function triggerImmediateBroadcast() {
  const { data } = await fetchLatestSensorData();
  broadcast({
    type: 'LIVE_SENSOR_DATA',
    timestamp: data.lastUpdated,
    data: data.allStations,
    byStation: data.byStation,
    stationsConfig: data.stationsConfig
  });
}

module.exports = {
  initWebSocket,
  broadcast,
  triggerImmediateBroadcast
};
