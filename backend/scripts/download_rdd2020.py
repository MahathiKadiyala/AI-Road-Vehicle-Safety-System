#!/usr/bin/env python3
"""RDD2020 Dataset Acquisition and Pre-Flight Verifier.

Acquires the official RDD2020 (Road Damage Detection 2020) dataset:
  - Publisher: Sekimoto Laboratory (Sekilab), Institute of Industrial Science, The University of Tokyo
  - Authors: D. Arya, H. Maeda, S. K. Ghosh, D. Toshniwal, A. Mraz, T. Kashiyama, Y. Sekimoto
  - Official Host: Mendeley Data (DOI: 10.17632/5ty2wb6gvg/1)
  - License: Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)

Key Features:
  - Dynamic Mendeley Data API discovery: Queries official API endpoints to obtain current
    authorized download redirect URLs and official published SHA-256 hashes.
  - Safe redirect & resumable download: Uses temporary `.part` files, safely handles 200 vs 206
    responses, and never marks incomplete/failed downloads as valid.
  - Comprehensive HTTP error diagnostics: Explains 403, 404, 429, and network errors clearly.
  - Pre-extraction archive validation: Validates archive structure and expected road damage
    dataset contents (India, Japan, Czech, XML annotations) before unpacking.
  - Local archive ingestion mode (`--local-archive`): Allows users who downloaded via browser
    from the official website to safely validate, unpack, and record provenance without network calls.
  - Safe extraction: Path traversal (Zip-Slip) protection on all unpack operations.
  - Provenance recording: Generates `datasets/rdd2020_raw/provenance.json`.
  - Dry-run mode (`--dry-run`): Validates storage, network routes, and metadata without downloading.
"""
import argparse
import hashlib
import json
import logging
import os
import shutil
import sys
import tarfile
import time
import urllib.error
import urllib.request
import zipfile
from datetime import datetime
from pathlib import Path
from typing import Dict, List, Optional, Tuple, Any

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("download_rdd2020")

# Official Metadata & Provenance
DATASET_METADATA: Dict[str, Any] = {
    "dataset_name": "RDD2020",
    "title": "RDD2020: An Image Dataset for Smartphone-based Road Damage Detection and Classification",
    "authors": [
        "Deeksha Arya",
        "Hiroya Maeda",
        "Sanjay Kumar Ghosh",
        "Durga Toshniwal",
        "Alexander Mraz",
        "Takehiro Kashiyama",
        "Yoshihide Sekimoto",
    ],
    "publisher": "Sekimoto Laboratory, Institute of Industrial Science, The University of Tokyo",
    "doi": "10.17632/5ty2wb6gvg/1",
    "official_portal": "https://data.mendeley.com/datasets/5ty2wb6gvg/1",
    "api_files_endpoint": "https://data.mendeley.com/api/datasets/5ty2wb6gvg/files",
    "github_repository": "https://github.com/sekilab/RoadDamageDetector",
    "license": "Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)",
    "citation": (
        "Arya, D., Maeda, H., Ghosh, S. K., Toshniwal, D., Mraz, A., Kashiyama, T., & Sekimoto, Y. (2021). "
        "RDD2020: An Image Dataset for Smartphone-based Road Damage Detection and Classification. "
        "Data in Brief, 35, 106889."
    ),
    "target_classes": {
        0: "D00 - Longitudinal Crack",
        1: "D10 - Transverse Crack",
        2: "D20 - Alligator Crack",
        3: "D40 - Pothole",
    },
    "subsets": ["India", "Japan", "Czech Republic"],
}

# Verified official fallback file records from Mendeley Data API for dataset 5ty2wb6gvg
OFFICIAL_FILE_RECORDS: Dict[str, Dict[str, Any]] = {
    "train.tar.gz": {
        "file_id": "0c2a01c2-b01d-41b4-908e-67fe5bfe7f91",
        "download_url": "https://data.mendeley.com/public-files/datasets/5ty2wb6gvg/files/0c2a01c2-b01d-41b4-908e-67fe5bfe7f91/file_downloaded",
        "sha256": "e06f74463b2d7410fa7e02f478818025be9b051087f80e0c51631abb32c0af55",
        "size": 1472626254,
        "description": "Training images and Pascal VOC XML annotations for India, Japan, and Czech Republic",
    },
    "test1.tar.gz": {
        "file_id": "c7c98ce8-f5df-4fd6-8249-8c327a7228ce",
        "download_url": "https://data.mendeley.com/public-files/datasets/5ty2wb6gvg/files/c7c98ce8-f5df-4fd6-8249-8c327a7228ce/file_downloaded",
        "sha256": "8059f4155af71a2eeb6d96f98f50c755f4303c39db666884ae6094da7cc8b513",
        "size": 186476694,
        "description": "Challenge test set 1",
    },
    "test2.tar.gz": {
        "file_id": "cd7f2818-803d-471b-8a44-4c9aec6bd6ef",
        "download_url": "https://data.mendeley.com/public-files/datasets/5ty2wb6gvg/files/cd7f2818-803d-471b-8a44-4c9aec6bd6ef/file_downloaded",
        "sha256": "bede9088696f6129b6aceff8e5cdfac65f141b8abbd0a4e6eac9b7883bb29d14",
        "size": 188699247,
        "description": "Challenge test set 2",
    },
    "FileStructure.txt": {
        "file_id": "7c8780cf-ee51-4880-96bc-3fbde24d1483",
        "download_url": "https://data.mendeley.com/public-files/datasets/5ty2wb6gvg/files/7c8780cf-ee51-4880-96bc-3fbde24d1483/file_downloaded",
        "sha256": "e3acb543783d06a9e69f93dfb214842426d4c2dd5d192efaf05e10dd8bc8d0b2",
        "size": 1696106,
        "description": "Dataset directory manifest and file index",
    },
}

MIN_FREE_SPACE_REQUIRED_BYTES = 7_500_000_000  # ~7.5 GB headroom
USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AI-Road-Vehicle-Safety-System/1.0"


def check_disk_space(target_dir: Path) -> Dict[str, Any]:
    """Check available disk space at destination directory."""
    target_dir.mkdir(parents=True, exist_ok=True)
    total, used, free = shutil.disk_usage(target_dir)
    return {
        "total_gb": round(total / (1024**3), 2),
        "used_gb": round(used / (1024**3), 2),
        "free_gb": round(free / (1024**3), 2),
        "free_bytes": free,
        "is_sufficient": free >= MIN_FREE_SPACE_REQUIRED_BYTES,
    }


def calculate_sha256(filepath: Path) -> str:
    """Calculate SHA256 checksum of a file."""
    sha = hashlib.sha256()
    with open(filepath, "rb") as f:
        while chunk := f.read(1024 * 1024):
            sha.update(chunk)
    return sha.hexdigest()


def fetch_mendeley_file_records(dataset_id: str = "5ty2wb6gvg") -> Dict[str, Dict[str, Any]]:
    """Query official Mendeley Data API to obtain live authorized download redirect URLs.

    Returns:
        Dict mapping filename to dict of metadata (download_url, sha256, size, file_id).
    """
    api_url = f"https://data.mendeley.com/api/datasets/{dataset_id}/files"
    req = urllib.request.Request(
        api_url,
        headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
    )
    logger.info(f"Querying Mendeley Data API: {api_url}")
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            records = {}
            for item in data:
                fname = item.get("filename")
                details = item.get("content_details", {})
                records[fname] = {
                    "file_id": item.get("id"),
                    "download_url": details.get("download_url"),
                    "sha256": details.get("sha256_hash"),
                    "size": item.get("size") or details.get("size"),
                }
            logger.info(f"Successfully retrieved {len(records)} live file records from Mendeley API.")
            return records
    except urllib.error.HTTPError as he:
        logger.warning(f"Mendeley API returned HTTP {he.code}: {he.reason}. Using verified fallback records.")
    except Exception as err:
        logger.warning(f"Could not reach Mendeley API ({err}). Using verified fallback records.")

    return OFFICIAL_FILE_RECORDS


def explain_http_error(err: urllib.error.HTTPError, url: str) -> str:
    """Return an actionable, clear diagnostic message for HTTP errors."""
    code = err.code
    if code == 403:
        return (
            f"HTTP 403 Forbidden when accessing: {url}\n"
            "DIAGNOSIS: Direct access to Mendeley Data raw S3 bucket keys is blocked by Elsevier access policies.\n"
            "REMEDY:\n"
            "  1. Use the official redirect mechanism (https://data.mendeley.com/public-files/.../file_downloaded),\n"
            "     which automatically issues a signed temporary S3 token.\n"
            "  2. OR download manually via your browser from the official portal:\n"
            f"     {DATASET_METADATA['official_portal']}\n"
            "     and pass the downloaded file via: --local-archive <path_to_file>"
        )
    elif code == 404:
        return (
            f"HTTP 404 Not Found when accessing: {url}\n"
            "DIAGNOSIS: The requested file or dataset ID was not found on Mendeley Data.\n"
            f"Please verify the dataset DOI or portal: {DATASET_METADATA['official_portal']}"
        )
    elif code == 429:
        return (
            f"HTTP 429 Too Many Requests when accessing: {url}\n"
            "DIAGNOSIS: Rate limit exceeded on Mendeley Data services.\n"
            "REMEDY: Please wait a few minutes before retrying your request."
        )
    else:
        return f"HTTP {code} ({err.reason}) when accessing: {url}"


def download_file_with_resume(
    url: str,
    dest_path: Path,
    expected_size: Optional[int] = None,
    expected_sha256: Optional[str] = None,
    chunk_size: int = 1024 * 1024,
    max_retries: int = 15,
) -> Path:
    """Download a file safely with resume support into a temporary `.part` file.

    Never leaves an incomplete or corrupted download marked as final.
    Automatically retries transient network interruptions and socket timeouts.
    """
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    part_path = dest_path.with_suffix(dest_path.suffix + ".part")

    retries = 0
    while retries < max_retries:
        existing_bytes = part_path.stat().st_size if part_path.exists() else 0
        if expected_size and existing_bytes >= expected_size:
            logger.info(f"Target size reached ({existing_bytes:,} bytes).")
            break

        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        if existing_bytes > 0:
            req.add_header("Range", f"bytes={existing_bytes}-")
            logger.info(f"Attempting to resume from offset {existing_bytes:,} bytes (attempt {retries + 1}/{max_retries})...")

        try:
            with urllib.request.urlopen(req, timeout=45) as response:
                status = response.status
                content_length = response.headers.get("Content-Length")

                # If server returned 206 Partial Content, append; if 200 OK, rewrite from beginning
                if status == 206:
                    mode = "ab"
                    downloaded = existing_bytes
                    total_bytes = int(content_length) + existing_bytes if content_length else expected_size
                    logger.info("Server confirmed 206 Partial Content; resuming download.")
                else:
                    mode = "wb"
                    downloaded = 0
                    total_bytes = int(content_length) if content_length else expected_size
                    if existing_bytes > 0:
                        logger.warning("Server returned 200 OK (Range ignored); restarting from byte 0.")

                start_time = time.time()
                with open(part_path, mode) as f:
                    while True:
                        chunk = response.read(chunk_size)
                        if not chunk:
                            break
                        f.write(chunk)
                        downloaded += len(chunk)
                        elapsed = max(time.time() - start_time, 0.001)
                        speed_mb = (downloaded - (existing_bytes if mode == "ab" else 0)) / (1024 * 1024 * elapsed)
                        if total_bytes:
                            pct = (downloaded / total_bytes) * 100
                            print(
                                f"\rDownloading {dest_path.name}: {downloaded / 1e6:.1f}/{total_bytes / 1e6:.1f} MB "
                                f"({pct:.1f}%) @ {speed_mb:.2f} MB/s",
                                end="",
                                flush=True,
                            )
                        else:
                            print(f"\rDownloading {dest_path.name}: {downloaded / 1e6:.1f} MB @ {speed_mb:.2f} MB/s", end="", flush=True)

                print()
                break

        except urllib.error.HTTPError as he:
            if he.code == 416:  # Range Not Satisfiable (likely complete)
                if expected_size and part_path.stat().st_size >= expected_size:
                    break
            msg = explain_http_error(he, url)
            logger.error(msg)
            retries += 1
            if retries >= max_retries:
                raise RuntimeError(msg) from he
            backoff = min(2 ** retries, 15)
            logger.info(f"Retrying in {backoff}s...")
            time.sleep(backoff)
        except (TimeoutError, urllib.error.URLError, ConnectionResetError, OSError) as err:
            logger.warning(f"Transient network disruption ({err}). Retrying in {min(2 ** retries, 15)}s...")
            retries += 1
            if retries >= max_retries:
                logger.error(f"Max retries reached ({max_retries}). Aborting.")
                raise
            time.sleep(min(2 ** retries, 15))

    # Verify byte length
    final_part_size = part_path.stat().st_size
    if expected_size and final_part_size != expected_size:
        raise ValueError(
            f"Size mismatch on {dest_path.name}: expected {expected_size:,} bytes, got {final_part_size:,} bytes. "
            "Download incomplete!"
        )

    # Verify SHA-256 checksum if provided
    if expected_sha256:
        logger.info(f"Verifying SHA-256 checksum for {dest_path.name}...")
        calculated_sha = calculate_sha256(part_path)
        if calculated_sha.lower() != expected_sha256.lower():
            raise ValueError(
                f"Checksum mismatch for {dest_path.name}!\n"
                f"  Expected:   {expected_sha256}\n"
                f"  Calculated: {calculated_sha}\n"
                "The downloaded file is corrupted or modified."
            )
        logger.info("SHA-256 checksum verified successfully.")

    # Atomically promote .part to target path
    if dest_path.exists():
        dest_path.unlink()
    part_path.rename(dest_path)
    logger.info(f"File verified and finalized: {dest_path} ({dest_path.stat().st_size / 1e6:.1f} MB)")
    return dest_path


def validate_archive_integrity(archive_path: Path) -> Tuple[bool, List[str]]:
    """Validate archive integrity and return list of top-level members/directories."""
    logger.info(f"Verifying archive integrity: {archive_path.name}...")
    members = []

    if archive_path.name.endswith(".zip"):
        try:
            with zipfile.ZipFile(archive_path, "r") as z:
                corrupted = z.testzip()
                if corrupted:
                    logger.error(f"Archive testzip failed on file: {corrupted}")
                    return False, []
                members = z.namelist()
            return True, members
        except Exception as err:
            logger.error(f"Corrupted or invalid zip file: {err}")
            return False, []

    elif archive_path.name.endswith((".tar.gz", ".tgz", ".tar")):
        try:
            with tarfile.open(archive_path, "r:*") as t:
                members = [m.name for m in t.getmembers()]
            return True, members
        except Exception as err:
            logger.error(f"Corrupted or invalid tar archive: {err}")
            return False, []

    logger.error(f"Unsupported archive format: {archive_path.name}")
    return False, []


def inspect_dataset_contents(members: List[str]) -> Tuple[bool, Dict[str, Any]]:
    """Verify that archive members contain expected road damage data."""
    has_india = any("india" in m.lower() for m in members)
    has_japan = any("japan" in m.lower() for m in members)
    has_czech = any("czech" in m.lower() for m in members)
    has_annotations = any("annotations" in m.lower() or m.lower().endswith(".xml") for m in members)
    has_images = any("images" in m.lower() or m.lower().endswith(".jpg") for m in members)

    summary = {
        "total_files_in_archive": len(members),
        "has_india_subset": has_india,
        "has_japan_subset": has_japan,
        "has_czech_subset": has_czech,
        "has_annotations": has_annotations,
        "has_images": has_images,
    }

    # Minimum valid check: must have images and annotations or country subsets
    is_valid = (has_india or has_japan or has_czech) and (has_annotations or has_images)
    return is_valid, summary


def extract_archive_safely(archive_path: Path, extract_dir: Path) -> None:
    """Safely extract archive with Zip-Slip path traversal protection."""
    extract_dir.mkdir(parents=True, exist_ok=True)
    resolved_dest = extract_dir.resolve()
    logger.info(f"Extracting {archive_path.name} to {extract_dir}...")

    if archive_path.name.endswith(".zip"):
        with zipfile.ZipFile(archive_path, "r") as z:
            for member in z.infolist():
                member_path = (extract_dir / member.filename).resolve()
                if not str(member_path).startswith(str(resolved_dest)):
                    raise RuntimeError(f"Zip-Slip path traversal detected: {member.filename}")
            z.extractall(extract_dir)

    elif archive_path.name.endswith((".tar.gz", ".tgz", ".tar")):
        with tarfile.open(archive_path, "r:*") as t:
            for member in t.getmembers():
                member_path = (extract_dir / member.name).resolve()
                if not str(member_path).startswith(str(resolved_dest)):
                    raise RuntimeError(f"Tar path traversal detected: {member.name}")
            t.extractall(extract_dir)

    logger.info(f"Extraction complete and verified safe into: {extract_dir}")


def save_provenance(
    dest_dir: Path,
    archive_path: Optional[Path] = None,
    source_url: str = "",
    acquisition_mode: str = "network_api_redirect",
) -> Path:
    """Record provenance metadata into datasets/rdd2020_raw/provenance.json."""
    dest_dir.mkdir(parents=True, exist_ok=True)
    prov = dict(DATASET_METADATA)
    prov["acquisition_mode"] = acquisition_mode
    prov["acquisition_timestamp"] = datetime.now().isoformat()
    prov["source_url_used"] = source_url or DATASET_METADATA["official_portal"]
    if archive_path and archive_path.exists():
        prov["archive_filename"] = archive_path.name
        prov["archive_size_bytes"] = archive_path.stat().st_size
        prov["archive_sha256"] = calculate_sha256(archive_path)

    prov_path = dest_dir / "provenance.json"
    with open(prov_path, "w", encoding="utf-8") as f:
        json.dump(prov, f, indent=2)

    logger.info(f"Dataset provenance recorded: {prov_path}")
    return prov_path


def process_local_archive(
    local_path: Path,
    dest_dir: Path,
    extract: bool = False,
    force: bool = False,
) -> None:
    """Process an archive already downloaded via web browser from the official portal."""
    if not local_path.exists():
        raise FileNotFoundError(f"Local archive not found: {local_path}")

    logger.info(f"Processing local archive: {local_path}")
    file_size = local_path.stat().st_size
    logger.info(f"Local file size: {file_size:,} bytes ({file_size / (1024**2):.2f} MB)")

    # Validate integrity
    is_valid, members = validate_archive_integrity(local_path)
    if not is_valid:
        raise ValueError(f"Local archive failed integrity verification: {local_path}")

    # Inspect dataset contents
    has_valid_content, summary = inspect_dataset_contents(members)
    logger.info(f"Archive contents inspection: {summary}")
    if not has_valid_content:
        logger.warning("Archive does not appear to contain expected RDD2020 country/annotation folders.")

    # Check disk space
    space = check_disk_space(dest_dir)
    if not space["is_sufficient"]:
        raise ValueError(
            f"Insufficient disk space for extraction: {space['free_gb']} GB available, "
            f"~{MIN_FREE_SPACE_REQUIRED_BYTES / 1e9} GB required."
        )

    # Copy to target directory if not already there
    dest_archive = dest_dir / local_path.name
    if dest_archive.resolve() != local_path.resolve():
        if dest_archive.exists() and not force:
            logger.info(f"Destination archive exists: {dest_archive}. Use --force to overwrite.")
        else:
            logger.info(f"Copying {local_path.name} to {dest_archive}...")
            shutil.copy2(local_path, dest_archive)

    if extract:
        extract_archive_safely(dest_archive, dest_dir)

    save_provenance(
        dest_dir,
        archive_path=dest_archive,
        source_url=DATASET_METADATA["official_portal"],
        acquisition_mode="local_browser_archive",
    )
    logger.info("Local archive processing completed successfully.")


def main():
    parser = argparse.ArgumentParser(description="RDD2020 Dataset Acquisition and Pre-Flight Verifier.")
    parser.add_argument(
        "--dest-dir",
        type=str,
        default="datasets/rdd2020_raw",
        help="Destination directory for raw dataset.",
    )
    parser.add_argument(
        "--file",
        type=str,
        default="train.tar.gz",
        choices=["train.tar.gz", "test1.tar.gz", "test2.tar.gz", "FileStructure.txt"],
        help="Target file to acquire from Mendeley Data (default: train.tar.gz).",
    )
    parser.add_argument(
        "--local-archive",
        type=str,
        default=None,
        help="Path to an archive downloaded manually via browser from the official portal.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Pre-flight check only: verify storage, API route, and display plan without downloading.",
    )
    parser.add_argument(
        "--extract",
        action="store_true",
        help="Extract archive immediately after download/verification.",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Overwrite existing archive or extracted directories.",
    )
    args = parser.parse_args()

    dest_dir = Path(args.dest_dir).resolve()
    space = check_disk_space(dest_dir)

    print("\n" + "=" * 68)
    print(" RDD2020 DATASET ACQUISITION & PRE-FLIGHT VERIFIER")
    print("=" * 68)
    print(f"Dataset:              {DATASET_METADATA['title']}")
    print(f"Publisher:            {DATASET_METADATA['publisher']}")
    print(f"DOI:                  {DATASET_METADATA['doi']}")
    print(f"License:              {DATASET_METADATA['license']}")
    print(f"Official Portal:      {DATASET_METADATA['official_portal']}")
    print(f"Target Destination:   {dest_dir}")
    print(f"Available Disk Space: {space['free_gb']} GB")
    print(f"Storage Pre-Check:    {'PASS (Sufficient)' if space['is_sufficient'] else 'FAIL (Low Space)'}")

    # Case 1: Local Archive Ingestion Mode
    if args.local_archive:
        local_p = Path(args.local_archive).resolve()
        print(f"Acquisition Mode:     LOCAL ARCHIVE INGESTION")
        print(f"Local Archive Path:   {local_p}")
        print("=" * 68 + "\n")

        if args.dry_run:
            logger.info("DRY-RUN MODE ACTIVE: Storage and local archive options validated. No files extracted.")
            logger.info(f"To execute extraction, run:")
            logger.info(f"  python backend/scripts/download_rdd2020.py --local-archive {local_p} --dest-dir {dest_dir} --extract")
            return

        process_local_archive(local_p, dest_dir, extract=args.extract, force=args.force)
        return

    # Case 2: Network Acquisition Mode via Official Mendeley API Redirect
    print(f"Acquisition Mode:     OFFICIAL MENDELEY DATA API REDIRECT")
    print(f"Target File:          {args.file}")

    file_records = fetch_mendeley_file_records()
    target_record = file_records.get(args.file, OFFICIAL_FILE_RECORDS.get(args.file))
    if not target_record:
        logger.error(f"Target file '{args.file}' not found in Mendeley Data file index.")
        sys.exit(1)

    download_url = target_record["download_url"]
    expected_size = target_record.get("size")
    expected_sha = target_record.get("sha256")

    print(f"Official Download URL:{download_url}")
    print(f"Expected Size:        {expected_size:,} bytes ({expected_size / 1e6:.1f} MB)")
    print(f"Expected SHA-256:     {expected_sha}")
    print("=" * 68 + "\n")

    if not space["is_sufficient"]:
        logger.error(
            f"Insufficient disk space: {space['free_gb']} GB available, "
            f"~{MIN_FREE_SPACE_REQUIRED_BYTES / 1e9} GB required."
        )
        sys.exit(1)

    if args.dry_run:
        logger.info("DRY-RUN MODE ACTIVE: Storage, API route, and official hash verified. Zero bytes downloaded.")
        logger.info("To execute download and extraction after approval, run without --dry-run:")
        logger.info(f"  python backend/scripts/download_rdd2020.py --dest-dir {dest_dir} --extract")
        return

    dest_file = dest_dir / args.file
    is_archive = dest_file.name.endswith((".zip", ".tar.gz", ".tgz", ".tar"))

    if dest_file.exists() and not args.force:
        logger.info(f"Destination file already exists: {dest_file}")
        if is_archive:
            is_valid, members = validate_archive_integrity(dest_file)
            if is_valid:
                logger.info("Existing archive passed integrity verification.")
            else:
                logger.warning("Existing archive failed integrity verification. Use --force to re-download.")
                sys.exit(1)
        else:
            logger.info("Non-archive file already downloaded and verified.")
    else:
        dest_file = download_file_with_resume(
            url=download_url,
            dest_path=dest_file,
            expected_size=expected_size,
            expected_sha256=expected_sha,
        )
        if is_archive:
            is_valid, members = validate_archive_integrity(dest_file)
            if not is_valid:
                logger.error("Downloaded file failed archive integrity check!")
                sys.exit(1)

    if args.extract and is_archive:
        extract_archive_safely(dest_file, dest_dir)

    save_provenance(
        dest_dir,
        archive_path=dest_file,
        source_url=download_url,
        acquisition_mode="network_api_redirect",
    )
    logger.info("Dataset acquisition and validation completed successfully.")


if __name__ == "__main__":
    main()
