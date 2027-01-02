#!/usr/bin/env python3
"""
Hourly Camera Image Cleanup Script
===================================
Scans /mnt/buoys_data/camera and keeps only 6 images per hour
(closest to :00, :10, :20, :30, :40, :50) for completed hours.
Deletes all other .jpg/.jpeg/.png files in those completed hours.
"""

import os
import re
from datetime import datetime
from collections import defaultdict

CAMERA_ROOT = os.environ.get("CAMERA_IMAGE_ROOT", "/mnt/buoys_data/camera")
TARGET_MINUTES = [0, 10, 20, 30, 40, 50]
IGNORED_DIRS = {"DVRWorkDirectory", "@eaDir", ".git"}
VALID_EXTS = {".jpg", ".jpeg", ".png"}
TS_PATTERN = re.compile(r"(\d{14})")  # matches YYYYMMDDHHMMSS in filename


def get_image_datetime(file_path, fname):
    match = TS_PATTERN.search(fname)
    if match:
        try:
            return datetime.strptime(match.group(1), "%Y%m%d%H%M%S")
        except ValueError:
            pass
    return datetime.fromtimestamp(os.path.getmtime(file_path))


def cleanup_camera_folder():
    if not os.path.isdir(CAMERA_ROOT):
        print(f"[Cleanup] Camera root not found: {CAMERA_ROOT}")
        return

    current_hour_key = datetime.now().strftime("%Y-%m-%d %H")
    # Group files by (station_dir, date_hour_key)
    grouped = defaultdict(list)

    for root, dirs, files in os.walk(CAMERA_ROOT):
        dirs[:] = [d for d in dirs if d not in IGNORED_DIRS and not d.startswith(".")]
        for fname in files:
            if fname.startswith(".") or fname.startswith("$"):
                continue
            if os.path.splitext(fname)[1].lower() not in VALID_EXTS:
                continue

            full_path = os.path.join(root, fname)
            dt = get_image_datetime(full_path, fname)
            hour_key = dt.strftime("%Y-%m-%d %H")

            # Skip the current in-progress hour
            if hour_key == current_hour_key:
                continue

            rel_parts = os.path.relpath(full_path, CAMERA_ROOT).split(os.sep)
            station_key = rel_parts[0]
            grouped[(station_key, hour_key)].append((dt, full_path))

    kept_count = 0
    deleted_count = 0

    for (station_key, hour_key), items in grouped.items():
        keep_paths = set()
        for target_min in TARGET_MINUTES:
            # Pick the single image closest to target_min:00
            best_dt, best_path = min(
                items,
                key=lambda item: abs((item[0].minute * 60 + item[0].second) - (target_min * 60))
            )
            keep_paths.add(best_path)

        kept_count += len(keep_paths)
        for _dt, path in items:
            if path not in keep_paths:
                try:
                    os.remove(path)
                    deleted_count += 1
                except OSError as err:
                    print(f"[Cleanup] Failed to delete {path}: {err}")

    print(f"[{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] Cleanup done: kept {kept_count}, deleted {deleted_count}")


if __name__ == "__main__":
    cleanup_camera_folder()
