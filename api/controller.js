const bcrypt = require("bcrypt");
const crypto = require("crypto");
const { pool } = require("./db");
const moment = require("moment/moment");
const { sendEmail } = require("./services/msMailService");
const {
  parseCookies,
  setRefreshCookie,
  clearRefreshCookie,
  issueSessionTokens,
  rotateRefreshToken,
  revokeRefreshFamilyByToken,
  revokeAllUserSessions,
  loadUserWithPermissions,
  hashToken,
  timingSafeEqualHex,
} = require("./services/tokenService");
const { logAppEvent } = require("./services/appLogger");
const {
  sanitizeSqlIdentifier,
  checkLoginLockout,
  recordFailedLogin,
  clearFailedLogins,
} = require("./middleware/security");
require("dotenv").config();

const BCRYPT_ROUNDS = 12;
const PASSWORD_POLICY_REGEX = /^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,64}$/;
const SAFE_USER_COLUMNS =
  "id, name, username, email, role, designation, avatar, created, is_admin";

const getStationConfig = async (req, res) => {
  console.log("Received request to getStationConfig");

  try {
    const result = await pool.query(
      "SELECT * FROM tb_stations_config ORDER BY id ASC",
    );
    console.log("Query successful:", result.rows);
    res.json(result.rows);
  } catch (err) {
    console.error("Error fetching StationConfig data:", err.message);
    res.status(500).json({ error: err.message });
  }
};

const getAllSensorData = async (req, res) => {
  try {
    // Step 1: Get all table names matching the pattern
    const tablesResult = await pool.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name LIKE 'tb_buoy_%_measurements'
    `);

    const tables = tablesResult.rows.map((row) => row.table_name);

    let allData = [];

    // Step 2: For each table, fetch the data
    for (const tableName of tables) {
      try {
        const stationIdMatch = tableName.match(/^tb_buoy_(.*?)_measurements$/);
        const stationId = stationIdMatch ? stationIdMatch[1].toUpperCase() : null;

        if (!stationId) continue;

        const result = await pool.query(
          `SELECT *, COALESCE(station_id, '${stationId}') as station_id FROM ${tableName} ORDER BY id DESC LIMIT 1`,
        );

        if (result.rows.length > 0) {
          allData.push(result.rows[0]);
        }
      } catch (tableError) {
        console.warn(`Skipping table ${tableName}: ${tableError.message}`);
      }
    }

    res.json(allData);
  } catch (err) {
    console.error("Error fetching all sensor data:", err.message);
    res.status(500).json({ error: "Failed to fetch data" });
  }
};

const getAllSensorDatabyStation = async (req, res) => {
  try {
    const stationId = sanitizeSqlIdentifier(req.params.stationId, "stationId");
    const tableName = `tb_buoy_${stationId}_measurements`;

    const result = await pool.query(
      `SELECT * FROM ${tableName} ORDER BY id ASC`,
    );
    res.json(result.rows.reverse());
  } catch (error) {
    console.error("Error fetching sensor data:", error.message);
    res.status(error.status || 500).json({ error: error.message });
  }
};

const getSensorDataByDate = async (req, res) => {
  const { fromDate, toDate, station_id } = req.query;
  try {
    const safeStationId = sanitizeSqlIdentifier(station_id, "station_id");
    const result = await pool.query(
      `SELECT * FROM tb_buoy_${safeStationId}_measurements
         WHERE timestamp BETWEEN $1 AND $2 ORDER BY id ASC`,
      [fromDate, toDate],
    );

    res.json(result.rows.reverse());
  } catch (error) {
    console.error("Error fetching getSensorDataByDate data:", error.message);
    res.status(error.status || 500).json({ error: error.message });
  }
};

// In your Express controller
const getSensorDataByStationAndDate = async (req, res) => {
  const { stationId, fromDate, toDate } = req.query;

  if (!stationId || !fromDate || !toDate) {
    return res.status(400).json({ error: "Missing required parameters" });
  }

  try {
    const safeStationId = sanitizeSqlIdentifier(stationId, "stationId");
    const tableName = `tb_buoy_${safeStationId}_measurements`;
    const result = await pool.query(
      `SELECT * FROM ${tableName} WHERE timestamp BETWEEN $1 AND $2 ORDER BY id ASC`,
      [fromDate, toDate],
    );

    if (result.rows.length > 0) {
      res.json(result.rows.reverse());
    } else {
      // No data in the given timestamp range - fetch the last received row
      const lastRow = await pool.query(
        `SELECT * FROM ${tableName} ORDER BY id DESC LIMIT 1`,
      );
      res.json(lastRow.rows);
    }
  } catch (error) {
    console.error("Error fetching combined data:", error.message);
    res.status(error.status || 500).json({ error: error.message });
  }
};

const getSensorDataByMultipleStationsAndDate = async (req, res) => {
  const { stationIds, fromDate, toDate } = req.query;

  if (!stationIds || !fromDate || !toDate) {
    return res.status(400).json({ error: "Missing required parameters" });
  }

  const stationIdArray = stationIds.split(",").map((s) => s.trim()).filter(Boolean);
  let allResults = [];

  try {
    for (const rawStationId of stationIdArray) {
      const stationId = sanitizeSqlIdentifier(rawStationId, "stationId");
      const tableName = `tb_buoy_${stationId}_measurements`;

      try {
        const result = await pool.query(
          `SELECT * FROM ${tableName} WHERE timestamp BETWEEN $1 AND $2 ORDER BY id ASC`,
          [fromDate, toDate],
        );

        // Add station_id to each row for identification
        const rowsWithStationId = result.rows.map((row) => ({
          ...row,
          station_id: stationId,
        }));

        allResults = allResults.concat(rowsWithStationId);
      } catch (tableError) {
        console.error(
          `Error fetching data from table ${tableName}:`,
          tableError.message,
        );
        // Continue with other tables even if one fails
      }
    }

    // Sort all results by timestamp
    allResults.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
    res.json(allResults.reverse());
  } catch (error) {
    console.error("Error fetching data from multiple stations:", error.message);
    res.status(error.status || 500).json({ error: error.message });
  }
};

const getMetrologicalData = async (req, res) => {
  console.log("Received request to getMetrologicalData");

  try {
    const result = await pool.query("SELECT * FROM tb_metrological_params_01");
    console.log("Query successful:", result.rows);
    res.json(result.rows);
  } catch (error) {
    console.error("Error fetching MetrologicalData data:", error.message);
    res.status(500).json({ error: error.message });
  }
};

const getHomeConfig = async (req, res) => {
  console.log("Received request to getHomeConfig");

  try {
    const result = await pool.query(
      "SELECT * FROM tb_home_config ORDER BY id ASC",
    );
    console.log("Query successful:", result.rows);
    res.json(result.rows);
  } catch (error) {
    console.error("Error fetching HomeConfig data:", error.message);
  }
};

const UpdateHomeConfig = async (req, res) => {
  const { station_id, param1, param2, param3, param4, param5 } = req.body;

  try {
    const result = await pool.query(
      `UPDATE public.tb_home_config
       SET param1 = $1, param2 = $2, param3 = $3, param4 = $4, param5 = $5
       WHERE station_id = $6`,
      [param1, param2, param3, param4, param5, station_id],
    );

    res.status(200).json({ message: "Update successful" });
    logAppEvent({
      level: "INFO",
      category: "SENSOR_CONFIG",
      action: "HOME_CONFIG_UPDATED",
      message: `Home display parameters updated for station ${station_id}`,
      req,
      status: 200,
      details: { station_id, param1, param2, param3, param4, param5 },
    });
  } catch (err) {
    console.error("Update error:", err);
    res.status(500).json({ error: "Update failed" });
  }
};

const addStation = async (req, res) => {
  const tableSchemas = {
    adcp: `
          id SERIAL PRIMARY KEY,
          current_dir TEXT,
          current_speed TEXT,
          timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        `,
    meteorology: `
          id SERIAL PRIMARY KEY,
            wind_speed TEXT,
            wind_direction TEXT,
            wind_gust TEXT,
            tempereture TEXT,
            rh TEXT,
            bp TEXT,
            radiation TEXT,
          timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        `,
    water_quality: `
          id SERIAL PRIMARY KEY,
            timestamp TIMESTAMPTZ,
            Turbidity TEXT,
            tempereture TEXT,
            pH TEXT,
            conductivity TEXT,
            dissolved_oxygen TEXT,
            salinity TEXT,
            chlorophyll TEXT,
            phycoerythrin TEXT,
            fluorescein_dye TEXT
        `,
    adcp: `
          id SERIAL PRIMARY KEY,
          current_speed FLOAT,
          current_direction FLOAT,
          depth FLOAT,
          timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        `,
    visibility: `
        id SERIAL PRIMARY KEY,
        visibility_nm TEXT,
        timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        `,
    wave: `
            id SERIAL PRIMARY KEY,
            timestamp TIMESTAMPTZ,
            heading TEXT,
            Hs TEXT,
            dominant_time_period TEXT,
            P_max TEXT,
            ADP TEXT,
            wave_direction TEXT,
            wave_direction_FW TEXT,
            mean_wave_direction TEXT,
            H_max TEXT,
            fourier_coefficient_a1 TEXT,
            fourier_coefficient_a2 TEXT,
            fourier_coefficient_b1 TEXT,
            fourier_coefficient_b2 TEXT,
            H_avg TEXT,
            dominant_time_period_FW TEXT
	
        `,
    microflu: `
          id SERIAL PRIMARY KEY,
          chlorophyll FLOAT,
          phycocyanin FLOAT,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        `,
    main_measurements: `
                id SERIAL PRIMARY KEY,
                station_id TEXT,
                timestamp TIMESTAMPtz,
                datetime TIMESTAMP,
                battery NUMERIC(5,2),
                cam_img TEXT,
                lat NUMERIC(10,6),
                lon NUMERIC(10,6),
                wind_speed NUMERIC(5,2),
                wind_direction_deg NUMERIC(5,2),
                temperature_deg NUMERIC(5,2),
                rh_percent NUMERIC(5,2),
                bp_hpa NUMERIC(5,2),
                global NUMERIC(5,2),
                rain_mm NUMERIC(5,2),
                visibility_nm NUMERIC(5,2),
                wave_heading  NUMERIC(5,2),
                wave_height  NUMERIC(5,2),
                Tzc  NUMERIC(5,2),
                Tz  NUMERIC(5,2),
                Tm02  NUMERIC(5,2),
                wave_direction  NUMERIC(5,2),
                wave_direction_fw  NUMERIC(5,2),
                mean_wave_direction  NUMERIC(5,2),
                hmax  NUMERIC(5,2),
                fourier_coefficient_a1  NUMERIC(5,2),
                fourier_coefficient_b1  NUMERIC(5,2),
                fourier_coefficient_a2  NUMERIC(5,2),
                fourier_coefficient_b2  NUMERIC(5,2),
                havg  NUMERIC(5,2),
                dominant_time_period_fw  NUMERIC(5,2),
                turbidity  NUMERIC(5,2),
                water_temperature  NUMERIC(5,2),
                ph  NUMERIC(5,2),
                conductivity  NUMERIC(5,2),
                dissolved_oxygen  NUMERIC(5,2),
                salinity  NUMERIC(5,2),
                chlorophyll_a  NUMERIC(5,2),
                wind_gust  NUMERIC(5,2),
                phycoerythrin  NUMERIC(5,2),
                fluorescein_dye  NUMERIC(5,2),
                pah  NUMERIC(5,2),
                oil_in_water  NUMERIC(5,2),
                bt  NUMERIC(5,2),

                current_speed_bin_1  NUMERIC(5,2),
                current_direction_bin_1  NUMERIC(5,2),
                current_speed_bin_2  NUMERIC(5,2),
                current_direction_bin_2  NUMERIC(5,2),
                current_speed_bin_3  NUMERIC(5,2),
                current_direction_bin_3  NUMERIC(5,2),
                current_speed_bin_4  NUMERIC(5,2),
                current_direction_bin_4  NUMERIC(5,2),
                current_speed_bin_5  NUMERIC(5,2),
                current_direction_bin_5  NUMERIC(5,2),
                current_speed_bin_6  NUMERIC(5,2),
                current_direction_bin_6  NUMERIC(5,2),
                current_speed_bin_7  NUMERIC(5,2),
                current_direction_bin_7  NUMERIC(5,2),
                current_speed_bin_8  NUMERIC(5,2),
                current_direction_bin_8  NUMERIC(5,2),
                current_speed_bin_9  NUMERIC(5,2),
                current_direction_bin_9  NUMERIC(5,2),
                current_speed_bin_10  NUMERIC(5,2),
                current_direction_bin_10  NUMERIC(5,2)
        `,
  };

  console.log("Received request to addStation", req.body);

  const {
    buoy_id,
    buoy_name,
    buoy_warning,
    buoy_danger,
    buoy_loc_latitude,
    buoy_loc_longitude,
    buoy_loc_degree_lat,
    buoy_loc_minutes_lat,
    buoy_loc_seconds_lat,
    buoy_loc_degree_lon,
    buoy_loc_minutes_lon,
    buoy_loc_seconds_lon,
    buoy_sensors,
    geo_format,
    image,
  } = req.body;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const insertQuery = `
            INSERT INTO tb_stations_config (
                station_id, station_name, warning, danger, geo_format,
                lat_dd, lon_dd, lat_deg, lat_min, lat_sec,
                lon_deg, lon_min, lon_sec, sensors, status, image
            ) VALUES (
                $1, $2, $3, $4, $5,
                $6, $7, $8, $9, $10,
                $11, $12, $13, $14, $15, $16
            ) RETURNING *
        `;
    const insertValues = [
      buoy_id,
      buoy_name,
      buoy_warning,
      buoy_danger,
      geo_format,
      buoy_loc_latitude,
      buoy_loc_longitude,
      buoy_loc_degree_lat,
      buoy_loc_minutes_lat,
      buoy_loc_seconds_lat,
      buoy_loc_degree_lon,
      buoy_loc_minutes_lon,
      buoy_loc_seconds_lon,
      buoy_sensors,
      "active",
      "",
    ];

    const result = await client.query(insertQuery, insertValues);
    console.log("Station added:", result.rows[0]);
    await client.query(
      `INSERT INTO tb_home_config (station_id, station_name, param1, param2, param3, param4, param5)
          VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        buoy_id,
        buoy_name,
        "wind_speed",
        "wind_direction_deg",
        "wind_gust",
        "temperature_deg",
        "rh_percent",
      ],
    );
    // Create sensor parameter tables
    const safeBuoyId = sanitizeSqlIdentifier(buoy_id, "buoy_id");
    for (const [sensor, schema] of Object.entries(tableSchemas)) {
      const safeSensor = sanitizeSqlIdentifier(sensor, "sensor");
      const tableName =
        sensor === "main_measurements"
          ? `tb_buoy_${safeBuoyId}_measurements`
          : `tb_${safeSensor}_params_${safeBuoyId}`;
      const createQuery = `CREATE TABLE IF NOT EXISTS ${tableName} (${schema})`;
      await client.query(createQuery);
    }

    await client.query("COMMIT");
    console.log("All tables created and station saved.");
    logAppEvent({
      level: "INFO",
      category: "STATION_CONFIG",
      action: "STATION_CREATED",
      message: `Station created: ${buoy_name} (${buoy_id})`,
      req,
      status: 200,
      details: { buoy_id, buoy_name, buoy_sensors, geo_format },
    });
    res.json(result.rows);
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Error adding Station:", error.message);
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
};

const editStation = async (req, res) => {
  console.log("Received request to editStation", req.body);

  const {
    buoy_id,
    buoy_name,
    buoy_warning,
    buoy_danger,
    buoy_loc_latitude,
    buoy_loc_longitude,
    buoy_loc_degree_lat,
    buoy_loc_minutes_lat,
    buoy_loc_seconds_lat,
    buoy_loc_degree_lon,
    buoy_loc_minutes_lon,
    buoy_loc_seconds_lon,
    buoy_sensors,
    geo_format,
    buoy_status,
    buoy_image,
  } = req.body;

  try {
    const updateQuery = `
            UPDATE tb_stations_config SET
                station_name = $1,
                warning = $2,
                danger = $3,
                geo_format = $4,
                lat_dd = $5,
                lon_dd = $6,
                lat_deg = $7,
                lat_min = $8,
                lat_sec = $9,
                lon_deg = $10,
                lon_min = $11,
                lon_sec = $12,
                sensors = $13,
                image = $14,
                status= $15
            WHERE station_id = $16
            RETURNING *
        `;

    const updateValues = [
      buoy_name,
      buoy_warning,
      buoy_danger,
      geo_format,
      buoy_loc_latitude,
      buoy_loc_longitude,
      buoy_loc_degree_lat,
      buoy_loc_minutes_lat,
      buoy_loc_seconds_lat,
      buoy_loc_degree_lon,
      buoy_loc_minutes_lon,
      buoy_loc_seconds_lon,
      buoy_sensors,
      buoy_image,
      buoy_status,
      buoy_id,
    ];

    const result = await pool.query(updateQuery, updateValues);
    console.log("Station updated:", result.rows[0]);
    logAppEvent({
      level: "INFO",
      category: "STATION_CONFIG",
      action: "STATION_UPDATED",
      message: `Station updated: ${buoy_name} (${buoy_id})`,
      req,
      status: 200,
      details: { buoy_id, buoy_name, buoy_status, buoy_sensors },
    });
    res.json(result.rows);
  } catch (error) {
    console.error("Error editing Station:", error.message);
    res.status(500).json({ error: error.message });
  }
};

const toNumberOrNull = (val) => {
  if (val === null || val === undefined) return null;
  if (typeof val === "number") return isNaN(val) ? null : val;
  const str = String(val).trim();
  if (
    str === "" ||
    str === "—" ||
    str === "–" ||
    str === "-" ||
    str === "--" ||
    str.toLowerCase() === "null" ||
    str.toLowerCase() === "undefined" ||
    str.toLowerCase() === "nan"
  ) {
    return null;
  }
  const parsed = Number(str);
  return isNaN(parsed) ? null : parsed;
};

const insertSensorConfigs = async (req, res) => {
  const sensorData = req.body; // Expecting array of sensor configs

  try {
    const insertQuery = `
        INSERT INTO tb_sensor_config (name, param_name, unit, warning, danger, notification)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING *;
      `;

    const insertedRows = [];

    for (const config of sensorData) {
      const values = [
        config.sensor,
        config.name,
        config.unit,
        toNumberOrNull(config.warning),
        toNumberOrNull(config.danger),
        config.notification,
      ];

      const result = await pool.query(insertQuery, values);
      insertedRows.push(result.rows[0]);
    }

    logAppEvent({
      level: "INFO",
      category: "SENSOR_CONFIG",
      action: "SENSOR_CONFIG_CREATED",
      message: `Inserted ${insertedRows.length} sensor configuration(s)`,
      req,
      status: 200,
      details: { count: insertedRows.length },
    });

    res.status(200).json({
      message: "Sensor configurations inserted successfully.",
      data: insertedRows,
    });
  } catch (error) {
    console.error("Error inserting sensor configurations:", error.message);
    res.status(500).json({ error: error.message });
  }
};

const getSensorConfig = async (req, res) => {
  console.log("Received request to getSensorConfig");

  try {
    const result = await pool.query(
      "SELECT * FROM tb_sensor_config ORDER BY id ASC",
    );
    // console.log('Query successful:', result.rows);
    res.json(result.rows);
  } catch (err) {
    console.error("Error fetching sensorConfig data:", err.message);
    res.status(500).json({ error: err.message });
  }
};

const updateSensorConfig = async (req, res) => {
  const {
    id,
    name,
    param_name,
    unit,
    warning,
    danger,
    notification,
    qns_min,
    qns_max,
    lusail_min,
    lusail_max,
    lor_max,
  } = req.body;

  try {
    const updateQuery = `
            UPDATE tb_sensor_config SET
                name = $1,
                param_name = $2,
                unit = $3,
                warning = $4,
                danger = $5,
                notification = $6,
                qns_min = $7,
                qns_max = $8,
                lusail_min = $9,
                lusail_max = $10,
                lor_max = $11,
                timestamp = NOW()
            WHERE id = $12
            RETURNING *
        `;

    const values = [
      name,
      param_name,
      unit,
      toNumberOrNull(warning),
      toNumberOrNull(danger),
      notification,
      toNumberOrNull(qns_min),
      toNumberOrNull(qns_max),
      toNumberOrNull(lusail_min),
      toNumberOrNull(lusail_max),
      toNumberOrNull(lor_max),
      id,
    ];

    let result = await pool.query(updateQuery, values);

    if (result.rows.length === 0) {
      const checkParam = await pool.query(
        "SELECT id FROM tb_sensor_config WHERE param_name = $1 LIMIT 1",
        [param_name],
      );
      if (checkParam.rows.length > 0) {
        const updateByParam = `
          UPDATE tb_sensor_config SET
            name = $1,
            unit = $3,
            warning = $4,
            danger = $5,
            notification = $6,
            qns_min = $7,
            qns_max = $8,
            lusail_min = $9,
            lusail_max = $10,
            lor_max = $11,
            timestamp = NOW()
          WHERE param_name = $2
          RETURNING *
        `;
        result = await pool.query(updateByParam, values.slice(0, 11));
      } else {
        const insertQuery = `
          INSERT INTO tb_sensor_config (
            name, param_name, unit, warning, danger, notification,
            qns_min, qns_max, lusail_min, lusail_max, lor_max, timestamp
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
          RETURNING *
        `;
        result = await pool.query(insertQuery, values.slice(0, 11));
      }
    }

    logAppEvent({
      level: "INFO",
      category: "SENSOR_CONFIG",
      action: "SENSOR_CONFIG_UPDATED",
      message: `Sensor config updated for ${param_name} (${name})`,
      req,
      status: 200,
      details: { id: result.rows[0]?.id, name, param_name, unit, warning, danger, notification },
    });

    res.json({
      message: "Sensor configuration updated successfully",
      data: result.rows[0],
    });
  } catch (error) {
    console.error("Error updating sensor config:", error.message);
    res.status(500).json({ error: error.message });
  }
};

// user management
const fetchRole = async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM tb_roles ORDER BY name ASC");
    res.json(result.rows);
  } catch (err) {
    console.error(err.message);
    res.status(500).send("Server error");
  }
};

const addRole = async (req, res) => {
  const { name, description, permissions } = req.body;

  if (!name || !permissions) {
    return res
      .status(400)
      .json({ message: "Name and permissions are required." });
  }

  try {
    const result = await pool.query(
      `INSERT INTO tb_roles (name, description, permissions)
         VALUES ($1, $2, $3)
         RETURNING *`,
      [name, description || "", permissions],
    );
    logAppEvent({
      level: "INFO",
      category: "USER_MANAGEMENT",
      action: "ROLE_CREATED",
      message: `Role created: ${name}`,
      req,
      status: 201,
      details: { roleName: name, description },
    });
    res
      .status(201)
      .json({ message: "Role added successfully", role: result.rows[0] });
  } catch (err) {
    console.error(err.message);
    res.status(500).send("Server error");
  }
};

// Update role by name
const updateRole = async (req, res) => {
  const oldName = req.params.name;
  const { name, description, permissions } = req.body;

  try {
    // Prevent modification of Admin
    if (oldName === "Admin") {
      return res.status(403).json({ message: "Admin role cannot be edited" });
    }

    // Update role in tb_roles
    const query = `
      UPDATE tb_roles
      SET name = $1, description = $2, permissions = $3
      WHERE name = $4
    `;
    const values = [name, description, permissions, oldName];

    await pool.query(query, values);
    logAppEvent({
      level: "INFO",
      category: "USER_MANAGEMENT",
      action: "ROLE_UPDATED",
      message: `Role updated: ${oldName} -> ${name}`,
      req,
      status: 200,
      details: { oldName, newName: name },
    });
    res.status(200).json({ message: "Role updated successfully" });
  } catch (err) {
    console.error("Error updating role:", err);
    res.status(500).json({ message: "Internal server error" });
  }
};

const deleteRole = async (req, res) => {
  const { name } = req.params;

  try {
    const result = await pool.query(
      "DELETE FROM tb_roles WHERE name = $1 RETURNING *",
      [name],
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ message: "Role not found" });
    }

    logAppEvent({
      level: "INFO",
      category: "USER_MANAGEMENT",
      action: "ROLE_DELETED",
      message: `Role deleted: ${name}`,
      req,
      status: 200,
      details: { roleName: name },
    });
    res.json({ message: "Role deleted successfully", role: result.rows[0] });
  } catch (err) {
    console.error(err.message);
    res.status(500).send("Server error");
  }
};

const fetchUser = async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT ${SAFE_USER_COLUMNS} FROM tb_users ORDER BY id ASC`,
    );
    res.json(result.rows);
  } catch (err) {
    console.error("Error fetching users:", err.message);
    res.status(500).json({ message: "Failed to fetch users" });
  }
};

const checkUsername = async (req, res) => {
  const { username } = req.query;
  try {
    const result = await pool.query(
      "SELECT COUNT(*) AS count FROM tb_users WHERE username = $1",
      [username],
    );
    res.json({ exists: Number(result.rows[0].count) > 0 });
  } catch (error) {
    console.error("Error in checkUsername:", error);
    res.status(500).json({ message: "Error checking username." });
  }
};

const checkEmail = async (req, res) => {
  const { email } = req.query;
  try {
    const result = await pool.query(
      "SELECT COUNT(*) AS count FROM tb_users WHERE email = $1",
      [email],
    );
    res.json({ exists: Number(result.rows[0].count) > 0 });
  } catch (error) {
    console.error("Error in checkEmail:", error);
    res.status(500).json({ message: "Error checking email." });
  }
};
const addUser = async (req, res) => {
  try {
    const { name, username, email, password, role, designation, avatar } =
      req.body;

    if (!name || !username || !email || !password) {
      return res
        .status(400)
        .json({ message: "Name, username, email, and password are required" });
    }

    if (!PASSWORD_POLICY_REGEX.test(password)) {
      return res.status(400).json({
        message:
          "Password must be at least 8 characters and include an uppercase letter, number, and special character.",
      });
    }

    const hashedPassword = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const result = await pool.query(
      `INSERT INTO tb_users (name, username, email, password, role, designation, avatar)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${SAFE_USER_COLUMNS}`,
      [name, username, email, hashedPassword, role, designation, avatar],
    );

    logAppEvent({
      level: "INFO",
      category: "USER_MANAGEMENT",
      action: "USER_CREATED",
      message: `User created: ${username}`,
      req,
      status: 201,
      details: { targetUserId: result.rows[0]?.id, username, role, designation },
    });

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ message: "Server Error" });
  }
};

const updateUser = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, username, email, password, role, designation, avatar } =
      req.body;

    // Step 1: Get current user from DB
    const existingUserResult = await pool.query(
      "SELECT * FROM tb_users WHERE id = $1",
      [id],
    );
    const existingUser = existingUserResult.rows[0];

    if (!existingUser) {
      return res.status(404).json({ message: "User not found" });
    }

    if (existingUser.is_admin && !req.user?.is_admin) {
      return res
        .status(403)
        .json({ message: "Only an administrator can modify an admin user" });
    }

    // Step 2: Only update password if it's provided
    let hashedPassword = existingUser.password;
    let passwordChanged = false;
    if (password) {
      if (!PASSWORD_POLICY_REGEX.test(password)) {
        return res.status(400).json({
          message:
            "Password must be at least 8 characters and include an uppercase letter, number, and special character.",
        });
      }
      hashedPassword = await bcrypt.hash(password, BCRYPT_ROUNDS);
      passwordChanged = true;
    }

    // Step 3: Fallback to current DB values for restricted fields if not provided
    const updatedName = name ?? existingUser.name;
    const updatedUsername = username ?? existingUser.username;
    const updatedEmail = email ?? existingUser.email;
    const updatedRole = role ?? existingUser.role;
    const updatedDesignation = designation ?? existingUser.designation;
    const updatedAvatar = avatar ?? existingUser.avatar;

    // Step 4: Perform the update (never return password hash)
    const result = await pool.query(
      `UPDATE tb_users
         SET name = $1, username = $2, email = $3, password = $4, role = $5, designation = $6, avatar = $7
         WHERE id = $8 RETURNING ${SAFE_USER_COLUMNS}`,
      [
        updatedName,
        updatedUsername,
        updatedEmail,
        hashedPassword,
        updatedRole,
        updatedDesignation,
        updatedAvatar,
        id,
      ],
    );

    if (passwordChanged || updatedRole !== existingUser.role) {
      await revokeAllUserSessions(id);
    }

    logAppEvent({
      level: "INFO",
      category: "USER_MANAGEMENT",
      action: "USER_UPDATED",
      message: `User updated: ${updatedUsername} (id:${id})`,
      req,
      status: 200,
      details: {
        targetUserId: Number(id),
        username: updatedUsername,
        roleChanged: updatedRole !== existingUser.role,
        passwordChanged,
      },
    });

    res.json(result.rows[0]);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ message: "Server Error" });
  }
};

const deleteUser = async (req, res) => {
  try {
    const { id } = req.params;
    if (Number(id) === Number(req.user?.id)) {
      return res
        .status(400)
        .json({ message: "Cannot delete your own active account" });
    }
    const existing = await pool.query(
      "SELECT username, is_admin FROM tb_users WHERE id = $1",
      [id],
    );
    if (existing.rows[0]?.is_admin) {
      return res.status(403).json({ message: "Admin user cannot be deleted" });
    }
    await pool.query("DELETE FROM tb_users WHERE id = $1", [id]);
    logAppEvent({
      level: "INFO",
      category: "USER_MANAGEMENT",
      action: "USER_DELETED",
      message: `User deleted: ${existing.rows[0]?.username || id}`,
      req,
      status: 204,
      details: { targetUserId: Number(id), username: existing.rows[0]?.username },
    });
    res.status(204).send();
  } catch (err) {
    console.error("Error deleting user:", err.message);
    res.status(500).json({ message: "Server Error" });
  }
};

const resetPassword = async (req, res) => {
  const { username, email, newPassword } = req.body;

  if (!username || !email || !newPassword) {
    return res
      .status(400)
      .json({ error: "Username, email, and newPassword are required" });
  }

  if (!PASSWORD_POLICY_REGEX.test(newPassword)) {
    return res.status(400).json({
      error:
        "Password must be at least 8 characters and include an uppercase letter, number, and special character.",
    });
  }

  try {
    const userResult = await pool.query(
      "SELECT id FROM tb_users WHERE username = $1 AND email = $2",
      [username, email],
    );

    if (userResult.rows.length === 0) {
      return res
        .status(404)
        .json({ error: "User not found with provided username and email" });
    }

    const hashedPassword = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    await pool.query("UPDATE tb_users SET password = $1 WHERE id = $2", [
      hashedPassword,
      userResult.rows[0].id,
    ]);
    await revokeAllUserSessions(userResult.rows[0].id);
    logAppEvent({
      level: "SECURITY",
      category: "USER_MANAGEMENT",
      action: "USER_PASSWORD_RESET_BY_ADMIN",
      message: `Password reset for user ${username}`,
      req,
      status: 200,
      details: { targetUserId: userResult.rows[0].id, username },
    });

    return res.status(200).json({ message: "Password updated successfully" });
  } catch (err) {
    console.error("Error resetting password:", err.message);
    return res.status(500).json({ error: "Internal server error" });
  }
};

const requestPasswordOtp = async (req, res) => {
  const { username, email } = req.body || {};
  if (!username || !email) {
    return res
      .status(400)
      .json({ message: "Please provide both username and email" });
  }

  const genericResponse = {
    message:
      "If a matching account exists, a verification code has been sent to the registered email.",
  };

  try {
    const userResult = await pool.query(
      "SELECT id, name, email FROM tb_users WHERE username = $1 AND LOWER(email) = LOWER($2)",
      [String(username).trim(), String(email).trim()],
    );

    if (userResult.rows.length === 0) {
      logAppEvent({
      level: "SECURITY",
      category: "AUTH",
      action: "FORGOT_PASSWORD_OTP_SENT",
      message: `Password reset OTP sent for user ${username}`,
      req,
      user: { id: user.id, username },
      status: 200,
    });

    return res.status(200).json(genericResponse);
    }

    const user = userResult.rows[0];
    const otp = String(crypto.randomInt(100000, 1000000));
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await pool.query(
      "DELETE FROM public.tb_password_resets WHERE user_id = $1 AND used_at IS NULL",
      [user.id],
    );

    await pool.query(
      `INSERT INTO public.tb_password_resets (user_id, otp_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [user.id, hashToken(otp), expiresAt],
    );

    try {
      await sendEmail(
        user.email,
        "TEMS Password Reset Verification Code",
        `<p>Hello ${user.name || username},</p>
         <p>Your password reset verification code is: <strong>${otp}</strong></p>
         <p>This code expires in 10 minutes. If you did not request this, please ignore this email.</p>`,
      );
    } catch (mailErr) {
      console.error("[PasswordReset] Failed to send OTP email:", mailErr.message);
      return res.status(503).json({
        message:
          "Unable to send verification email right now. Please contact an administrator.",
      });
    }

    logAppEvent({
      level: "SECURITY",
      category: "AUTH",
      action: "FORGOT_PASSWORD_OTP_SENT",
      message: `Password reset OTP sent for user ${username}`,
      req,
      user: { id: user.id, username },
      status: 200,
    });

    return res.status(200).json(genericResponse);
  } catch (err) {
    console.error("Error in requestPasswordOtp:", err.message);
    return res.status(500).json({ message: "Internal server error" });
  }
};

const verifyPasswordOtp = async (req, res) => {
  const { username, email, otp } = req.body || {};
  if (!username || !email || !otp) {
    return res
      .status(400)
      .json({ message: "Username, email, and OTP are required" });
  }

  try {
    const userRes = await pool.query(
      "SELECT id FROM tb_users WHERE username = $1 AND LOWER(email) = LOWER($2)",
      [String(username).trim(), String(email).trim()],
    );
    if (userRes.rows.length === 0) {
      return res.status(400).json({ message: "Invalid or expired OTP" });
    }

    const userId = userRes.rows[0].id;
    const resetRes = await pool.query(
      `SELECT * FROM public.tb_password_resets
       WHERE user_id = $1 AND used_at IS NULL
       ORDER BY created_at DESC LIMIT 1`,
      [userId],
    );

    if (resetRes.rows.length === 0) {
      return res.status(400).json({ message: "Invalid or expired OTP" });
    }

    const record = resetRes.rows[0];
    if (new Date(record.expires_at).getTime() <= Date.now()) {
      return res.status(400).json({ message: "OTP has expired" });
    }

    if (record.attempts >= 5) {
      return res
        .status(429)
        .json({ message: "Too many invalid OTP attempts. Request a new code." });
    }

    const isMatch = timingSafeEqualHex(
      hashToken(String(otp).trim()),
      record.otp_hash,
    );
    if (!isMatch) {
      await pool.query(
        "UPDATE public.tb_password_resets SET attempts = attempts + 1 WHERE id = $1",
        [record.id],
      );
      logAppEvent({
        level: "SECURITY",
        category: "AUTH",
        action: "FORGOT_PASSWORD_OTP_FAILED",
        message: `Invalid OTP attempt for user ${username}`,
        req,
        user: { id: userId, username },
        status: 400,
      });
      return res.status(400).json({ message: "Invalid OTP" });
    }

    const resetToken = crypto.randomBytes(32).toString("hex");
    const resetExpiry = new Date(Date.now() + 5 * 60 * 1000);
    await pool.query(
      `UPDATE public.tb_password_resets
       SET reset_token_hash = $2, expires_at = $3
       WHERE id = $1`,
      [record.id, hashToken(resetToken), resetExpiry],
    );

    logAppEvent({
      level: "SECURITY",
      category: "AUTH",
      action: "FORGOT_PASSWORD_OTP_VERIFIED",
      message: `Password reset OTP verified for user ${username}`,
      req,
      user: { id: userId, username },
      status: 200,
    });

    return res.status(200).json({ resetToken });
  } catch (err) {
    console.error("Error in verifyPasswordOtp:", err.message);
    return res.status(500).json({ message: "Internal server error" });
  }
};

const resetPasswordWithOtp = async (req, res) => {
  const { username, email, resetToken, newPassword } = req.body || {};
  if (!username || !email || !resetToken || !newPassword) {
    return res.status(400).json({
      message: "Username, email, resetToken, and newPassword are required",
    });
  }

  if (!PASSWORD_POLICY_REGEX.test(newPassword)) {
    return res.status(400).json({
      message:
        "Password must be at least 8 characters and include an uppercase letter, number, and special character.",
    });
  }

  try {
    const userRes = await pool.query(
      "SELECT id FROM tb_users WHERE username = $1 AND LOWER(email) = LOWER($2)",
      [String(username).trim(), String(email).trim()],
    );
    if (userRes.rows.length === 0) {
      return res.status(400).json({ message: "Invalid or expired reset token" });
    }

    const userId = userRes.rows[0].id;
    const resetRes = await pool.query(
      `SELECT * FROM public.tb_password_resets
       WHERE user_id = $1 AND used_at IS NULL AND reset_token_hash IS NOT NULL
       ORDER BY created_at DESC LIMIT 1`,
      [userId],
    );

    if (resetRes.rows.length === 0) {
      return res.status(400).json({ message: "Invalid or expired reset token" });
    }

    const record = resetRes.rows[0];
    if (
      new Date(record.expires_at).getTime() <= Date.now() ||
      !timingSafeEqualHex(
        hashToken(String(resetToken).trim()),
        record.reset_token_hash,
      )
    ) {
      return res.status(400).json({ message: "Invalid or expired reset token" });
    }

    const hashedPassword = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    await pool.query("UPDATE tb_users SET password = $1 WHERE id = $2", [
      hashedPassword,
      userId,
    ]);
    await pool.query(
      "UPDATE public.tb_password_resets SET used_at = NOW() WHERE id = $1",
      [record.id],
    );
    await revokeAllUserSessions(userId);
    logAppEvent({
      level: "SECURITY",
      category: "AUTH",
      action: "PASSWORD_RESET_OTP_SUCCESS",
      message: `Password reset completed via OTP for user ${username}`,
      req,
      user: { id: userId, username },
      status: 200,
    });

    return res.status(200).json({ message: "Password updated successfully" });
  } catch (err) {
    console.error("Error in resetPasswordWithOtp:", err.message);
    return res.status(500).json({ message: "Internal server error" });
  }
};

const fetchDesignation = async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM tb_designations");
    res.json(result.rows);
  } catch (error) {
    console.error("Error fetching designations:", error);
    res.status(500).send("Internal server error");
  }
};
const addDesignation = async (req, res) => {
  const { title, description } = req.body;
  try {
    await pool.query(
      "INSERT INTO tb_designations (title, description) VALUES ($1, $2)",
      [title, description],
    );
    logAppEvent({
      level: "INFO",
      category: "USER_MANAGEMENT",
      action: "DESIGNATION_CREATED",
      message: `Designation created: ${title}`,
      req,
      status: 201,
      details: { title, description },
    });
    res.status(201).json({ message: "Designation added" }); // ✅ Return valid JSON
  } catch (error) {
    console.error("Error adding designation:", error);
    res.status(500).send("Internal server error");
  }
};
const deleteDesignation = async (req, res) => {
  const { id } = req.params;
  try {
    await pool.query("DELETE FROM tb_designations WHERE id = $1", [id]);
    logAppEvent({
      level: "INFO",
      category: "USER_MANAGEMENT",
      action: "DESIGNATION_DELETED",
      message: `Designation deleted (id:${id})`,
      req,
      status: 200,
      details: { designationId: id },
    });
    res.json({ message: "Designation deleted" }); // ✅ Proper JSON response
  } catch (error) {
    console.error("Error deleting designation:", error);
    res.status(500).send("Internal server error");
  }
};

const loginUser = async (req, res) => {
  const { username, password } = req.body || {};

  if (typeof username !== "string" || typeof password !== "string" || !username.trim() || !password) {
    return res
      .status(400)
      .json({ message: "Please provide both username and password" });
  }

  const trimmedUsername = username.trim();
  const lockStatus = checkLoginLockout(req, trimmedUsername);
  if (lockStatus.locked) {
    res.setHeader("Retry-After", String(lockStatus.retryAfterSeconds));
    logAppEvent({
      level: "SECURITY",
      category: "AUTH",
      action: "LOGIN_LOCKED",
      message: `Login blocked due to repeated failed attempts for ${trimmedUsername}`,
      req,
      user: { username: trimmedUsername },
      status: 429,
      details: { retryAfterSeconds: lockStatus.retryAfterSeconds },
    });
    return res.status(429).json({
      code: "ACCOUNT_TEMPORARILY_LOCKED",
      message: "Too many failed login attempts. Please try again later.",
      retryAfterSeconds: lockStatus.retryAfterSeconds,
    });
  }

  try {
    const userQuery = `SELECT * FROM tb_users WHERE username = $1`;
    const userResult = await pool.query(userQuery, [trimmedUsername]);
    const user = userResult.rows[0];

    if (!user) {
      recordFailedLogin(req, trimmedUsername);
      logAppEvent({
        level: "SECURITY",
        category: "AUTH",
        action: "LOGIN_FAILED",
        message: `Failed login attempt for unknown username: ${trimmedUsername}`,
        req,
        user: { username: trimmedUsername },
        status: 401,
      });
      return res.status(401).json({ message: "Invalid credentials" });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      recordFailedLogin(req, trimmedUsername);
      logAppEvent({
        level: "SECURITY",
        category: "AUTH",
        action: "LOGIN_FAILED",
        message: `Invalid password for user: ${trimmedUsername}`,
        req,
        user: { id: user.id, username: user.username, role: user.role },
        status: 401,
      });
      return res.status(401).json({ message: "Invalid credentials" });
    }

    clearFailedLogins(req, trimmedUsername);

    const roleQuery = `SELECT permissions FROM tb_roles WHERE name = $1`;
    const roleResult = await pool.query(roleQuery, [user.role]);
    const permissions =
      roleResult.rows[0]?.permissions &&
      typeof roleResult.rows[0].permissions === "object"
        ? roleResult.rows[0].permissions
        : {};

    const userWithoutPassword = {
      id: user.id,
      name: user.name,
      email: user.email,
      username: user.username,
      role: user.role,
      designation: user.designation,
      avatar: user.avatar,
      is_admin: Boolean(user.is_admin),
      permissions,
    };

    const tokens = await issueSessionTokens(userWithoutPassword, req);
    setRefreshCookie(res, req, tokens.refreshToken, tokens.refreshMaxAgeMs);

    logAppEvent({
      level: "INFO",
      category: "AUTH",
      action: "LOGIN_SUCCESS",
      message: `User ${userWithoutPassword.username} logged in`,
      req,
      user: userWithoutPassword,
      status: 200,
      details: {
        sessionExpiresAt: new Date(tokens.sessionExpiresAt).toISOString(),
      },
    });

    res.json({
      user: userWithoutPassword,
      accessToken: tokens.accessToken,
      expiresIn: tokens.expiresIn,
      accessTokenExpiresAt: tokens.accessTokenExpiresAt,
      sessionExpiresAt: tokens.sessionExpiresAt,
    });
  } catch (err) {
    console.error("Database error during login:", err);
    res.status(500).json({ message: "Internal server error" });
  }
};

const refreshSession = async (req, res) => {
  try {
    const cookies = parseCookies(req);
    const rawRefreshToken = cookies.qp_refresh_token;
    const rotated = await rotateRefreshToken(rawRefreshToken, req);

    setRefreshCookie(res, req, rotated.refreshToken, rotated.refreshMaxAgeMs);

    logAppEvent({
      level: "INFO",
      category: "AUTH",
      action: "TOKEN_REFRESH_SUCCESS",
      message: `Access token refreshed for ${rotated.user.username}`,
      req,
      user: rotated.user,
      status: 200,
    });

    return res.json({
      user: rotated.user,
      accessToken: rotated.accessToken,
      expiresIn: rotated.expiresIn,
      accessTokenExpiresAt: rotated.accessTokenExpiresAt,
      sessionExpiresAt: rotated.sessionExpiresAt,
    });
  } catch (err) {
    clearRefreshCookie(res, req);
    const status = err.status || 401;
    logAppEvent({
      level: "SECURITY",
      category: "AUTH",
      action: "TOKEN_REFRESH_FAILED",
      message: err.message || "Refresh token rejected",
      req,
      status,
      details: { code: err.code || "REFRESH_FAILED" },
    });
    return res.status(status).json({
      code: err.code || "REFRESH_FAILED",
      message: err.message || "Session expired. Please log in again.",
    });
  }
};

const logoutUser = async (req, res) => {
  let loggedOutUser = null;
  try {
    const cookies = parseCookies(req);
    const rawRefreshToken = cookies.qp_refresh_token;
    if (rawRefreshToken) {
      const revoked = await revokeRefreshFamilyByToken(rawRefreshToken);
      if (revoked?.userId) {
        loggedOutUser = await loadUserWithPermissions(revoked.userId).catch(() => null);
      }
    }
  } catch (err) {
    console.error("Error during logout:", err.message);
  }
  clearRefreshCookie(res, req);
  logAppEvent({
    level: "INFO",
    category: "AUTH",
    action: "LOGOUT",
    message: loggedOutUser
      ? `User ${loggedOutUser.username} logged out`
      : "User session logged out",
    req,
    user: loggedOutUser,
    status: 200,
  });
  return res.status(200).json({ message: "Logged out successfully" });
};

const getCurrentUser = async (req, res) => {
  return res.json({ user: req.user });
};

const getSensorDataForHealth = async (req, res) => {
  console.log("Received request getSensorDataForHealth");

  try {
    const { startDate, endDate, station_id } = req.query;

    if (!startDate || !endDate) {
      return res
        .status(400)
        .json({ error: "Both startDate and endDate parameters are required" });
    }

    const dateRegex = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
    if (!dateRegex.test(startDate) || !dateRegex.test(endDate)) {
      return res.status(400).json({
        error: "Dates must be in YYYY-MM-DD HH:MM:SS format",
      });
    }

    const start = new Date(startDate);
    const end = new Date(endDate);

    const safeStationId = sanitizeSqlIdentifier(station_id, "station_id").toLowerCase();
    let query;
    let params;
    query = `
          SELECT * FROM tb_buoy_${safeStationId}_measurements 
          WHERE datetime >= $1 AND datetime <= $2 
          ORDER BY datetime`;
    params = [startDate, endDate];
    const { rows } = await pool.query(query, params);

    console.log(`Found ${rows.length} records`);

    const processedData = await processData(rows, start, end);

    const dateRanges = generateDateRanges(
      start,
      end,
      processedData.data.length,
    );

    const result = {
      success: true,
      data: processedData.data,
      parameters: processedData.parameters,
      sensorTabs: processedData.sensorTabs,
      dateRange: processedData.dateRange,
      chartRanges: dateRanges,
    };

    res.json(result);
  } catch (error) {
    console.error("Error fetching sensor health data:", error.message);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

async function processData(rows, startDate, endDate) {
  const parameterMappings = {
    oceanography: {
      wave: {
        0: "wave_heading",
        1: "wave_height",
        2: "tzc",
        3: "tz",
        4: "tm02",
        5: "wave_direction",
        6: "wave_direction_fw",
        7: "mean_wave_direction",
        8: "hmax",
        9: "fourier_coefficient_a1",
        10: "fourier_coefficient_a2",
        11: "fourier_coefficient_b1",
        12: "fourier_coefficient_b2",
        13: "dominant_time_period_fw",
        14: "havg",
      },
      current: {
        15: "current_direction_bin_1",
        16: "current_speed_bin_1",
      },
    },
    meteorology: {
      wind: {
        17: "wind_speed",
        18: "wind_direction_deg",
        19: "wind_gust",
      },
      atmospheric: {
        20: "temperature_deg",
        21: "rh_percent",
        22: "bp_hpa",
        23: "rain_mm",
        24: "visibility",
        25: "global_radiation",
      },
    },
    water_quality: {
      chemical: {
        26: "pah",
        27: "oil_in_water",
        28: "bt",
      },
      physical: {
        29: "turbidity",
        30: "conductivity",
        31: "dissolved_oxygen",
        32: "ph",
        33: "salinity",
      },
      biological: {
        34: "chlorophyll_a",
        35: "water_temperature",
        36: "phycoerythrin",
        37: "fluorescein_dye",
      },
    },
  };
  console.log("rows.length", rows.length);
  if (rows.length < 10) {
    const processedData = rows.map((row) => {
      const healthData = {
        datetime: row.datetime,
        dataPresent: {},
      };

      for (const [category, subCategories] of Object.entries(
        parameterMappings,
      )) {
        for (const [subCategory, params] of Object.entries(subCategories)) {
          for (const [paramId, dbField] of Object.entries(params)) {
            const paramKey = `${category}.${subCategory}.${paramId}`;
            const value = row[dbField];
            healthData.dataPresent[paramKey] =
              value !== null && value !== undefined && value !== "" ? 1 : 0;
          }
        }
      }

      return healthData;
    });

    return {
      data: processedData.sort(
        (a, b) =>
          new Date(a.datetime).getTime() - new Date(b.datetime).getTime(),
      ),
      parameters: parameterMappings,
      sensorTabs: {
        oceanography: [
          {
            value: "wave",
            title: "Wave Parameters",
            subTabs: [
              { value: "0", title: "Wave Heading" },
              { value: "1", title: "Significant Wave Height (Hs)" },
              { value: "2", title: "Zero Crossing Period (Tzc)" },
              { value: "3", title: "Mean Zero Crossing Period (Tz)" },
              { value: "4", title: "Mean Wave Period (Tm02)" },
              { value: "5", title: "Wave Direction" },
              { value: "6", title: "Wave Direction (FW)" },
              { value: "7", title: "Mean Wave Direction" },
              { value: "8", title: "Maximum Wave Height (Hmax)" },
              { value: "9", title: "Fourier Coeff. A1" },
              { value: "10", title: "Fourier Coeff. A2" },
              { value: "11", title: "Fourier Coeff. B1" },
              { value: "12", title: "Fourier Coeff. B2" },
              { value: "13", title: "Dominant Period (FW)" },
              { value: "14", title: "Average Wave Height (Havg)" },
            ],
          },
          {
            value: "current",
            title: "Current Profile",
            subTabs: [
              { value: "15", title: "Current Direction (Bin 1)" },
              { value: "16", title: "Current Speed (Bin 1)" },
            ],
          },
        ],
        meteorology: [
          {
            value: "wind",
            title: "Wind Measurements",
            subTabs: [
              { value: "17", title: "Wind Speed" },
              { value: "18", title: "Wind Direction (deg)" },
              { value: "19", title: "Wind Gust" },
            ],
          },
          {
            value: "atmospheric",
            title: "Atmospheric Conditions",
            subTabs: [
              { value: "20", title: "Air Temperature (°C)" },
              { value: "21", title: "Relative Humidity (%)" },
              { value: "22", title: "Barometric Pressure (hPa)" },
              { value: "23", title: "Rainfall (mm)" },
              { value: "24", title: "Visibility" },
              { value: "25", title: "Global Radiation" },
            ],
          },
        ],
        water_quality: [
          {
            value: "chemical",
            title: "Chemical Parameters",
            subTabs: [
              { value: "26", title: "PAH" },
              { value: "27", title: "Oil in Water" },
              { value: "28", title: "BT" },
            ],
          },
          {
            value: "physical",
            title: "Physical Parameters",
            subTabs: [
              { value: "29", title: "Turbidity" },
              { value: "30", title: "Conductivity" },
              { value: "31", title: "Dissolved Oxygen" },
              { value: "32", title: "pH" },
              { value: "33", title: "Salinity" },
            ],
          },
          {
            value: "biological",
            title: "Biological Parameters",
            subTabs: [
              { value: "34", title: "Chlorophyll-a" },
              { value: "35", title: "Water Temperature (°C)" },
              { value: "36", title: "Phycoerythrin" },
              { value: "37", title: "Fluorescein" },
            ],
          },
        ],
      },
      dateRange: {
        start: startDate.toISOString(),
        end: endDate.toISOString(),
      },
    };
  }

  const totalTimeSpan = endDate.getTime() - startDate.getTime();

  // Determine number of output points (10-15)
  const targetPointCount = Math.min(
    15,
    Math.max(10, Math.floor(rows.length / 2)),
  );

  // Create time windows
  const windowSize = totalTimeSpan / targetPointCount;
  const timeWindows = Array.from({ length: targetPointCount }, (_, i) => ({
    start: new Date(startDate.getTime() + i * windowSize),
    end: new Date(startDate.getTime() + (i + 1) * windowSize),
    records: [],
  }));

  // Distribute records into time windows
  rows.forEach((row) => {
    const rowTime = new Date(row.datetime).getTime();
    for (const window of timeWindows) {
      if (rowTime >= window.start.getTime() && rowTime < window.end.getTime()) {
        window.records.push(row);
        break;
      }
    }
  });

  // Process each time window
  const processedData = timeWindows.map((window) => {
    if (window.records.length === 0) {
      // If no records in window, use midpoint datetime with all 0s
      const avgDatetime = new Date(
        window.start.getTime() + windowSize / 2,
      ).toISOString();
      const emptyDataPresent = {};

      // Initialize all parameters as 0 (not present)
      for (const [category, subCategories] of Object.entries(
        parameterMappings,
      )) {
        for (const [subCategory, params] of Object.entries(subCategories)) {
          for (const [paramId] of Object.entries(params)) {
            const paramKey = `${category}.${subCategory}.${paramId}`;
            emptyDataPresent[paramKey] = 0;
          }
        }
      }

      return {
        datetime: avgDatetime,
        dataPresent: emptyDataPresent,
      };
    }

    // Calculate average datetime for the window
    const avgTimestamp =
      window.records.reduce((sum, row) => {
        return sum + new Date(row.datetime).getTime();
      }, 0) / window.records.length;

    const avgDatetime = new Date(avgTimestamp).toISOString();

    // Calculate data presence for each parameter
    const windowDataPresent = {};

    for (const [category, subCategories] of Object.entries(parameterMappings)) {
      for (const [subCategory, params] of Object.entries(subCategories)) {
        for (const [paramId, dbField] of Object.entries(params)) {
          const paramKey = `${category}.${subCategory}.${paramId}`;

          // Count how many records in this window have this parameter
          const presentCount = window.records.filter((row) => {
            const value = row[dbField];
            return value !== null && value !== undefined && value !== "";
          }).length;

          // Store the ratio of present records
          windowDataPresent[paramKey] = presentCount / window.records.length;
        }
      }
    }

    return {
      datetime: avgDatetime,
      dataPresent: windowDataPresent,
    };
  });

  return {
    data: processedData.sort(
      (a, b) => new Date(a.datetime).getTime() - new Date(b.datetime).getTime(),
    ),
    parameters: parameterMappings,
    sensorTabs: {
      oceanography: [
        {
          value: "wave",
          title: "Wave Parameters",
          subTabs: [
            { value: "0", title: "Wave Heading" },
            { value: "1", title: "Significant Wave Height (Hs)" },
            { value: "2", title: "Zero Crossing Period (Tzc)" },
            { value: "3", title: "Mean Zero Crossing Period (Tz)" },
            { value: "4", title: "Mean Wave Period (Tm02)" },
            { value: "5", title: "Wave Direction" },
            { value: "6", title: "Wave Direction (FW)" },
            { value: "7", title: "Mean Wave Direction" },
            { value: "8", title: "Maximum Wave Height (Hmax)" },
            { value: "9", title: "Fourier Coeff. A1" },
            { value: "10", title: "Fourier Coeff. A2" },
            { value: "11", title: "Fourier Coeff. B1" },
            { value: "12", title: "Fourier Coeff. B2" },
            { value: "13", title: "Dominant Period (FW)" },
            { value: "14", title: "Average Wave Height (Havg)" },
          ],
        },
        {
          value: "current",
          title: "Current Profile",
          subTabs: [
            { value: "15", title: "Current Direction (Bin 1)" },
            { value: "16", title: "Current Speed (Bin 1)" },
          ],
        },
      ],
      meteorology: [
        {
          value: "wind",
          title: "Wind Measurements",
          subTabs: [
            { value: "17", title: "Wind Speed" },
            { value: "18", title: "Wind Direction (deg)" },
            { value: "19", title: "Wind Gust" },
          ],
        },
        {
          value: "atmospheric",
          title: "Atmospheric Conditions",
          subTabs: [
            { value: "20", title: "Air Temperature (°C)" },
            { value: "21", title: "Relative Humidity (%)" },
            { value: "22", title: "Barometric Pressure (hPa)" },
            { value: "23", title: "Rainfall (mm)" },
            { value: "24", title: "Visibility" },
            { value: "25", title: "Global Radiation" },
          ],
        },
      ],
      water_quality: [
        {
          value: "chemical",
          title: "Chemical Parameters",
          subTabs: [
            { value: "26", title: "PAH" },
            { value: "27", title: "Oil in Water" },
            { value: "28", title: "BT" },
          ],
        },
        {
          value: "physical",
          title: "Physical Parameters",
          subTabs: [
            { value: "29", title: "Turbidity" },
            { value: "30", title: "Conductivity" },
            { value: "31", title: "Dissolved Oxygen" },
            { value: "32", title: "pH" },
            { value: "33", title: "Salinity" },
          ],
        },
        {
          value: "biological",
          title: "Biological Parameters",
          subTabs: [
            { value: "34", title: "Chlorophyll-a" },
            { value: "35", title: "Water Temperature (°C)" },
            { value: "36", title: "Phycoerythrin" },
            { value: "37", title: "Fluorescein" },
          ],
        },
      ],
    },
    dateRange: {
      start: startDate.toISOString(),
      end: endDate.toISOString(),
    },
  };
}

function generateDateRanges(start, end, dataPoints) {
  const ranges = [];
  const timeDiff = end - start;
  const interval = timeDiff / (dataPoints || 1);

  for (let i = 0; i < dataPoints; i++) {
    const rangeStart = new Date(start.getTime() + i * interval);
    const rangeEnd = new Date(start.getTime() + (i + 1) * interval);

    ranges.push({
      start: rangeStart.toISOString(),
      end: rangeEnd.toISOString(),
      label: formatRangeLabel(rangeStart, rangeEnd, dataPoints),
    });
  }

  return ranges;
}

function formatRangeLabel(start, end, totalPoints) {
  if (totalPoints <= 24) {
    return start.toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
    });
  } else if (totalPoints <= 31) {
    return start.toLocaleString("en-US", {
      month: "short",
      day: "numeric",
    });
  } else {
    return start.toLocaleString("en-US", {
      month: "short",
      year: "numeric",
    });
  }
}

const getLastSensorData = async (req, res) => {
  const { station_id } = req.query;
  if (!station_id) {
    return res.status(400).json({
      success: false,
      error: "station_id is required",
    });
  }
  console.log("Received request for lastest sensor data");

  try {
    const safeStationId = sanitizeSqlIdentifier(station_id, "station_id").toLowerCase();
    const query = `
          SELECT * FROM tb_buoy_${safeStationId}_measurements 
          ORDER BY datetime DESC
          LIMIT 1`;

    const { rows } = await pool.query(query);

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: "No data available",
      });
    }

    const lastRow = rows[0];

    const processedData = processSingleRow(lastRow);

    res.json({
      success: true,
      data: processedData,
      datetime: lastRow.datetime,
    });
  } catch (error) {
    console.error("Error fetching last sensor data:", error.message);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

function processSingleRow(row) {
  const parameterMappings = {
    oceanography: {
      wave: {
        0: "wave_heading",
        1: "wave_height",
        2: "tzc",
        3: "tz",
        4: "tm02",
        5: "wave_direction",
        6: "wave_direction_fw",
        7: "mean_wave_direction",
        8: "hmax",
        9: "fourier_coefficient_a1",
        10: "fourier_coefficient_a2",
        11: "fourier_coefficient_b1",
        12: "fourier_coefficient_b2",
        13: "dominant_time_period_fw",
        14: "havg",
      },
      current: {
        15: "current_direction_bin_1",
        16: "current_speed_bin_1",
      },
    },
    meteorology: {
      wind: {
        17: "wind_speed",
        18: "wind_direction_deg",
        19: "wind_gust",
      },
      atmospheric: {
        20: "temperature_deg",
        21: "rh_percent",
        22: "bp_hpa",
        23: "rain_mm",
        24: "visibility",
        25: "global_radiation",
      },
    },
    water_quality: {
      chemical: {
        26: "pah",
        27: "oil_in_water",
        28: "bt",
      },
      physical: {
        29: "turbidity",
        30: "conductivity",
        31: "dissolved_oxygen",
        32: "ph",
        33: "salinity",
      },
      biological: {
        34: "chlorophyll_a",
        35: "water_temperature",
        36: "phycoerythrin",
        37: "fluorescein_dye",
      },
    },
  };

  const result = {
    datetime: row.datetime,
    dataPresent: {},
  };

  for (const [category, subCategories] of Object.entries(parameterMappings)) {
    for (const [subCategory, params] of Object.entries(subCategories)) {
      for (const [paramId, dbField] of Object.entries(params)) {
        const paramKey = `${category}.${subCategory}.${paramId}`;
        const value = row[dbField];
        result.dataPresent[paramKey] =
          value !== null && value !== undefined && value !== "" ? 1 : 0;
      }
    }
  }
  return result;
}

// tb_event_notifications api

const addNotification = async (req, res) => {
  try {
    const {
      station_id,
      station_name,
      station_parameter_access,
      user_name,
      user_email,
      user_phone_number,
      country_code,
      enabled,
    } = req.body;

    // 1. Validate station selection
    if (!Array.isArray(station_id) || station_id.length === 0) {
      return res.status(400).json({
        success: false,
        error: "Please select at least one station",
      });
    }

    // 2. Validate parameter access
    const parameterAccess = station_parameter_access || {};

    if (
      typeof parameterAccess !== "object" ||
      Array.isArray(parameterAccess)
    ) {
      return res.status(400).json({
        success: false,
        error: "Invalid station parameter access",
      });
    }

    // 3. Combine country code and phone number
    const fullPhoneNumber =
      `${country_code || ""}${user_phone_number || ""}`;

    // Validate maximum 15 digits (excluding +)
    const phoneDigits = fullPhoneNumber.replace(/\D/g, "");

    if (phoneDigits.length > 15) {
      return res.status(400).json({
        success: false,
        error: "Phone number must be 15 digits or less",
      });
    }

    // 4. Insert notification with station-wise parameter access
    const query = `
      INSERT INTO tb_event_notifications
      (
        station_id,
        station_name,
        station_parameter_access,
        user_name,
        user_email,
        user_phone_number,
        issue,
        enabled
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING *
    `;

    const values = [
      station_id,
      station_name,
      JSON.stringify(parameterAccess),
      user_name,
      user_email,
      fullPhoneNumber,
      null,
      enabled,
    ];

    const { rows } = await pool.query(query, values);

    logAppEvent({
      level: "INFO",
      category: "NOTIFICATIONS",
      action: "NOTIFICATION_CREATED",
      message: `Notification rule created for ${user_name} (${station_id.join(", ")})`,
      req,
      status: 201,
      details: {
        notificationId: rows[0]?.id,
        station_id,
        user_name,
        user_email,
        enabled,
      },
    });

    // 5. Send response
    res.status(201).json({
      success: true,
      data: rows[0],
      message: "Notification added successfully",
    });

  } catch (error) {
    console.error("Error adding notification:", error.message);

    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};


// tb_event_notifications api

const updateNotificationStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { enabled } = req.body;

    const query = `
          UPDATE tb_event_notifications 
          SET enabled = $1 
          WHERE id = $2
          RETURNING *
      `;

    const { rows } = await pool.query(query, [enabled, id]);

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: "Notification not found",
      });
    }

    logAppEvent({
      level: "INFO",
      category: "NOTIFICATIONS",
      action: "NOTIFICATION_STATUS_UPDATED",
      message: `Notification #${id} enabled=${enabled}`,
      req,
      status: 200,
      details: { notificationId: id, enabled },
    });

    res.status(200).json({
      success: true,
      data: rows[0],
      message: "Notification updated successfully",
    });
  } catch (error) {
    console.error("Error updating notification:", error.message);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};


// tb_event_notifications api

const updateNotification = async (req, res) => {
  try {
    const { id } = req.params;

    const {
      station_id,
      station_name,
      station_parameter_access,
      user_name,
      user_email,
      user_phone_number,
      country_code,
    } = req.body;

    // 1. Validate station selection
    if (!Array.isArray(station_id) || station_id.length === 0) {
      return res.status(400).json({
        success: false,
        error: "Please select at least one station",
      });
    }

    // 2. Validate station parameter access
    const parameterAccess = station_parameter_access || {};

    if (
      typeof parameterAccess !== "object" ||
      Array.isArray(parameterAccess)
    ) {
      return res.status(400).json({
        success: false,
        error: "Invalid station parameter access",
      });
    }

    // 3. Combine country code and phone number
    const fullPhoneNumber =
      `${country_code || ""}${user_phone_number || ""}`;

    // Validate maximum 15 digits, excluding +
    const phoneDigits = fullPhoneNumber.replace(/\D/g, "");

    if (phoneDigits.length > 15) {
      return res.status(400).json({
        success: false,
        error: "Phone number must be 15 digits or less",
      });
    }

    // 4. Update notification
    const query = `
      UPDATE tb_event_notifications
      SET
        station_id = $1,
        station_name = $2,
        station_parameter_access = $3,
        user_name = $4,
        user_email = $5,
        user_phone_number = $6,
        issue = $7
      WHERE id = $8
      RETURNING *
    `;

    const values = [
      station_id,
      station_name,
      JSON.stringify(parameterAccess),
      user_name,
      user_email,
      fullPhoneNumber,
      null,
      id,
    ];

    const { rows } = await pool.query(query, values);

    // 5. Check whether notification exists
    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: "Notification not found",
      });
    }

    logAppEvent({
      level: "INFO",
      category: "NOTIFICATIONS",
      action: "NOTIFICATION_UPDATED",
      message: `Notification #${id} updated for ${user_name}`,
      req,
      status: 200,
      details: { notificationId: id, station_id, user_name, user_email },
    });

    // 6. Send success response
    res.status(200).json({
      success: true,
      data: rows[0],
      message: "Notification updated successfully",
    });

  } catch (error) {
    console.error("Error updating notification:", error.message);

    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};



// tb_event_notifications api
const deleteNotification = async (req, res) => {
  try {
    const { id } = req.params;
    const query = `
          DELETE FROM tb_event_notifications WHERE id = $1
      `;
    await pool.query(query, [id]);

    logAppEvent({
      level: "INFO",
      category: "NOTIFICATIONS",
      action: "NOTIFICATION_DELETED",
      message: `Notification #${id} deleted`,
      req,
      status: 200,
      details: { notificationId: id },
    });

    res.status(200).json({
      success: true,
      message: "Notification deleted successfully",
    });
  } catch (error) {
    console.error("Error deleting notification:", error.message);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};


// tb_event_notifications api
const getAllNotifications = async (req, res) => {
  try {
    const query = `
          SELECT * FROM tb_event_notifications
          ORDER BY id ASC
      `;
    const { rows } = await pool.query(query);

    res.json({
      success: true,
      data: rows,
    });
  } catch (error) {
    console.error("Error fetching all notifications:", error.message);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};


// tb_event_notifications api
const checkAndTriggerNotifications = async (req, res) => {
  try {
    const station_id =
      req.params.station_id || req.body.station_id || req.query.station_id;

    if (!station_id) {
      return res.status(400).json({
        success: false,
        error: "station_id is required",
      });
    }

    const stationConfigs = await pool.query(
      `SELECT * FROM tb_stations_config 
     WHERE station_id = $1 AND status = 'active'`,
      [station_id],
    );

    if (stationConfigs.rows.length === 0) {
      return res.status(200).json({
        success: true,
        message: "No station configurations with enabled notifications",
      });
    }

    const safeStationId = sanitizeSqlIdentifier(station_id, "station_id").toLowerCase();
    const measurements = await pool.query(
      `SELECT * FROM tb_buoy_${safeStationId}_measurements
     WHERE station_id = $1
     ORDER BY datetime DESC
     LIMIT 1`,
      [station_id],
    );

    if (measurements.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: `No measurement data available for station ${station_id}`,
      });
    }

    const notifications = await pool.query(
      `SELECT * FROM tb_event_notifications
     WHERE $1 = ANY(station_id) AND enabled = $2`,
      [station_id, "true"],
    );

    if (notifications.rows.length === 0) {
      return res.status(200).json({
        success: true,
        message: `No enabled notifications for station ${station_id}`,
      });
    }

    const haversineDistanceAndDirection = function (
      loc1 = [0, 0],
      loc2 = [0, 0],
    ) {
      const toRadians = (degree) => degree * (Math.PI / 180);
      const toDegrees = (radian) => radian * (180 / Math.PI);

      const R = 6371e3; // Radius of Earth in meters
      const φ1 = toRadians(loc1[1]);
      const φ2 = toRadians(loc2[1]);
      const Δφ = toRadians(loc2[1] - loc1[1]);
      const Δλ = toRadians(loc2[0] - loc1[0]);

      // Haversine formula to calculate distance
      const a =
        Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
        Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
      const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      const distance = R * c; // Distance in meters

      // Calculate the initial bearing (direction) in radians
      const x = Math.sin(Δλ) * Math.cos(φ2);
      const y =
        Math.cos(φ1) * Math.sin(φ2) -
        Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
      let bearing = Math.atan2(x, y);

      // Convert bearing from radians to degrees
      bearing = toDegrees(bearing);

      // Normalize the bearing to be between 0 and 360 degrees
      bearing = (bearing + 360) % 360;

      // Map bearing to cardinal direction
      const directions = [
        { min: 0, max: 22.5, direction: "N" },
        { min: 22.5, max: 67.5, direction: "NE" },
        { min: 67.5, max: 112.5, direction: "E" },
        { min: 112.5, max: 157.5, direction: "SE" },
        { min: 157.5, max: 202.5, direction: "S" },
        { min: 202.5, max: 247.5, direction: "SW" },
        { min: 247.5, max: 292.5, direction: "W" },
        { min: 292.5, max: 337.5, direction: "NW" },
        { min: 337.5, max: 360, direction: "N" },
      ];

      let direction = "N"; // Default value
      for (const dir of directions) {
        if (bearing >= dir.min && bearing < dir.max) {
          direction = dir.direction;
          break;
        }
      }

      return { distance, direction };
    };

    const { distance, direction } = haversineDistanceAndDirection(
      [stationConfigs.rows[0].lat_dd, stationConfigs.rows[0].lon_dd],
      [measurements.rows[0].lat, measurements.rows[0].lon],
    );

    if (distance > stationConfigs.rows[0].danger) {
      for (let i = 0; i < notifications.rows.length; i++) {
        const emailSubject = `🚨 URGENT: BUOY DRIFT ALERT – ${stationConfigs.rows[0].station_name}`;
        const emailBody = `
Dear Team,

ALERT – BUOY DRIFT DETECTED

Please take immediate action regarding the following buoy drift incident reported by the TEMS system:

Station Name: ${stationConfigs.rows[0].station_name}

Drifted Distance: ${distance.toFixed(2)} meters

Drifted Direction: ${direction}

Current Position: ${measurements.rows[0].lat}, ${measurements.rows[0].lon}

Time of Detection: ${new Date().toISOString()}

Kindly investigate the situation at the earliest and initiate necessary corrective measures.

Best regards,
TEMS Monitoring System
      `;
        await sendEmail(
          notifications.rows[i].user_email,
          emailSubject,
          emailBody,
        );
      }
    } else if (distance > stationConfigs.rows[0].warning) {
      for (let i = 0; i < notifications.rows.length; i++) {
        const emailSubject = `⚠️ WARNING: BUOY DRIFT ALERT – ${stationConfigs.rows[0].station_name}`;
        const emailBody = `
Dear Team,

WARNING – BUOY DRIFT DETECTED

Please be advised of the following buoy drift incident reported by the TEMS system:

Station Name: ${stationConfigs.rows[0].station_name}

Drifted Distance: ${distance.toFixed(2)} meters

Drifted Direction: ${direction}

Current Position: ${measurements.rows[0].lat}, ${measurements.rows[0].lon}

Time of Detection: ${new Date().toISOString()}

Please monitor the situation and take appropriate action if necessary.

Best regards,
TEMS Monitoring System
      `;
        await sendEmail(
          notifications.rows[i].user_email,
          emailSubject,
          emailBody,
        );
      }
    } else {
      return res.status(204).json({
        success: true,
        message: `No notifications sent for station ${station_id}`,
      });
    }

    return res.status(200).json({
      success: true,
      message: `Notifications sent for station ${station_id}`,
    });
  } catch (error) {
    console.error("Notification processing error:", error);
    res.status(500).json({
      success: false,
      error: "Internal server error",
      details: error.message,
    });
  }
};

const saveLogs = async (req, res) => {
  try {
    const fs = require("fs");
    const path = require("path");
    const logFilePath = path.join(__dirname, "activity_logs.txt");

    if (!fs.existsSync(logFilePath)) {
      return res
        .status(200)
        .json({ success: true, message: "No logs file found" });
    }

    const logs = fs
      .readFileSync(logFilePath, "utf8")
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => JSON.parse(line));

    if (logs.length === 0) {
      return res
        .status(200)
        .json({ success: true, message: "No logs to process" });
    }

    const insertQuery = `
          INSERT INTO public.tb_activity_logs (log, timestamp, "performedBy", code, filepath)
          VALUES ($1, $2, $3, $4, $5)
      `;

    for (let i = 0; i < logs.length; i++) {
      const log = logs[i];
      console.log(log);
      await pool.query(insertQuery, [
        log.activity,
        log.timestamp,
        log.userId,
        log.statusCode || null,
        log.filePath || null,
      ]);
    }

    fs.writeFileSync(logFilePath, "");

    res.status(200).json({
      success: true,
      message: `${logs.length} logs inserted successfully`,
    });
  } catch (error) {
    console.error("Error saving logs:", error);
    res.status(500).json({
      success: false,
      message: "Failed to save logs",
      error: error.message,
    });
  }
};

const updateBins = async (req, res) => {
  const { bins } = req.body;
  // bins = [{ id: 1, value: 'New Value 1' }, { id: 2, value: 'New Value 2' }, ...]

  if (!Array.isArray(bins) || bins.length === 0) {
    return res.status(400).json({ error: "Invalid bins array" });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    for (const bin of bins) {
      await client.query(`UPDATE tb_bins SET value = $1 WHERE id = $2`, [
        bin.value,
        bin.id,
      ]);
    }

    await client.query("COMMIT");
    logAppEvent({
      level: "INFO",
      category: "SENSOR_CONFIG",
      action: "BINS_UPDATED",
      message: `Updated ${bins.length} ADCP bin configuration(s)`,
      req,
      status: 200,
      details: { bins },
    });
    res.status(200).json({ message: "Bins updated successfully" });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Error updating bins:", err);
    res.status(500).json({ error: "Update failed" });
  } finally {
    client.release();
  }
};

const getBins = async (req, res) => {
  console.log("Received request to binData");

  try {
    const result = await pool.query("SELECT * FROM tb_bins ORDER BY id ASC");
    console.log("Query successful:", result.rows);
    res.json(result.rows);
  } catch (err) {
    console.error("Error fetching Bins data:", err.message);
    res.status(500).json({ error: err.message });
  }
};

module.exports = {
  getStationConfig,
  getAllSensorData,
  getAllSensorDatabyStation,
  getSensorDataByDate,
  getSensorDataByStationAndDate,
  getSensorDataByMultipleStationsAndDate,
  getMetrologicalData,
  getHomeConfig,
  UpdateHomeConfig,
  addStation,
  editStation,
  insertSensorConfigs,
  getSensorConfig,
  updateSensorConfig,
  fetchUser,
  addUser,
  updateUser,
  deleteUser,
  resetPassword,
  addRole,
  fetchRole,
  updateRole,
  deleteRole,
  fetchDesignation,
  addDesignation,
  deleteDesignation,
  loginUser,
  refreshSession,
  logoutUser,
  getCurrentUser,
  requestPasswordOtp,
  verifyPasswordOtp,
  resetPasswordWithOtp,
  checkEmail,
  checkUsername,
  getSensorDataForHealth,
  getLastSensorData,
  getAllNotifications,
  addNotification,
  deleteNotification,
  updateNotification,
  updateNotificationStatus,
  checkAndTriggerNotifications,
  saveLogs,
  updateBins,
  getBins,
};
