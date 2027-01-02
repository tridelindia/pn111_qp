const fs = require('fs');
const path = require('path');

const IMAGE_ROOT = process.env.CAMERA_IMAGE_ROOT || '/mnt/buoys_data/camera';
const POLL_INTERVAL_MS = parseInt(process.env.CAMERA_POLL_MS || '2000', 10);
const EMIT_EVERY_N_IMAGES = parseInt(process.env.CAMERA_EMIT_EVERY || '10', 10);

// Map cameraId folders, STATION-cameraId folders, and direct station folders
const STATIONS = {
  '9L0C9E6PCAB25D0': 'M29',
  'M29-9L0C9E6PCAB25D0': 'M29',
  'M29': 'M29',
  '9L0C9E6PCADEFD7': 'M10',
  'M10-9L0C9E6PCADEFD7': 'M10',
  'M10': 'M10',
  '9L0C9E6PCA0013E': 'MX',
  'MX-9L0C9E6PCA0013E': 'MX',
  'MX': 'MX',
  '9L0C9E6PCAFB830': 'M40',
  'M40-9L0C9E6PCAFB830': 'M40',
  'M40': 'M40',
  '9L0C9E6PCAEB289': 'M22',
  'M22-9L0C9E6PCAEB289': 'M22',
  'M22': 'M22',
};

const IGNORED_DIRS = new Set(['DVRWorkDirectory', '@eaDir', '.git']);
const VALID_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png']);

const latestImages = new Map();
const knownFiles = new Set();
const stationImageCount = new Map();
let isScanning = false;
let missingRootLogged = false;

function resolveStation(folderName) {
  if (!folderName) return null;
  if (STATIONS[folderName]) return STATIONS[folderName];

  const upper = folderName.toUpperCase();
  if (STATIONS[upper]) return STATIONS[upper];

  for (const [key, station] of Object.entries(STATIONS)) {
    if (upper.endsWith(key.toUpperCase())) {
      return station;
    }
  }
  return null;
}

async function buildImageData(filePath) {
  const stat = await fs.promises.stat(filePath);
  if (!stat.isFile() || stat.size === 0) return null;

  const relativePath = path.relative(IMAGE_ROOT, filePath);
  const parts = relativePath.split(path.sep);
  if (parts.length < 2) return null;

  const station = resolveStation(parts[0]);
  if (!station) return null;

  const imagePath =
    '/images/' +
    relativePath
      .split(path.sep)
      .map(encodeURIComponent)
      .join('/');

  return {
    station,
    image: imagePath,
    fileName: path.basename(filePath),
    updatedAt: stat.mtime.toISOString(),
    modifiedTime: stat.mtimeMs,
  };
}

async function walkDirectory(dir, emitUpdate, onImageUpdate) {
  let entries;
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch (err) {
    return;
  }

  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name.startsWith('$')) {
      continue;
    }

    const fullPath = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) {
        continue;
      }
      await walkDirectory(fullPath, emitUpdate, onImageUpdate);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!VALID_EXTENSIONS.has(ext)) {
        continue;
      }

      if (knownFiles.has(fullPath)) {
        continue;
      }
      knownFiles.add(fullPath);

      try {
        const imageData = await buildImageData(fullPath);
        if (!imageData) continue;

        const current = latestImages.get(imageData.station);
        if (current && current.modifiedTime >= imageData.modifiedTime) {
          continue;
        }

        if (!emitUpdate) {
          latestImages.set(imageData.station, imageData);
          continue;
        }

        const nextCount = (stationImageCount.get(imageData.station) || 0) + 1;
        if (nextCount < EMIT_EVERY_N_IMAGES) {
          stationImageCount.set(imageData.station, nextCount);
          continue;
        }

        stationImageCount.set(imageData.station, 0);
        latestImages.set(imageData.station, imageData);

        if (typeof onImageUpdate === 'function') {
          onImageUpdate(imageData);
        }
      } catch (err) {
        console.error('[CameraWatcher] Image processing error:', err.message);
      }
    }
  }
}

async function scanCameraImages(emitUpdate = false, onImageUpdate = null) {
  if (isScanning) return;
  isScanning = true;

  try {
    if (!fs.existsSync(IMAGE_ROOT)) {
      if (!missingRootLogged) {
        console.warn(`[CameraWatcher] Camera root directory not found: ${IMAGE_ROOT}`);
        missingRootLogged = true;
      }
      return;
    }
    missingRootLogged = false;
    await walkDirectory(IMAGE_ROOT, emitUpdate, onImageUpdate);
  } finally {
    isScanning = false;
  }
}

function getLatestCameraPayload() {
  return {
    type: 'CAMERA_LATEST',
    success: true,
    count: latestImages.size,
    data: Array.from(latestImages.values()).map((item) => ({
      station: item.station,
      image: item.image,
      fileName: item.fileName,
      updatedAt: item.updatedAt,
    })),
  };
}

function getLatestStationImage(stationId) {
  if (!stationId) return null;
  return latestImages.get(stationId.toString().trim().toUpperCase()) || null;
}

function startCameraWatcher(onImageUpdate) {
  console.log(`[CameraWatcher] Scanning existing camera images in: ${IMAGE_ROOT}`);
  scanCameraImages(false, null).then(() => {
    console.log(`[CameraWatcher] Initial scan completed. Stations found: ${latestImages.size}`);
  });

  setInterval(() => {
    scanCameraImages(true, onImageUpdate);
  }, POLL_INTERVAL_MS);
}

module.exports = {
  IMAGE_ROOT,
  startCameraWatcher,
  getLatestCameraPayload,
  getLatestStationImage,
  getStationCount: () => latestImages.size,
};
