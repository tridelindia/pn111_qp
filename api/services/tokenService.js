const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { pool } = require('../db');

const REFRESH_COOKIE_NAME = 'qp_refresh_token';
const REFRESH_COOKIE_PATH = '/api/auth';

const parsePositiveInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

// Default: 15 minutes for access token, 12 hours (43200s) hard cap for refresh token
const ACCESS_TOKEN_TTL_SECONDS = parsePositiveInt(
  process.env.JWT_ACCESS_TTL_SECONDS,
  15 * 60
);
const REFRESH_TOKEN_TTL_SECONDS = parsePositiveInt(
  process.env.JWT_REFRESH_TTL_SECONDS,
  12 * 60 * 60
);

const PLACEHOLDER_SECRETS = new Set([
  '',
  'your_secret_key_here',
  'changeme',
  'secret',
  'default',
]);

function resolveSecrets() {
  const envAccess = (process.env.JWT_ACCESS_SECRET || '').trim();
  const envRefresh = (process.env.JWT_REFRESH_SECRET || '').trim();
  const envLegacy = (process.env.SECRET_KEY || '').trim();

  if (
    envAccess &&
    envRefresh &&
    !PLACEHOLDER_SECRETS.has(envAccess) &&
    !PLACEHOLDER_SECRETS.has(envRefresh)
  ) {
    return { accessSecret: envAccess, refreshSecret: envRefresh };
  }

  if (envLegacy && !PLACEHOLDER_SECRETS.has(envLegacy)) {
    console.warn(
      '[SECURITY] JWT_ACCESS_SECRET / JWT_REFRESH_SECRET not explicitly set; deriving distinct keys from SECRET_KEY.'
    );
    return {
      accessSecret: crypto
        .createHmac('sha256', envLegacy)
        .update('qp-access-token-v1')
        .digest('hex'),
      refreshSecret: crypto
        .createHmac('sha256', envLegacy)
        .update('qp-refresh-token-v1')
        .digest('hex'),
    };
  }

  console.warn(
    '[SECURITY WARNING] Strong JWT secrets are not configured in .env! Generating ephemeral random secrets for this process. Set JWT_ACCESS_SECRET and JWT_REFRESH_SECRET in .env for persistent sessions across restarts.'
  );
  return {
    accessSecret: crypto.randomBytes(64).toString('hex'),
    refreshSecret: crypto.randomBytes(64).toString('hex'),
  };
}

const { accessSecret: JWT_ACCESS_SECRET, refreshSecret: JWT_REFRESH_SECRET } =
  resolveSecrets();

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function timingSafeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

function parseCookies(req) {
  const header = req?.headers?.cookie;
  const cookies = {};
  if (!header) return cookies;

  for (const part of header.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const val = part.slice(eqIndex + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

function shouldUseSecureCookie(req) {
  const setting = (process.env.COOKIE_SECURE || 'auto').trim().toLowerCase();
  if (setting === 'true') return true;
  if (setting === 'false') return false;

  const forwardedProto = (req?.headers?.['x-forwarded-proto'] || '')
    .toString()
    .split(',')[0]
    .trim()
    .toLowerCase();
  return Boolean(req?.secure || forwardedProto === 'https');
}

function setRefreshCookie(res, req, refreshToken, maxAgeMs) {
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure: shouldUseSecureCookie(req),
    sameSite: 'lax',
    path: REFRESH_COOKIE_PATH,
    maxAge: Math.max(0, maxAgeMs),
  });
}

function clearRefreshCookie(res, req) {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: shouldUseSecureCookie(req),
    sameSite: 'lax',
    path: REFRESH_COOKIE_PATH,
  });
}

async function ensureAuthTables() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.tb_refresh_tokens (
      id SERIAL PRIMARY KEY,
      token_id VARCHAR(64) UNIQUE NOT NULL,
      family_id VARCHAR(64) NOT NULL,
      user_id INTEGER NOT NULL REFERENCES public.tb_users(id) ON DELETE CASCADE,
      token_hash VARCHAR(128) NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ NULL,
      replaced_by VARCHAR(64) NULL,
      user_agent TEXT NULL,
      ip_address VARCHAR(64) NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_tb_refresh_tokens_user_id
      ON public.tb_refresh_tokens(user_id);
    CREATE INDEX IF NOT EXISTS idx_tb_refresh_tokens_family_id
      ON public.tb_refresh_tokens(family_id);
    CREATE INDEX IF NOT EXISTS idx_tb_refresh_tokens_expires_at
      ON public.tb_refresh_tokens(expires_at);

    CREATE TABLE IF NOT EXISTS public.tb_password_resets (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES public.tb_users(id) ON DELETE CASCADE,
      otp_hash VARCHAR(128) NOT NULL,
      reset_token_hash VARCHAR(128) NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_tb_password_resets_user_id
      ON public.tb_password_resets(user_id);
  `);
}

function signAccessToken(user, ttlSeconds = ACCESS_TOKEN_TTL_SECONDS) {
  return jwt.sign(
    {
      sub: user.id,
      username: user.username,
      role: user.role,
      is_admin: Boolean(user.is_admin),
      type: 'access',
    },
    JWT_ACCESS_SECRET,
    {
      algorithm: 'HS256',
      expiresIn: ttlSeconds,
      jwtid: crypto.randomUUID(),
    }
  );
}

function signRefreshToken(userId, tokenId, familyId, sessionExpiresAtMs) {
  const remainingSeconds = Math.max(
    1,
    Math.floor((sessionExpiresAtMs - Date.now()) / 1000)
  );
  return jwt.sign(
    {
      sub: userId,
      jti: tokenId,
      familyId,
      sessionExp: Math.floor(sessionExpiresAtMs / 1000),
      type: 'refresh',
    },
    JWT_REFRESH_SECRET,
    {
      algorithm: 'HS256',
      expiresIn: remainingSeconds,
    }
  );
}

function verifyAccessToken(token) {
  const decoded = jwt.verify(token, JWT_ACCESS_SECRET, {
    algorithms: ['HS256'],
  });
  if (!decoded || decoded.type !== 'access' || !decoded.sub) {
    throw new Error('Invalid access token payload');
  }
  return decoded;
}

function getClientMeta(req) {
  const forwardedFor = req?.headers?.['x-forwarded-for'];
  const ip =
    (typeof forwardedFor === 'string' && forwardedFor.split(',')[0].trim()) ||
    req?.ip ||
    req?.socket?.remoteAddress ||
    'unknown';
  const userAgent = (req?.headers?.['user-agent'] || '').toString().slice(0, 512);
  return { ip: String(ip).slice(0, 64), userAgent };
}

async function pruneExpiredTokens() {
  try {
    await pool.query(
      `DELETE FROM public.tb_refresh_tokens WHERE expires_at < NOW() - INTERVAL '1 day'`
    );
  } catch (err) {
    console.warn('[TokenService] Cleanup warning:', err.message);
  }
}

async function issueSessionTokens(user, req) {
  const nowMs = Date.now();
  const refreshTtlMs = REFRESH_TOKEN_TTL_SECONDS * 1000;
  const sessionExpiresAtMs = nowMs + refreshTtlMs;
  const accessTtlSeconds = Math.min(
    ACCESS_TOKEN_TTL_SECONDS,
    REFRESH_TOKEN_TTL_SECONDS
  );

  const familyId = crypto.randomUUID();
  const refreshJti = crypto.randomUUID();
  const accessToken = signAccessToken(user, accessTtlSeconds);
  const refreshToken = signRefreshToken(
    user.id,
    refreshJti,
    familyId,
    sessionExpiresAtMs
  );
  const { ip, userAgent } = getClientMeta(req);

  await pool.query(
    `INSERT INTO public.tb_refresh_tokens
      (token_id, family_id, user_id, token_hash, expires_at, user_agent, ip_address)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      refreshJti,
      familyId,
      user.id,
      hashToken(refreshToken),
      new Date(sessionExpiresAtMs),
      userAgent,
      ip,
    ]
  );

  // Opportunistic cleanup
  pruneExpiredTokens();

  return {
    accessToken,
    refreshToken,
    expiresIn: accessTtlSeconds,
    accessTokenExpiresAt: nowMs + accessTtlSeconds * 1000,
    sessionExpiresAt: sessionExpiresAtMs,
    refreshMaxAgeMs: refreshTtlMs,
  };
}

async function loadUserWithPermissions(userId, client = pool) {
  const userResult = await client.query(
    `SELECT u.id, u.name, u.username, u.email, u.role, u.designation, u.avatar, u.is_admin,
            r.permissions
     FROM public.tb_users u
     LEFT JOIN public.tb_roles r ON r.name = u.role
     WHERE u.id = $1`,
    [userId]
  );
  if (userResult.rows.length === 0) return null;
  const row = userResult.rows[0];
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    username: row.username,
    role: row.role,
    designation: row.designation,
    avatar: row.avatar,
    is_admin: Boolean(row.is_admin),
    permissions:
      row.permissions && typeof row.permissions === 'object'
        ? row.permissions
        : {},
  };
}

function createAuthError(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

async function rotateRefreshToken(rawRefreshToken, req) {
  if (!rawRefreshToken) {
    throw createAuthError(401, 'REFRESH_TOKEN_MISSING', 'Refresh token is missing');
  }

  let decoded;
  try {
    decoded = jwt.verify(rawRefreshToken, JWT_REFRESH_SECRET, {
      algorithms: ['HS256'],
    });
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      throw createAuthError(
        401,
        'REFRESH_TOKEN_EXPIRED',
        'Session expired after 12 hours. Please log in again.'
      );
    }
    throw createAuthError(401, 'REFRESH_TOKEN_INVALID', 'Invalid refresh token');
  }

  if (
    !decoded ||
    decoded.type !== 'refresh' ||
    !decoded.jti ||
    !decoded.familyId ||
    !decoded.sub
  ) {
    throw createAuthError(401, 'REFRESH_TOKEN_INVALID', 'Malformed refresh token');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const tokenRes = await client.query(
      `SELECT * FROM public.tb_refresh_tokens WHERE token_id = $1 FOR UPDATE`,
      [decoded.jti]
    );

    if (tokenRes.rows.length === 0) {
      await client.query('ROLLBACK');
      throw createAuthError(401, 'REFRESH_TOKEN_INVALID', 'Refresh session not found');
    }

    const record = tokenRes.rows[0];

    // Reuse detection: if token was already rotated/revoked, revoke the entire family
    if (record.revoked_at !== null) {
      await client.query(
        `UPDATE public.tb_refresh_tokens
         SET revoked_at = NOW()
         WHERE family_id = $1 AND revoked_at IS NULL`,
        [record.family_id]
      );
      await client.query('COMMIT');
      throw createAuthError(
        401,
        'REFRESH_TOKEN_REUSED',
        'Session revoked due to token reuse. Please log in again.'
      );
    }

    if (!timingSafeEqualHex(hashToken(rawRefreshToken), record.token_hash)) {
      await client.query(
        `UPDATE public.tb_refresh_tokens
         SET revoked_at = NOW()
         WHERE family_id = $1 AND revoked_at IS NULL`,
        [record.family_id]
      );
      await client.query('COMMIT');
      throw createAuthError(401, 'REFRESH_TOKEN_INVALID', 'Invalid refresh token');
    }

    const expiresAtMs = new Date(record.expires_at).getTime();
    const nowMs = Date.now();
    if (!Number.isFinite(expiresAtMs) || expiresAtMs <= nowMs) {
      await client.query(
        `UPDATE public.tb_refresh_tokens
         SET revoked_at = NOW()
         WHERE family_id = $1 AND revoked_at IS NULL`,
        [record.family_id]
      );
      await client.query('COMMIT');
      throw createAuthError(
        401,
        'REFRESH_TOKEN_EXPIRED',
        'Session expired after 12 hours. Please log in again.'
      );
    }

    const user = await loadUserWithPermissions(record.user_id, client);
    if (!user) {
      await client.query(
        `UPDATE public.tb_refresh_tokens
         SET revoked_at = NOW()
         WHERE family_id = $1 AND revoked_at IS NULL`,
        [record.family_id]
      );
      await client.query('COMMIT');
      throw createAuthError(401, 'USER_NOT_FOUND', 'Account no longer exists');
    }

    const remainingMs = expiresAtMs - nowMs;
    const remainingSeconds = Math.floor(remainingMs / 1000);
    if (remainingSeconds <= 0) {
      await client.query(
        `UPDATE public.tb_refresh_tokens
         SET revoked_at = NOW()
         WHERE family_id = $1 AND revoked_at IS NULL`,
        [record.family_id]
      );
      await client.query('COMMIT');
      throw createAuthError(
        401,
        'REFRESH_TOKEN_EXPIRED',
        'Session expired after 12 hours. Please log in again.'
      );
    }

    const newRefreshJti = crypto.randomUUID();
    const accessTtlSeconds = Math.min(ACCESS_TOKEN_TTL_SECONDS, remainingSeconds);
    const accessToken = signAccessToken(user, accessTtlSeconds);
    const newRefreshToken = signRefreshToken(
      user.id,
      newRefreshJti,
      record.family_id,
      expiresAtMs
    );
    const { ip, userAgent } = getClientMeta(req);

    // Revoke current token and store replacement with the SAME 12h absolute expires_at
    await client.query(
      `UPDATE public.tb_refresh_tokens
       SET revoked_at = NOW(), replaced_by = $2
       WHERE token_id = $1`,
      [record.token_id, newRefreshJti]
    );

    await client.query(
      `INSERT INTO public.tb_refresh_tokens
        (token_id, family_id, user_id, token_hash, expires_at, user_agent, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        newRefreshJti,
        record.family_id,
        user.id,
        hashToken(newRefreshToken),
        new Date(expiresAtMs),
        userAgent,
        ip,
      ]
    );

    await client.query('COMMIT');

    return {
      user,
      accessToken,
      refreshToken: newRefreshToken,
      expiresIn: accessTtlSeconds,
      accessTokenExpiresAt: nowMs + accessTtlSeconds * 1000,
      sessionExpiresAt: expiresAtMs,
      refreshMaxAgeMs: remainingMs,
    };
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback errors after commit
    }
    throw err;
  } finally {
    client.release();
  }
}

async function revokeRefreshFamilyByToken(rawRefreshToken) {
  if (!rawRefreshToken) return null;
  try {
    const decoded = jwt.verify(rawRefreshToken, JWT_REFRESH_SECRET, {
      algorithms: ['HS256'],
      ignoreExpiration: true,
    });
    if (decoded?.familyId) {
      await pool.query(
        `UPDATE public.tb_refresh_tokens
         SET revoked_at = NOW()
         WHERE family_id = $1 AND revoked_at IS NULL`,
        [decoded.familyId]
      );
      return { userId: decoded.sub || null, familyId: decoded.familyId };
    }
  } catch {
    // Fallback to hash lookup if signature failed or malformed
  }

  const res = await pool.query(
    `UPDATE public.tb_refresh_tokens
     SET revoked_at = NOW()
     WHERE token_hash = $1 AND revoked_at IS NULL
     RETURNING user_id, family_id`,
    [hashToken(rawRefreshToken)]
  );
  if (res.rows.length > 0) {
    return { userId: res.rows[0].user_id, familyId: res.rows[0].family_id };
  }
  return null;
}

async function revokeAllUserSessions(userId) {
  await pool.query(
    `UPDATE public.tb_refresh_tokens
     SET revoked_at = NOW()
     WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId]
  );
}

module.exports = {
  REFRESH_COOKIE_NAME,
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_TOKEN_TTL_SECONDS,
  ensureAuthTables,
  hashToken,
  timingSafeEqualHex,
  parseCookies,
  setRefreshCookie,
  clearRefreshCookie,
  issueSessionTokens,
  rotateRefreshToken,
  revokeRefreshFamilyByToken,
  revokeAllUserSessions,
  verifyAccessToken,
  loadUserWithPermissions,
};
