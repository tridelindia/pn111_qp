const fs = require('fs');
const path = require('path');

const LOG_DIR = process.env.LOG_DIR
  ? path.resolve(process.env.LOG_DIR)
  : path.join(__dirname, '..', 'logs');
const LOG_FILENAME = process.env.APP_LOG_FILENAME || 'application.log';
const APP_LOG_PATH = path.join(LOG_DIR, LOG_FILENAME);

const MAX_LOG_BYTES = parseInt(
  process.env.APP_LOG_MAX_BYTES || String(10 * 1024 * 1024),
  10
); // 10 MB default
const MAX_ROTATED_FILES = parseInt(
  process.env.APP_LOG_MAX_FILES || '10',
  10
);

const SENSITIVE_KEY_REGEX =
  /^(password|newpassword|confirmpassword|token|accesstoken|refreshtoken|resettoken|otp|secret|authorization|cookie)$/i;

let dirReady = false;
let writeQueue = Promise.resolve();

function ensureLogDir() {
  if (dirReady) return;
  fs.mkdirSync(LOG_DIR, { recursive: true });
  dirReady = true;
}

function sanitizeDetails(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (depth > 4) return '[Truncated]';
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => sanitizeDetails(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY_REGEX.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeDetails(v, depth + 1);
      }
    }
    return out;
  }
  if (typeof value === 'string' && value.length > 500) {
    return value.slice(0, 500) + '...';
  }
  return value;
}

function getClientIp(req) {
  if (!req) return 'system';
  const forwarded = req.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function formatActor(req, explicitUser) {
  const actor = explicitUser || req?.user;
  if (!actor) return 'anonymous';
  const uname = actor.username || actor.name || 'unknown';
  const parts = [];
  if (actor.id !== undefined && actor.id !== null) parts.push(`id:${actor.id}`);
  if (actor.role) parts.push(`role:${actor.role}`);
  return parts.length > 0 ? `${uname} (${parts.join(', ')})` : uname;
}

async function rotateIfNeeded() {
  try {
    const stat = await fs.promises.stat(APP_LOG_PATH);
    if (stat.size < MAX_LOG_BYTES) return;

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const ext = path.extname(LOG_FILENAME) || '.log';
    const base = path.basename(LOG_FILENAME, ext);
    const rotatedPath = path.join(LOG_DIR, `${base}.${stamp}${ext}`);
    await fs.promises.rename(APP_LOG_PATH, rotatedPath);

    // Prune oldest rotated logs beyond MAX_ROTATED_FILES
    const files = await fs.promises.readdir(LOG_DIR);
    const rotated = files
      .filter((f) => f.startsWith(`${base}.`) && f.endsWith(ext) && f !== LOG_FILENAME)
      .sort()
      .reverse();

    for (const oldFile of rotated.slice(MAX_ROTATED_FILES)) {
      await fs.promises.unlink(path.join(LOG_DIR, oldFile)).catch(() => {});
    }
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error('[AppLogger] Rotation error:', err.message);
    }
  }
}

function formatLogLine({
  timestamp,
  level,
  category,
  action,
  actor,
  ip,
  method,
  route,
  status,
  message,
  details,
}) {
  const lvl = String(level || 'INFO').toUpperCase().padEnd(8, ' ');
  const cat = String(category || 'APP').toUpperCase().padEnd(16, ' ');
  const act = String(action || 'EVENT').toUpperCase().padEnd(30, ' ');
  const segments = [
    timestamp,
    lvl,
    cat,
    act,
    `user=${actor}`,
    `ip=${ip}`,
  ];

  if (method || route) {
    segments.push(`endpoint=${method || ''} ${route || ''}`.trim());
  }
  if (status !== undefined && status !== null) {
    segments.push(`status=${status}`);
  }
  if (message) {
    segments.push(String(message).replace(/[\r\n]+/g, ' '));
  }
  if (details && Object.keys(details).length > 0) {
    segments.push(JSON.stringify(sanitizeDetails(details)));
  }

  return segments.join(' | ') + '\n';
}

/**
 * Append a structured event to api/logs/application.log.
 * Never throws so logging never breaks request execution.
 */
function logAppEvent({
  level = 'INFO',
  category = 'APP',
  action = 'EVENT',
  message = '',
  req = null,
  user = null,
  status = null,
  details = null,
} = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    category,
    action,
    actor: formatActor(req, user),
    ip: getClientIp(req),
    method: req?.method || null,
    route: req?.originalUrl || req?.url || null,
    status,
    message,
    details: details && typeof details === 'object' ? details : details ? { info: details } : null,
  };

  const line = formatLogLine(entry);

  writeQueue = writeQueue
    .then(async () => {
      ensureLogDir();
      await rotateIfNeeded();
      await fs.promises.appendFile(APP_LOG_PATH, line, 'utf8');
    })
    .catch((err) => {
      console.error('[AppLogger] Failed to write log:', err.message);
    });

  return writeQueue;
}

async function readRecentAppLogs({ lines = 200, category = '', level = '', search = '' } = {}) {
  try {
    ensureLogDir();
    const content = await fs.promises.readFile(APP_LOG_PATH, 'utf8');
    let rows = content.split('\n').filter((l) => l.trim() !== '');

    if (category) {
      const catUpper = `| ${category.trim().toUpperCase()}`;
      rows = rows.filter((l) => l.toUpperCase().includes(catUpper));
    }
    if (level) {
      const lvlUpper = `| ${level.trim().toUpperCase()}`;
      rows = rows.filter((l) => l.toUpperCase().includes(lvlUpper));
    }
    if (search) {
      const q = search.trim().toLowerCase();
      rows = rows.filter((l) => l.toLowerCase().includes(q));
    }

    const limit = Math.min(Math.max(parseInt(lines, 10) || 200, 1), 5000);
    return rows.slice(-limit).reverse();
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

async function flushLogs() {
  await writeQueue;
}

module.exports = {
  APP_LOG_PATH,
  LOG_DIR,
  logAppEvent,
  readRecentAppLogs,
  flushLogs,
};
