const cors = require("cors");
const {
  verifyAccessToken,
  loadUserWithPermissions,
} = require("../services/tokenService");
const { logAppEvent } = require("../services/appLogger");

const DEFAULT_ALLOWED_ORIGINS = [
  "http://localhost",
  "http://localhost:80",
  "http://localhost:4200",
  "http://localhost:3000",
  "http://localhost:4141",
  "http://localhost:8080",
  "http://127.0.0.1",
  "http://127.0.0.1:4200",
  "http://127.0.0.1:8080",
  "https://lusailtems.com",
  "https://staging.lusailtems.com",
  "http://192.168.0.16:4200",
];

function getAllowedOrigins() {
  const configured = (process.env.CORS_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return new Set(configured.length > 0 ? configured : DEFAULT_ALLOWED_ORIGINS);
}

function createCorsMiddleware() {
  const allowedOrigins = getAllowedOrigins();
  return cors({
    origin: (origin, callback) => {
      // Allow same-origin / server-to-server / curl requests with no Origin header
      if (!origin || allowedOrigins.has(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
    maxAge: 600,
  });
}

function securityHeaders(req, res, next) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-XSS-Protection", "0");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()",
  );

  const forwardedProto = (req.headers["x-forwarded-proto"] || "")
    .toString()
    .split(",")[0]
    .trim()
    .toLowerCase();
  if (req.secure || forwardedProto === "https") {
    res.setHeader(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains",
    );
  }
  next();
}

function getClientIp(req) {
  const forwardedFor = req?.headers?.["x-forwarded-for"];
  if (typeof forwardedFor === "string" && forwardedFor.trim()) {
    return forwardedFor.split(",")[0].trim();
  }
  return req?.ip || req?.socket?.remoteAddress || "unknown";
}

function createRateLimiter({ windowMs, max, keyFn, message }) {
  const hits = new Map();

  // Periodic cleanup of expired buckets
  const cleanupTimer = setInterval(
    () => {
      const now = Date.now();
      for (const [key, entry] of hits.entries()) {
        if (entry.resetAt <= now) {
          hits.delete(key);
        }
      }
    },
    Math.min(windowMs, 5 * 60 * 1000),
  );
  if (typeof cleanupTimer.unref === "function") {
    cleanupTimer.unref();
  }

  return (req, res, next) => {
    const now = Date.now();
    const key = keyFn ? keyFn(req) : getClientIp(req);
    let entry = hits.get(key);

    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }

    entry.count += 1;

    const remaining = Math.max(0, max - entry.count);
    res.setHeader("X-RateLimit-Limit", String(max));
    res.setHeader("X-RateLimit-Remaining", String(remaining));
    res.setHeader("X-RateLimit-Reset", String(Math.ceil(entry.resetAt / 1000)));

    if (entry.count > max) {
      const retryAfterSec = Math.max(
        1,
        Math.ceil((entry.resetAt - now) / 1000),
      );
      res.setHeader("Retry-After", String(retryAfterSec));
      logAppEvent({
        level: "SECURITY",
        category: "AUTH",
        action: "RATE_LIMITED",
        message: message || "Rate limit exceeded",
        req,
        status: 429,
        details: { retryAfterSeconds: retryAfterSec },
      });
      return res.status(429).json({
        code: "RATE_LIMITED",
        message: message || "Too many requests. Please try again later.",
        retryAfterSeconds: retryAfterSec,
      });
    }

    next();
  };
}

// Track consecutive failed logins per IP + username
const failedLoginStore = new Map();
const LOGIN_LOCK_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_LOGINS = 8;

const loginCleanupTimer = setInterval(
  () => {
    const now = Date.now();
    for (const [key, entry] of failedLoginStore.entries()) {
      if (entry.resetAt <= now) {
        failedLoginStore.delete(key);
      }
    }
  },
  5 * 60 * 1000,
);
if (typeof loginCleanupTimer.unref === "function") {
  loginCleanupTimer.unref();
}

function getLoginAttemptKey(req, username) {
  return `${getClientIp(req)}::${String(username || "")
    .trim()
    .toLowerCase()}`;
}

function checkLoginLockout(req, username) {
  const key = getLoginAttemptKey(req, username);
  const entry = failedLoginStore.get(key);
  if (!entry) return { locked: false, retryAfterSeconds: 0 };
  if (entry.resetAt <= Date.now()) {
    failedLoginStore.delete(key);
    return { locked: false, retryAfterSeconds: 0 };
  }
  if (entry.count >= MAX_FAILED_LOGINS) {
    return {
      locked: true,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((entry.resetAt - Date.now()) / 1000),
      ),
    };
  }
  return { locked: false, retryAfterSeconds: 0 };
}

function recordFailedLogin(req, username) {
  const key = getLoginAttemptKey(req, username);
  const now = Date.now();
  let entry = failedLoginStore.get(key);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + LOGIN_LOCK_WINDOW_MS };
  }
  entry.count += 1;
  failedLoginStore.set(key, entry);
}

function clearFailedLogins(req, username) {
  failedLoginStore.delete(getLoginAttemptKey(req, username));
}

const loginRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: "Too many login attempts from this IP. Please try again later.",
});

const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: "Too many authentication requests. Please try again later.",
});

const apiRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 600,
  message: "API rate limit exceeded. Please slow down.",
});

function requireCsrfHeader(req, res, next) {
  const requestedWith = (req.get("X-Requested-With") || "").trim();
  const origin = req.get("Origin");
  const allowedOrigins = getAllowedOrigins();

  if (requestedWith === "XMLHttpRequest") {
    return next();
  }
  if (origin && allowedOrigins.has(origin)) {
    return next();
  }

  logAppEvent({
    level: "SECURITY",
    category: "AUTH",
    action: "CSRF_CHECK_FAILED",
    message: "Missing required CSRF protection header",
    req,
    status: 403,
  });

  return res.status(403).json({
    code: "CSRF_CHECK_FAILED",
    message: "Missing required CSRF protection header",
  });
}

async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) {
    logAppEvent({
      level: "SECURITY",
      category: "AUTH",
      action: "AUTH_REQUIRED",
      message: "Unauthenticated API access attempt",
      req,
      status: 401,
    });
    return res.status(401).json({
      code: "AUTH_REQUIRED",
      message: "Authentication required",
    });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({
      code: "AUTH_REQUIRED",
      message: "Authentication token is missing",
    });
  }

  try {
    const decoded = verifyAccessToken(token);
    const user = await loadUserWithPermissions(decoded.sub);
    if (!user) {
      logAppEvent({
        level: "SECURITY",
        category: "AUTH",
        action: "USER_NOT_FOUND",
        message: "Token referenced deleted user account",
        req,
        status: 401,
        details: { sub: decoded.sub },
      });
      return res.status(401).json({
        code: "USER_NOT_FOUND",
        message: "User account no longer exists",
      });
    }
    req.user = user;
    req.auth = decoded;
    next();
  } catch (err) {
    if (err.name === "TokenExpiredError") {
      return res.status(401).json({
        code: "TOKEN_EXPIRED",
        message: "Access token expired",
      });
    }
    logAppEvent({
      level: "SECURITY",
      category: "AUTH",
      action: "INVALID_TOKEN",
      message: "Invalid access token presented",
      req,
      status: 401,
    });
    return res.status(401).json({
      code: "INVALID_TOKEN",
      message: "Invalid access token",
    });
  }
}

function requirePermission(page, action) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        code: "AUTH_REQUIRED",
        message: "Authentication required",
      });
    }

    if (req.user.is_admin || req.user.role === "Admin") {
      return next();
    }

    const pagePerms = req.user.permissions?.[page];
    if (Array.isArray(pagePerms) && pagePerms.includes(action)) {
      return next();
    }

    logAppEvent({
      level: "SECURITY",
      category: "AUTH",
      action: "FORBIDDEN",
      message: `Access denied for ${page}:${action}`,
      req,
      status: 403,
    });

    return res.status(403).json({
      code: "FORBIDDEN",
      message: `Insufficient permissions (${page}: ${action})`,
    });
  };
}

function sanitizeSqlIdentifier(value, fieldName = "identifier") {
  if (typeof value !== "string") {
    const err = new Error(`Invalid ${fieldName}`);
    err.status = 400;
    throw err;
  }
  const trimmed = value.trim();
  if (!/^[a-zA-Z0-9_]{1,64}$/.test(trimmed)) {
    const err = new Error(`Invalid ${fieldName} format`);
    err.status = 400;
    throw err;
  }
  return trimmed;
}

module.exports = {
  securityHeaders,
  createCorsMiddleware,
  createRateLimiter,
  loginRateLimiter,
  authRateLimiter,
  apiRateLimiter,
  requireCsrfHeader,
  requireAuth,
  requirePermission,
  sanitizeSqlIdentifier,
  checkLoginLockout,
  recordFailedLogin,
  clearFailedLogins,
  getAllowedOrigins,
};
