
const { pool } = require('../db');
const { ConfidentialClientApplication } = require('@azure/msal-node');
const { buildAlertEmail } = require('../templates/alertEmailTemplates');
const { logAppEvent } = require('./appLogger');

// ============================================================
// 1. MICROSOFT GRAPH CONFIGURATION
// ============================================================

const msalClient = new ConfidentialClientApplication({
  auth: {
    clientId: process.env.AZURE_CLIENT_ID,
    authority: `https://login.microsoftonline.com/${process.env.AZURE_TENANT_ID}`,
    clientSecret: process.env.AZURE_CLIENT_SECRET
  }
});

// ============================================================
// 2. GET MICROSOFT GRAPH ACCESS TOKEN
// ============================================================

async function getAccessToken() {
  const result = await msalClient.acquireTokenByClientCredential({
    scopes: ['https://graph.microsoft.com/.default']
  });

  if (!result?.accessToken) {
    throw new Error('Microsoft Graph access token unavailable');
  }

  return result.accessToken;
}

// ============================================================
// 3. SEND EMAIL USING MICROSOFT GRAPH
// ============================================================

async function sendAlertEmail(to, subject, html) {
  const sender = process.env.MAIL_FROM_ADDRESS;

  if (!sender) {
    throw new Error('MAIL_FROM_ADDRESS missing in .env');
  }

  const token = await getAccessToken();

  const response = await fetch(
    `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(sender)}/sendMail`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        message: {
          subject,
          body: {
            contentType: 'HTML',
            content: html
          },
          toRecipients: [
            {
              emailAddress: { address: to }
            }
          ]
        },
        saveToSentItems: true
      })
    }
  );

  if (!response.ok) {
    const error = await response.text();
    logAppEvent({
      level: 'ERROR',
      category: 'NOTIFICATIONS',
      action: 'ALERT_EMAIL_FAILED',
      message: `Alert email failed for ${to}: ${subject}`,
      details: { to, subject, status: response.status },
    });
    throw new Error(`Graph sendMail failed (${response.status}): ${error}`);
  }

  console.log(`Email successfully sent to ${to}`);
  logAppEvent({
    level: 'INFO',
    category: 'NOTIFICATIONS',
    action: 'ALERT_EMAIL_SENT',
    message: `Alert email sent to ${to}: ${subject}`,
    details: { to, subject },
  });
}

// ============================================================
// 4. GET SUBSCRIBERS FROM tb_event_notifications
// ============================================================

async function getAlertSubscribers(stationId, subscriptionKey) {
  const result = await pool.query(
    `
      SELECT
        id,
        user_name,
        user_email
      FROM tb_event_notifications
      WHERE LOWER(TRIM(enabled)) = 'true'
        AND user_email IS NOT NULL
        AND TRIM(user_email) <> ''
        AND COALESCE(station_parameter_access, '{}'::jsonb) ? $1
        AND COALESCE(
          station_parameter_access -> $1,
          '[]'::jsonb
        ) ? $2
    `,
    [
      String(stationId).trim(),
      String(subscriptionKey).trim()
    ]
  );

  return result.rows;
}

// ============================================================
// 5. NORMALIZE SENSOR PARAMETER NAMES
// ============================================================

function normalizeParameter(value) {
  return String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function getMeasurementValue(row, parameterName) {
  const requiredName = normalizeParameter(parameterName);

  const actualKey = Object.keys(row).find(
    key => normalizeParameter(key) === requiredName
  );

  return actualKey ? row[actualKey] : undefined;
}

// ============================================================
// 6. GPS DISTANCE CALCULATION - HAVERSINE
// ============================================================

function haversineDistance(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRadians = value => value * Math.PI / 180;

  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
    Math.cos(toRadians(lat2)) *
    Math.sin(dLon / 2) ** 2;

  return 2 * R * Math.atan2(
    Math.sqrt(a),
    Math.sqrt(1 - a)
  );
}

// ============================================================
// 7. ALERT STATE - PREVENT REPEATED EMAILS
// ============================================================

const previousAlertStates = new Map();

function getAlertStateKey(alert) {
  return [
    alert.stationId,
    alert.type,
    alert.parameterName || ''
  ].join(':');
}

function isAlertActive(alert) {
  return previousAlertStates.get(getAlertStateKey(alert)) === true;
}

function setAlertActive(alert) {
  previousAlertStates.set(getAlertStateKey(alert), true);
}

function resetAlert(stationId, type, parameterName = '') {
  previousAlertStates.set(
    `${stationId}:${type}:${parameterName}`,
    false
  );
}

// ============================================================
// 8. PROCESS ALERT AND SEND EMAIL
// ============================================================

async function processAlert(alert) {
  if (isAlertActive(alert)) {
    return;
  }

  const subscribers = await getAlertSubscribers(
    alert.stationId,
    alert.subscriptionKey
  );

  if (subscribers.length === 0) {
    // console.log(
    //   `No subscribers for ${alert.stationId}: ${alert.subscriptionKey}`
    // );

    // Do not mark active here. A subscriber may be added
    // while the alert condition is still active.
    return;
  }

  let allEmailsSent = true;

  for (const user of subscribers) {
    try {
      const template = buildAlertEmail(alert, user.user_name);

      if (!template) {
        throw new Error(`Template missing for ${alert.type}`);
      }

      await sendAlertEmail(
        user.user_email,
        template.subject,
        template.html
      );

    } catch (error) {
      allEmailsSent = false;

      console.error(
        `Email failed for ${user.user_email}:`,
        error.message
      );
    }
  }

  if (allEmailsSent) {
    setAlertActive(alert);
  }
}

// ============================================================
// 9. GET SENSOR CONFIGURATION
// ============================================================

async function getSensorConfigurations() {
  const result = await pool.query(`
    SELECT
      param_name,
      unit,
      warning,
      danger
    FROM tb_sensor_config
  `);

  return result.rows;
}

// ============================================================
// 10. SENSOR WARNING AND DANGER CHECK
// ============================================================

async function checkSensorAlerts(row, stationId, sensorConfigs) {
  for (const config of sensorConfigs) {
    const parameterName = String(config.param_name || '').trim();

    if (!parameterName) continue;

    // Leak and intrusion are binary event detections.
    // They are handled by their own functions below.
    const excludedParameters = [
      'LEAKDETECTION',
      'INTRUSIONDETECTION'
    ];

    if (excludedParameters.includes(normalizeParameter(parameterName))) {
      continue;
    }

    const rawValue = getMeasurementValue(row, parameterName);

    if (rawValue === undefined || rawValue === null || rawValue === '') {
      continue;
    }

    const currentValue = Number(rawValue);
    const warning = Number(config.warning);
    const danger = Number(config.danger);

    if (
      !Number.isFinite(currentValue) ||
      !Number.isFinite(warning) ||
      !Number.isFinite(danger)
    ) {
      continue;
    }

    // Assumption: higher values indicate greater severity.
    // Parameters with lower-side thresholds need separate logic.

    let alertType = null;

    if (currentValue >= danger) {
      alertType = 'sensor_danger';
    } else if (currentValue >= warning) {
      alertType = 'sensor_warning';
    }

    if (!alertType) {
      resetAlert(stationId, 'sensor_warning', parameterName);
      resetAlert(stationId, 'sensor_danger', parameterName);
      continue;
    }

    if (alertType === 'sensor_danger') {
      resetAlert(stationId, 'sensor_warning', parameterName);
    } else {
      resetAlert(stationId, 'sensor_danger', parameterName);
    }

    await processAlert({
      type: alertType,
      stationId,
      subscriptionKey: parameterName,
      parameterName,
      currentValue,
      warningThreshold: warning,
      dangerThreshold: danger,
      unit: config.unit || '',
      timestamp: row.timestamp || row.datetime
    });
  }
}

// ============================================================
// 11. GPS WARNING AND DANGER CHECK
// ============================================================

async function checkGpsAlerts(row, stationId, stationConfig) {
  const referenceLat = Number(stationConfig.lat_dd);
  const referenceLon = Number(stationConfig.lon_dd);

  const liveLat = Number(row.lat);
  const liveLon = Number(row.lon);

  const warningRadius = Number(stationConfig.warning);
  const dangerRadius = Number(stationConfig.danger);

  if (
    !Number.isFinite(referenceLat) ||
    !Number.isFinite(referenceLon) ||
    !Number.isFinite(liveLat) ||
    !Number.isFinite(liveLon) ||
    !Number.isFinite(warningRadius) ||
    !Number.isFinite(dangerRadius) ||
    warningRadius < 0 ||
    dangerRadius <= warningRadius
  ) {
    console.warn(`Invalid GPS configuration for ${stationId}`);
    return;
  }

  const distance = haversineDistance(
    referenceLat,
    referenceLon,
    liveLat,
    liveLon
  );

  let alertType = null;

  if (distance <= warningRadius) {
    alertType = null;
  } else if (distance <= dangerRadius) {
    alertType = 'gps_warning';
  } else {
    alertType = 'gps_danger';
  }

  if (!alertType) {
    resetAlert(stationId, 'gps_warning');
    resetAlert(stationId, 'gps_danger');
    return;
  }

  if (alertType === 'gps_danger') {
    resetAlert(stationId, 'gps_warning');
  } else {
    resetAlert(stationId, 'gps_danger');
  }

  await processAlert({
    type: alertType,
    stationId,
    subscriptionKey: alertType,
    distance,
    warningRadius,
    dangerRadius,
    buoyLat: liveLat,
    buoyLon: liveLon,
    stationLat: referenceLat,
    stationLon: referenceLon,
    timestamp: row.timestamp || row.datetime
  });
}

// ============================================================
// 12. LEAK DETECTION CHECK
// ============================================================

async function checkLeakDetection(row, stationId) {
  if (Number(row.leak_detection) === 1) {
    await processAlert({
      type: 'leak_detection',
      stationId,
      subscriptionKey: 'leak_detection',
      currentValue: row.leak_detection,
      timestamp: row.timestamp || row.datetime
    });
  } else {
    resetAlert(stationId, 'leak_detection');
  }
}

// ============================================================
// 13. INTRUSION DETECTION CHECK
// ============================================================

async function checkIntrusionDetection(row, stationId) {
  if (Number(row.intrusion_detection) === 1) {
    await processAlert({
      type: 'intrusion_detection',
      stationId,
      subscriptionKey: 'intrusion_detection',
      currentValue: row.intrusion_detection,
      timestamp: row.timestamp || row.datetime
    });
  } else {
    resetAlert(stationId, 'intrusion_detection');
  }
}

// ============================================================
// 14. MAIN FUNCTION - CALLED FROM WEBSOCKET
// ============================================================

async function checkAndSendAlerts(data) {
  try {
    const sensorConfigs = await getSensorConfigurations();

    const allStations = data.allStations || [];
    const stationsConfig = data.stationsConfig || [];

    for (const row of allStations) {
      const stationId = String(row.station_id || '').trim();

      if (!stationId) continue;

      // Match station using station_id, not numeric database id.
      const stationConfig = stationsConfig.find(station =>
        String(station.station_id || '').trim().toLowerCase() ===
        stationId.toLowerCase()
      );

      if (!stationConfig) {
        console.warn(`Station configuration not found: ${stationId}`);
        continue;
      }

      console.log(`Checking alerts for station: ${stationId}`);

      await checkSensorAlerts(row, stationId, sensorConfigs);
      await checkGpsAlerts(row, stationId, stationConfig);
      await checkLeakDetection(row, stationId);
      await checkIntrusionDetection(row, stationId);
    }

  } catch (error) {
    console.error('Alert processing error:', error);
  }
}

// ============================================================
// 15. EXPORT
// ============================================================

module.exports = {
  checkAndSendAlerts
};
