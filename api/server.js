require("dotenv").config();
require("dotenv").config();
const express = require("express");
const http = require("http");
const { connectDB, pool } = require("./db");
const userRouter = require("./router");
const {
  IMAGE_ROOT,
  getLatestCameraPayload,
  getLatestStationImage,
  getStationCount,
} = require("./cameraWatcher");
const { ensureAuthTables } = require("./services/tokenService");
const { logAppEvent, APP_LOG_PATH } = require("./services/appLogger");
const {
  securityHeaders,
  createCorsMiddleware,
  apiRateLimiter,
  requireAuth,
} = require("./middleware/security");
const { initWebSocket } = require("./websocket");

const app = express();
const PORT = process.env.PORT || 3000;

app.disable("x-powered-by");
app.set("trust proxy", 1);

app.use(securityHeaders);
app.use(createCorsMiddleware());
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "52428800", extended: true }));

connectDB().then(() => {
  logAppEvent({
    level: "INFO",
    category: "SYSTEM",
    action: "DB_CONNECTED",
    message: "Database connection initialized",
  });
  ensureAuthTables().catch((err) => {
    console.error("[Security] Failed to ensure auth tables:", err.message);
    logAppEvent({
      level: "ERROR",
      category: "SYSTEM",
      action: "AUTH_TABLES_INIT_FAILED",
      message: err.message,
    });
  });
});

// Public container healthcheck
app.get("/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    res.status(200).json({ status: "ok" });
  } catch (err) {
    res.status(500).json({ status: "error" });
  }
});

// Camera static images (with safe static options)
app.use(
  "/images",
  express.static(IMAGE_ROOT, {
    dotfiles: "ignore",
    index: false,
  }),
);

// Protected camera endpoints
app.get("/api/camera/health", requireAuth, (req, res) => {
  res.json({
    status: "running",
    stations: getStationCount(),
  });
});

app.get("/api/camera/latest", requireAuth, (req, res) => {
  res.json(getLatestCameraPayload());
});

app.get("/api/camera/latest/:station", requireAuth, (req, res) => {
  const image = getLatestStationImage(req.params.station);
  if (!image) {
    return res.status(404).json({
      success: false,
      message: "No image found for this station",
    });
  }
  res.json({
    success: true,
    data: {
      station: image.station,
      image: image.image,
      fileName: image.fileName,
      updatedAt: image.updatedAt,
    },
  });
});

app.use("/api", apiRateLimiter, userRouter);

// Global error fallback (avoid leaking stack traces)
app.use((err, req, res, next) => {
  console.error("[Server Error]", err);
  logAppEvent({
    level: "ERROR",
    category: "HTTP_ERROR",
    action: "UNHANDLED_SERVER_ERROR",
    message: err.message,
    req,
    status: err.status || 500,
  });
  res.status(err.status || 500).json({
    message:
      err.status && err.status < 500 ? err.message : "Internal server error",
  });
});

const server = http.createServer(app);
initWebSocket(server);

server.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
  logAppEvent({
    level: "INFO",
    category: "SYSTEM",
    action: "SERVER_STARTED",
    message: `Backend server started on port ${PORT}`,
    details: { logFile: APP_LOG_PATH },
  });
});
