function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);
}

function formatValue(value, suffix = '') {
  if (value === undefined || value === null || value === '') {
    return 'N/A';
  }

  return `${escapeHtml(value)}${suffix}`;
}

function buildAlertEmail(alert, userName) {
  const station = escapeHtml(alert.stationId);
  const name = escapeHtml(userName || 'User');

  let title = '';
  let severity = '';
  let color = '';
  let description = '';
  let details = '';

  switch (alert.type) {

    case 'sensor_warning':
      title = 'Sensor Warning';
      severity = 'WARNING';
      color = '#d97706';
      description = 'A sensor parameter has crossed its warning threshold.';

      details = `
        ${detail('Parameter', alert.parameterName)}
        ${detail('Current Value', formatValue(alert.currentValue, ` ${alert.unit || ''}`))}
        ${detail('Warning Threshold', alert.warningThreshold)}
        ${detail('Danger Threshold', alert.dangerThreshold)}
      `;
      break;

    case 'sensor_danger':
      title = 'Sensor Danger';
      severity = 'CRITICAL';
      color = '#dc2626';
      description = 'A sensor parameter has crossed its danger threshold.';

      details = `
        ${detail('Parameter', alert.parameterName)}
        ${detail('Current Value', formatValue(alert.currentValue, ` ${alert.unit || ''}`))}
        ${detail('Warning Threshold', alert.warningThreshold)}
        ${detail('Danger Threshold', alert.dangerThreshold)}
      `;
      break;

    case 'gps_warning':
      title = 'GPS Warning';
      severity = 'WARNING';
      color = '#d97706';
      description = 'The buoy has moved beyond its warning radius.';

      details = `
        ${detail('Distance', formatValue(Number(alert.distance).toFixed(2), ' metres'))}
        ${detail('Warning Radius', formatValue(alert.warningRadius, ' metres'))}
        ${detail('Danger Radius', formatValue(alert.dangerRadius, ' metres'))}
        ${detail('Live Latitude', alert.buoyLat)}
        ${detail('Live Longitude', alert.buoyLon)}
      `;
      break;

    case 'gps_danger':
      title = 'GPS Danger';
      severity = 'CRITICAL';
      color = '#dc2626';
      description = 'The buoy has moved beyond its danger radius.';

      details = `
        ${detail('Distance', formatValue(Number(alert.distance).toFixed(2), ' metres'))}
        ${detail('Warning Radius', formatValue(alert.warningRadius, ' metres'))}
        ${detail('Danger Radius', formatValue(alert.dangerRadius, ' metres'))}
        ${detail('Live Latitude', alert.buoyLat)}
        ${detail('Live Longitude', alert.buoyLon)}
      `;
      break;

    case 'leak_detection':
      title = 'Leak Detection';
      severity = 'CRITICAL';
      color = '#dc2626';
      description = 'A leak detection event has been detected at this station.';

      details = `
        ${detail('Detection Status', 'Leak Detected')}
        ${detail('Current Value', alert.currentValue)}
      `;
      break;

    case 'intrusion_detection':
      title = 'Intrusion Detection';
      severity = 'CRITICAL';
      color = '#dc2626';
      description = 'An intrusion event has been detected at this station.';

      details = `
        ${detail('Detection Status', 'Intrusion Detected')}
        ${detail('Current Value', alert.currentValue)}
      `;
      break;

    default:
      return null;
  }

  const timestamp = escapeHtml(
    alert.timestamp || new Date().toISOString()
  );

  const html = `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
  </head>

  <body style="margin:0;padding:0;background:#f1f5f9;
               font-family:Arial,Helvetica,sans-serif;color:#1e293b;">

    <table width="100%" cellpadding="0" cellspacing="0"
           style="padding:30px 10px;background:#f1f5f9;">
      <tr>
        <td align="center">

          <table width="100%" cellpadding="0" cellspacing="0"
                 style="max-width:620px;background:#ffffff;
                        border-radius:12px;overflow:hidden;">

            <!-- HEADER -->
            <tr>
              <td style="background:#10243a;padding:25px 30px;">
                <div style="font-size:23px;font-weight:bold;color:#ffffff;">
                  TEMS
                </div>
                <div style="font-size:12px;color:#b9c9d9;
                            margin-top:5px;letter-spacing:1px;">
                  ENVIRONMENTAL MONITORING SYSTEM
                </div>
              </td>
            </tr>

            <!-- ALERT TITLE -->
            <tr>
              <td style="padding:30px 30px 15px;">

                <span style="display:inline-block;padding:7px 13px;
                             border-radius:20px;background:${color};
                             color:#ffffff;font-size:11px;
                             font-weight:bold;letter-spacing:1px;">
                  ${severity} ALERT
                </span>

                <h2 style="margin:18px 0 8px;font-size:24px;
                           color:#172b45;">
                  ${title}
                </h2>

                <p style="margin:0;color:#64748b;font-size:14px;
                          line-height:1.7;">
                  ${description}
                </p>

              </td>
            </tr>

            <!-- STATION -->
            <tr>
              <td style="padding:10px 30px 20px;">
                <table width="100%" cellpadding="0" cellspacing="0"
                       style="background:#f8fafc;border:1px solid #e2e8f0;
                              border-radius:8px;">
                  <tr>
                    <td style="padding:17px;">
                      <div style="font-size:11px;color:#64748b;
                                  text-transform:uppercase;">
                        Station
                      </div>
                      <div style="font-size:20px;font-weight:bold;
                                  color:#10243a;margin-top:6px;">
                        ${station}
                      </div>
                    </td>
                    <td align="right" style="padding:17px;">
                      <div style="font-size:11px;color:#64748b;">
                        ALERT STATUS
                      </div>
                      <div style="font-size:14px;font-weight:bold;
                                  color:${color};margin-top:6px;">
                        ${severity}
                      </div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <!-- DETAILS -->
            <tr>
              <td style="padding:0 30px 25px;">

                <h3 style="font-size:15px;color:#10243a;
                           margin:0 0 15px;">
                  Alert Details
                </h3>

                <table width="100%" cellpadding="0" cellspacing="0"
                       style="border:1px solid #e2e8f0;
                              border-radius:8px;">
                  ${details}
                </table>

              </td>
            </tr>

            <!-- ACTION -->
            <tr>
              <td style="padding:0 30px 30px;">
                <table width="100%" cellpadding="0" cellspacing="0"
                       style="background:#fff7ed;border-left:4px solid ${color};">
                  <tr>
                    <td style="padding:16px;">
                      <div style="font-size:14px;font-weight:bold;
                                  color:#9a3412;">
                        Recommended Action
                      </div>
                      <p style="font-size:13px;color:#7c2d12;
                                line-height:1.6;margin:7px 0 0;">
                        Please review the live station data and take
                        appropriate action through the TEMS monitoring
                        dashboard.
                      </p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <!-- FOOTER -->
            <tr>
              <td style="background:#10243a;padding:22px 30px;
                         text-align:center;">
                <div style="font-size:14px;font-weight:bold;color:#ffffff;">
                  TEMS Monitoring System
                </div>
                <div style="font-size:11px;color:#b9c9d9;margin-top:8px;">
                  Automated Monitoring Notification
                </div>
                <div style="font-size:11px;color:#94a3b8;margin-top:10px;">
                  ${timestamp}
                </div>
              </td>
            </tr>

          </table>

        </td>
      </tr>
    </table>

  </body>
  </html>
  `;

  return {
    subject: `[TEMS] ${title} - ${station}`,
    html
  };
}

function detail(label, value) {
  return `
    <tr>
      <td style="padding:12px 15px;border-bottom:1px solid #e2e8f0;
                 color:#64748b;font-size:13px;">
        ${escapeHtml(label)}
      </td>
      <td align="right"
          style="padding:12px 15px;border-bottom:1px solid #e2e8f0;
                 color:#172b45;font-size:13px;font-weight:bold;">
        ${value === undefined || value === null || value === ''
          ? 'N/A'
          : escapeHtml(value)}
      </td>
    </tr>
  `;
}

module.exports = { buildAlertEmail };
