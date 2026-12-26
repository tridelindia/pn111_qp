#!/usr/bin/env python3
"""
================================================================================
 Qatar Marine Monitoring - Local Folder Buoy Data Ingestion Service
================================================================================
Continuously watches local station folders under WATCH_ROOT (/home/buoys_data)
for new Campbell Scientific TOA5 CSV files and inserts records into PostgreSQL.

Station Folder to Database Table Mapping:
  - /home/buoys_data/M10 -> Table 'tb_buoy_m10_measurements'
  - /home/buoys_data/M22 -> Table 'tb_buoy_m22_measurements'
  - /home/buoys_data/M29 -> Table 'tb_buoy_m29_measurements'
  - /home/buoys_data/M40 -> Table 'tb_buoy_m40_measurements'
  - /home/buoys_data/MX  -> Table 'tb_buoy_mx_measurements'

Tracking files (stored in SCRIPT_DIR):
  - processed.txt : valid files whose records were inserted into DB
  - invalid.txt   : corrupted/empty/non-TOA5 files (skipped so service never stalls)
  - issue.txt     : valid CSV format but DB insert failed

Separated Log Files (stored in SCRIPT_DIR/logs/):
  - output.log  : successful file processing & DB insert counts
  - error.log   : errors, invalid files, DB failures, and tracebacks
  - service.log : watcher startup, polling, skipped files, and lifecycle events
================================================================================
"""

import os
import sys
import csv
import time
import signal
import logging
from logging.handlers import RotatingFileHandler
from datetime import datetime, timezone
import psycopg2
from psycopg2 import sql

# ==============================================================================
# CONFIGURATION
# ==============================================================================

# 1. Local Folder Path to Watch
WATCH_ROOT = os.environ.get('BUOYS_DATA_DIR', '/home/buoys_data')

# How often (seconds) to scan WATCH_ROOT for new files, and how long a file's
# size/mtime must remain unchanged before reading (prevents reading partial uploads).
POLL_INTERVAL_SECONDS = float(os.environ.get('POLL_INTERVAL', 2.0))
FILE_STABILITY_SECONDS = float(os.environ.get('FILE_STABILITY_SECONDS', 1.5))

# 2. Database Connection Credentials (edit here or pass via environment variables)
DB_CONFIG = {
    'host': os.environ.get('DB_HOST', 'localhost'),
    'port': int(os.environ.get('DB_PORT', 5433)),
    'database': os.environ.get('DB_NAME', 'db_terra_qatar'),
    'user': os.environ.get('DB_USER', 'postgres'),
    'password': os.environ.get('DB_PASSWORD', 'Tridel@qp@2025')
}

# 3. Station Folder to Database Table Mapping
STATION_MAPPINGS = {
    'M10': {
        'folder': 'M10',
        'table': 'tb_buoy_m10_measurements',
        'default_lat': 25.40786111,
        'default_lon': 51.54919444,
    },
    'M22': {
        'folder': 'M22',
        'table': 'tb_buoy_m22_measurements',
        'default_lat': 25.38772222,
        'default_lon': 51.54263889,
    },
    'M29': {
        'folder': 'M29',
        'table': 'tb_buoy_m29_measurements',
        'default_lat': 25.44044444,
        'default_lon': 51.54527778,
    },
    'M40': {
        'folder': 'M40',
        'table': 'tb_buoy_m40_measurements',
        'default_lat': 25.42191667,
        'default_lon': 51.52358333,
    },
    'MX': {
        'folder': 'MX',
        'table': 'tb_buoy_mx_measurements',
        'default_lat': 25.44875000,
        'default_lon': 51.56758333,
    },
}

# 4. CSV Column to DB Column Mapping Dictionary
COLUMN_MAP = {
    # System / Power / Positioning
    'Batt_Volt_Min': ['battery'],
    'Volt': ['battery'],
    'Lat': ['lat'],
    'Longt': ['lon'],

    # Meteorology
    'CC_Win_Spd': ['wind_speed', 'windspeed'],
    'CC_Win_Dir': ['wind_direction_deg'],
    'CC_Win_Spd_Max': ['wind_gust'],
    'Air_Temp_Avg': ['temperature_deg'],
    'Rl_Hum_Avg': ['rh_percent'],
    'Pressure_Avg': ['bp_hpa'],
    'Sol_Rad_Avg': ['global_radiation', 'global'],
    'Rain_mm_Tot': ['rain_mm'],
    'Avg_visi': ['visibility', 'visibility_nm'],
    'Ins_visi': ['visibility', 'visibility_nm'],

    # Water Quality
    'WTemp_C': ['water_temperature'],
    'SpCond_uScm': ['conductivity'],
    'Sal_PSU': ['salinity'],
    'pH': ['ph'],
    'DO_mgL': ['dissolved_oxygen'],
    'Turb_NTU': ['turbidity'],
    'Chl_ugL': ['chlorophyll_a'],
    'Sun_Hrs': ['sun_hrs'],
    'BGA_ppb': ['phycoerythrin'],
    'Fluor_ppb': ['fluorescein_dye'],

    # MicroFLU
    'Oil_mgL': ['oil_in_water'],
    'HC_proc': ['pah'],
    'HC_Avg': ['pah'],
    'HC': ['pah'],

    # Oceanographic Wave Parameters
    'Heading': ['wave_heading'],
    'Hs': ['wave_height'],
    'Hmax': ['hmax'],
    'Havg': ['havg'],
    'Tzc': ['tzc'],
    'Tmean': ['tmean'],
    'AveragePeriodAPD': ['tm02'],
    'DominantPeriodFW': ['dominant_time_period_fw'],
    'WaveDirectionFW': ['wave_direction_fw', 'wave_direction'],
    'MeanWaveDir': ['mean_wave_direction'],

    # Additional Oceanographic Wave & Tilt Dynamics Parameters
    'Pmax': ['pmax'],
    'AveragePeriodTe': ['average_period_te'],
    'Hm0': ['hm0'],
    'Hm1': ['hm1'],
    'Tpeak': ['tpeak', 'tp'],
    'Epsilon': ['epslion', 'epsilon'],
    'H3eps': ['h3_eps'],
    'H2': ['h2'],
    'T2': ['t2'],
    'H3': ['h3'],
    'T3': ['t3'],
    'H10': ['h10'],
    'T10': ['t10'],
    'HmaxZC': ['hmax_zc'],
    'Hmaxzc': ['hmax_zc'],
    'Hmax_zc': ['hmax_zc'],
    'RmsTilt': ['rms_tilt'],
    'Rmstilt': ['rms_tilt'],
    'Rms_tilt': ['rms_tilt'],
    'MaxTilt': ['max_tilt'],

    # ADCP Current Profiler Bins (1 to 5)
    'Cell_1_Speed': ['current_speed_bin_1'],
    'Cell_1_Dir': ['current_direction_bin_1'],
    'Cell_2_Speed': ['current_speed_bin_2'],
    'Cell_2_Dir': ['current_direction_bin_2'],
    'Cell_3_Speed': ['current_speed_bin_3'],
    'Cell_3_Dir': ['current_direction_bin_3'],
    'Cell_4_Speed': ['current_speed_bin_4'],
    'Cell_4_Dir': ['current_direction_bin_4'],
    'Cell_5_Speed': ['current_speed_bin_5'],
    'Cell_5_Dir': ['current_direction_bin_5'],

    'Leak_Max': ['leak_detection'],
    'Intrusion_Max': ['intrusion_detection'],
}

# Base Paths
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
LOG_DIR = os.environ.get('LOG_DIR', os.path.join(SCRIPT_DIR, 'logs'))
PROCESSED_FILE = os.path.join(SCRIPT_DIR, "processed.txt")
INVALID_FILE = os.path.join(SCRIPT_DIR, "invalid.txt")
ISSUE_FILE = os.path.join(SCRIPT_DIR, "issue.txt")


# ==============================================================================
# SEPARATED LOGGING SETUP (output.log, error.log, service.log)
# ==============================================================================
def setup_loggers():
    os.makedirs(LOG_DIR, exist_ok=True)
    formatter = logging.Formatter(
        '%(asctime)s [%(levelname)s] %(message)s',
        datefmt='%Y-%m-%d %H:%M:%S'
    )

    # 1. Service / general operational logger -> logs/service.log + stdout
    service_logger = logging.getLogger("BuoyService")
    service_logger.setLevel(logging.INFO)
    service_logger.propagate = False

    svc_handler = RotatingFileHandler(
        os.path.join(LOG_DIR, "service.log"),
        maxBytes=10 * 1024 * 1024,
        backupCount=5,
        encoding='utf-8'
    )
    svc_handler.setFormatter(formatter)
    service_logger.addHandler(svc_handler)

    stdout_handler = logging.StreamHandler(sys.stdout)
    stdout_handler.setFormatter(formatter)
    service_logger.addHandler(stdout_handler)

    # 2. Output / ingestion success logger -> logs/output.log + stdout
    output_logger = logging.getLogger("BuoyOutput")
    output_logger.setLevel(logging.INFO)
    output_logger.propagate = False

    out_handler = RotatingFileHandler(
        os.path.join(LOG_DIR, "output.log"),
        maxBytes=10 * 1024 * 1024,
        backupCount=5,
        encoding='utf-8'
    )
    out_handler.setFormatter(formatter)
    output_logger.addHandler(out_handler)
    output_logger.addHandler(stdout_handler)

    # 3. Error logger -> logs/error.log + stderr
    error_logger = logging.getLogger("BuoyError")
    error_logger.setLevel(logging.ERROR)
    error_logger.propagate = False

    err_handler = RotatingFileHandler(
        os.path.join(LOG_DIR, "error.log"),
        maxBytes=10 * 1024 * 1024,
        backupCount=5,
        encoding='utf-8'
    )
    err_handler.setFormatter(formatter)
    error_logger.addHandler(err_handler)

    stderr_handler = logging.StreamHandler(sys.stderr)
    stderr_handler.setFormatter(formatter)
    error_logger.addHandler(stderr_handler)

    return service_logger, output_logger, error_logger


service_log, output_log, error_log = setup_loggers()

service_running = True


def handle_shutdown(signum, frame):
    global service_running
    service_log.info("Received exit signal (%s). Stopping service gracefully...", signum)
    service_running = False


signal.signal(signal.SIGINT, handle_shutdown)
signal.signal(signal.SIGTERM, handle_shutdown)


def rel_key_clean(p):
    return p.replace('\\', '/')


# ==============================================================================
# TRACKING MANAGER
# ==============================================================================
class TrackingManager:
    """Tracks files across processed.txt, invalid.txt, and issue.txt."""

    def __init__(self, processed_path, invalid_path, issue_path):
        self.processed_path = processed_path
        self.invalid_path = invalid_path
        self.issue_path = issue_path

        for p in (self.processed_path, self.invalid_path, self.issue_path):
            if not os.path.exists(p):
                with open(p, 'w', encoding='utf-8'):
                    pass

        self.processed_set = self._load_file(self.processed_path)
        self.invalid_set = self._load_file(self.invalid_path)
        self.issue_set = self._load_file(self.issue_path)

    def _load_file(self, path):
        s = set()
        if os.path.exists(path):
            with open(path, 'r', encoding='utf-8', errors='ignore') as f:
                for line in f:
                    entry = line.strip().split('|')[0].strip()
                    if entry:
                        s.add(rel_key_clean(entry))
        return s

    def is_known(self, rel_path):
        key = rel_key_clean(rel_path)
        return key in self.processed_set or key in self.invalid_set

    def mark_processed(self, rel_path):
        key = rel_key_clean(rel_path)
        self.processed_set.add(key)
        with open(self.processed_path, 'a', encoding='utf-8') as f:
            f.write(f"{key}\n")
        self._remove_from_issue(key)

    def mark_invalid(self, rel_path, reason="Invalid format"):
        key = rel_key_clean(rel_path)
        self.invalid_set.add(key)
        ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with open(self.invalid_path, 'a', encoding='utf-8') as f:
            f.write(f"{key} | {ts} | {reason}\n")

    def mark_issue(self, rel_path, reason="DB Insert Failed"):
        key = rel_key_clean(rel_path)
        self.issue_set.add(key)
        ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with open(self.issue_path, 'a', encoding='utf-8') as f:
            f.write(f"{key} | {ts} | {reason}\n")

    def _remove_from_issue(self, rel_path):
        key = rel_key_clean(rel_path)
        if key in self.issue_set:
            self.issue_set.discard(key)
            if os.path.exists(self.issue_path):
                with open(self.issue_path, 'r', encoding='utf-8', errors='ignore') as f:
                    lines = f.readlines()
                with open(self.issue_path, 'w', encoding='utf-8') as f:
                    for line in lines:
                        entry = rel_key_clean(line.strip().split('|')[0].strip())
                        if entry != key:
                            f.write(line)


# ==============================================================================
# CSV PARSER
# ==============================================================================
class BuoyCSVParser:
    """Validates and parses Campbell Scientific TOA5 CSV files."""

    @staticmethod
    def clean_number(val):
        if val is None:
            return None
        s = str(val).strip().strip('"').strip("'")
        if not s or s.upper() in ('NAN', 'INF', '-INF', 'NULL', 'NONE'):
            return None
        try:
            return float(s)
        except ValueError:
            return s

    @classmethod
    def parse(cls, file_path, station_id, default_lat, default_lon):
        if not os.path.exists(file_path):
            return 'INVALID', 'File not found'

        file_size = os.path.getsize(file_path)
        if file_size == 0:
            return 'INVALID', 'Empty file (0 bytes)'

        if file_size < 30:
            return 'INVALID', f'File size too small ({file_size} bytes)'

        with open(file_path, 'r', encoding='utf-8', errors='replace') as f:
            reader = csv.reader(f)
            try:
                _line1_meta = next(reader)
                line2_headers = next(reader)
                _line3_units = next(reader)
                _line4_proc = next(reader)
            except StopIteration:
                return 'INVALID', 'Truncated header lines'

            if not line2_headers or 'TIMESTAMP' not in line2_headers:
                return 'INVALID', 'Missing TIMESTAMP column in header'

            ts_idx = line2_headers.index('TIMESTAMP')
            data_rows = list(reader)

            if not data_rows:
                return 'INVALID', 'No data rows found below headers'

            records = []
            for row in data_rows:
                if not row or len(row) <= ts_idx:
                    continue

                ts_str = row[ts_idx].strip().strip('"')
                dt = None
                for fmt in ('%Y-%m-%d %H:%M:%S', '%Y-%m-%d %H:%M:%S.%f', '%Y/%m/%d %H:%M:%S'):
                    try:
                        dt = datetime.strptime(ts_str, fmt)
                        break
                    except ValueError:
                        pass

                if dt is None:
                    continue

                record = {
                    'station_id': station_id,
                    'datetime': dt,
                    'timestamp': dt.replace(tzinfo=timezone.utc),
                    'lat': default_lat,
                    'lon': default_lon,
                }

                for col_name, raw_val in zip(line2_headers, row):
                    col_key = col_name.strip().strip('"') if col_name else ''
                    cleaned = cls.clean_number(raw_val)
                    if cleaned is not None:
                        fields = COLUMN_MAP.get(col_key)
                        if not fields:
                            col_key_lower = col_key.lower()
                            for k, v in COLUMN_MAP.items():
                                if k.lower() == col_key_lower:
                                    fields = v
                                    break
                        if fields:
                            for db_field in fields:
                                record[db_field] = cleaned

                # If temperature_deg not set from air temp, fallback to PTemp_C if available
                if ('temperature_deg' not in record or record['temperature_deg'] is None) and 'PTemp_C' in line2_headers:
                    pt_idx = line2_headers.index('PTemp_C')
                    if pt_idx < len(row):
                        pt_val = cls.clean_number(row[pt_idx])
                        if pt_val is not None:
                            record['temperature_deg'] = pt_val

                records.append(record)

            if not records:
                return 'INVALID', 'No valid timestamp data rows found'

            return 'OK', records


# ==============================================================================
# DATABASE MANAGER
# ==============================================================================
class DatabaseManager:
    """Manages PostgreSQL connection and table inserts."""

    def __init__(self, config):
        self.config = config
        self.conn = None
        self.cols_cache = {}

    def get_conn(self):
        if self.conn is not None and self.conn.closed == 0:
            try:
                with self.conn.cursor() as cur:
                    cur.execute("SELECT 1")
                return self.conn
            except Exception:
                self.reset_conn()

        self.conn = psycopg2.connect(**self.config)
        self.conn.autocommit = False
        return self.conn

    def reset_conn(self):
        self.close()
        self.cols_cache.clear()

    def get_columns(self, table_name):
        if table_name not in self.cols_cache:
            conn = self.get_conn()
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT column_name FROM information_schema.columns
                    WHERE table_name = %s AND column_name != 'id'
                """, (table_name,))
                self.cols_cache[table_name] = set(r[0] for r in cur.fetchall())
        return self.cols_cache[table_name]

    def record_exists(self, table_name, station_id, dt):
        conn = self.get_conn()
        with conn.cursor() as cur:
            cur.execute(
                sql.SQL("SELECT 1 FROM {tbl} WHERE station_id = %s AND datetime = %s LIMIT 1")
                .format(tbl=sql.Identifier(table_name)),
                (station_id, dt)
            )
            return cur.fetchone() is not None

    def insert_records(self, table_name, records):
        if not records:
            return 0

        conn = self.get_conn()
        valid_cols = self.get_columns(table_name)
        inserted = 0

        try:
            with conn.cursor() as cur:
                for rec in records:
                    st_id = rec.get('station_id')
                    dt = rec.get('datetime')

                    if self.record_exists(table_name, st_id, dt):
                        continue

                    row = {k: v for k, v in rec.items() if k in valid_cols and v is not None}
                    if not row:
                        continue

                    cols = list(row.keys())
                    vals = [row[c] for c in cols]

                    insert_query = sql.SQL("""
                        INSERT INTO {tbl} ({fields})
                        VALUES ({placeholders})
                    """).format(
                        tbl=sql.Identifier(table_name),
                        fields=sql.SQL(', ').join(map(sql.Identifier, cols)),
                        placeholders=sql.SQL(', ').join(sql.Placeholder() * len(cols))
                    )
                    cur.execute(insert_query, vals)
                    inserted += 1

            conn.commit()
            return inserted
        except Exception:
            try:
                conn.rollback()
            except Exception:
                pass
            self.reset_conn()
            raise

    def close(self):
        if self.conn and self.conn.closed == 0:
            try:
                self.conn.close()
            except Exception:
                pass
        self.conn = None


# ==============================================================================
# LOCAL FOLDER WATCHER & PROCESSOR
# ==============================================================================
class LocalFolderProcessor:
    """Watches station directories under WATCH_ROOT and processes new CSV files."""

    def __init__(self, watch_root, tracker, db_manager):
        self.watch_root = watch_root
        self.tracker = tracker
        self.db_manager = db_manager
        self._pending_stability = {}  # file_path -> (size, mtime, first_seen_monotonic)

    def _is_file_stable(self, file_path, station_name, fname):
        """Ensure file size and mtime haven't changed recently (upload finished)."""
        try:
            stat = os.stat(file_path)
        except OSError as e:
            error_log.error("[%s] Cannot stat '%s': %s", station_name, fname, e)
            self._pending_stability.pop(file_path, None)
            return False

        sig = (stat.st_size, stat.st_mtime)
        now_mono = time.monotonic()
        prev = self._pending_stability.get(file_path)

        if prev is None:
            service_log.info("[%s] Waiting %.1fs for file stability: %s",
                             station_name, FILE_STABILITY_SECONDS, fname)
            self._pending_stability[file_path] = (sig[0], sig[1], now_mono)
            return False

        if prev[0] != sig[0] or prev[1] != sig[1]:
            self._pending_stability[file_path] = (sig[0], sig[1], now_mono)
            return False

        if now_mono - prev[2] >= FILE_STABILITY_SECONDS:
            self._pending_stability.pop(file_path, None)
            return True

        return False

    def _find_csv_files(self, station_dir):
        """Recursively find all .csv/.CSV files under station_dir."""
        found = []
        for root, _dirs, files in os.walk(station_dir):
            for fname in files:
                if fname.lower().endswith('.csv'):
                    found.append(os.path.join(root, fname))
        found.sort()
        return found

    def scan_once(self):
        """Scan all configured station folders and process any new stable CSV files."""
        total_inserted = 0

        for station_name, config in STATION_MAPPINGS.items():
            folder_name = config['folder']
            table_name = config['table']
            default_lat = config['default_lat']
            default_lon = config['default_lon']

            station_dir = os.path.join(self.watch_root, folder_name)
            if not os.path.isdir(station_dir):
                continue

            all_files = self._find_csv_files(station_dir)
            for file_path in all_files:
                fname = os.path.basename(file_path)
                rel_sub = os.path.relpath(file_path, station_dir)
                rel_key = rel_key_clean(f"{folder_name}/{rel_sub}")

                if self.tracker.is_known(rel_key):
                    continue

                if not self._is_file_stable(file_path, station_name, rel_sub):
                    continue

                service_log.info("[%s] Processing new file: %s (target: %s)", station_name, rel_sub, table_name)

                try:
                    status, result = BuoyCSVParser.parse(file_path, station_name, default_lat, default_lon)
                except Exception as parse_err:
                    error_log.exception("[%s] Unexpected parse error for %s: %s", station_name, fname, parse_err)
                    self.tracker.mark_invalid(rel_key, f"Parse exception: {parse_err}")
                    # Exit non-zero so systemd restarts cleanly without stalling
                    raise

                if status == 'INVALID':
                    reason = result
                    error_log.error("[%s] Invalid file '%s': %s (recorded in invalid.txt)", station_name, fname, reason)
                    self.tracker.mark_invalid(rel_key, reason)
                    continue

                records = result
                try:
                    inserted = self.db_manager.insert_records(table_name, records)
                    self.tracker.mark_processed(rel_key)
                    output_log.info(
                        "[%s] SUCCESS: '%s' -> inserted %d/%d records into %s",
                        station_name, fname, inserted, len(records), table_name
                    )
                    total_inserted += inserted
                except Exception as db_err:
                    error_log.exception(
                        "[%s] DB insert failed for '%s' into %s: %s",
                        station_name, fname, table_name, db_err
                    )
                    self.tracker.mark_issue(rel_key, f"DB Error: {db_err}")
                    # Re-raise so systemd stops and restarts immediately without pausing
                    raise

        return total_inserted


def main():
    service_log.info("=" * 72)
    service_log.info("QATAR BUOY LOCAL FOLDER INGESTION SERVICE STARTING")
    service_log.info("Watch Root      : %s", WATCH_ROOT)
    service_log.info("Target Database : %s @ %s:%s (user: %s)",
                     DB_CONFIG['database'], DB_CONFIG['host'], DB_CONFIG['port'], DB_CONFIG['user'])
    service_log.info("Poll Interval   : %.1fs | Stability Wait: %.1fs",
                     POLL_INTERVAL_SECONDS, FILE_STABILITY_SECONDS)
    service_log.info("Logs Directory  : %s (output.log, error.log, service.log)", LOG_DIR)
    for st_name, cfg in STATION_MAPPINGS.items():
        service_log.info("  Station %-4s -> %s/%s -> %s", st_name, WATCH_ROOT, cfg['folder'], cfg['table'])
    service_log.info("=" * 72)

    if not os.path.isdir(WATCH_ROOT):
        error_log.error("Watch directory does not exist: %s", WATCH_ROOT)
        sys.exit(1)

    tracker = TrackingManager(PROCESSED_FILE, INVALID_FILE, ISSUE_FILE)
    db_manager = DatabaseManager(DB_CONFIG)
    processor = LocalFolderProcessor(WATCH_ROOT, tracker, db_manager)

    exit_code = 0
    try:
        while service_running:
            processor.scan_once()
            time.sleep(POLL_INTERVAL_SECONDS)
    except KeyboardInterrupt:
        service_log.info("Interrupted by user.")
    except Exception as fatal_err:
        error_log.exception("Fatal error encountered; exiting so systemd can restart service: %s", fatal_err)
        exit_code = 1
    finally:
        db_manager.close()
        service_log.info("Service stopped (exit_code=%d).", exit_code)

    sys.exit(exit_code)


if __name__ == '__main__':
    main()
