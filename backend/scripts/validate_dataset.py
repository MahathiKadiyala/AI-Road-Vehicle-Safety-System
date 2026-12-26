#!/usr/bin/env python3
"""Dataset validation script for Road Damage Detection (YOLO & Pascal VOC formats).

Checks:
  1. Dataset directory structure.
  2. Image and annotation file pairing.
  3. Missing annotation files.
  4. Missing image files (orphan annotations).
  5. Invalid annotation formats.
  6. Invalid bounding box coordinates (negative, inverted, or zero area).
  7. Bounding boxes outside image boundaries.
  8. Empty annotations (distinguishing background samples).
  9. Duplicate image names / cross-split image duplicate leakage.
  10. Invalid class IDs (must strictly map to 0: D00, 1: D10, 2: D20, 3: D40).
  11. Class distribution by split and overall.
  12. Training, validation, and test split integrity.

Generates a structured JSON validation report and exits with 0 on success or 1 on failure.
"""
import argparse
import hashlib
import json
import logging
import os
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Dict, List, Optional, Set, Tuple, Any

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("validate_dataset")

# Strict 4 target classes for the AI-Powered Road and Vehicle Safety System
TARGET_CLASSES: Dict[str, int] = {
    "D00": 0,  # Longitudinal Crack
    "D10": 1,  # Transverse Crack
    "D20": 2,  # Alligator Crack
    "D40": 3,  # Pothole
}

CLASS_NAMES: List[str] = ["D00", "D10", "D20", "D40"]

VALID_IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}


def calculate_file_hash(path: Path) -> str:
    """Calculate fast hash of a file for duplicate detection using size + head/tail sample."""
    size = path.stat().st_size
    hasher = hashlib.md5()
    hasher.update(str(size).encode())
    with open(path, "rb") as f:
        hasher.update(f.read(8192))
        if size > 16384:
            f.seek(size - 8192)
            hasher.update(f.read(8192))
    return hasher.hexdigest()


def validate_yolo_dataset(dataset_dir: Path) -> Dict[str, Any]:
    """Validate a YOLO format dataset directory."""
    logger.info(f"Validating YOLO dataset structure at: {dataset_dir}")
    errors: List[str] = []
    warnings: List[str] = []
    missing_files: List[str] = []

    images_dir = dataset_dir / "images"
    labels_dir = dataset_dir / "labels"
    data_yaml = dataset_dir / "data.yaml"

    if not data_yaml.exists():
        warnings.append("Missing data.yaml in dataset root.")

    if not images_dir.exists():
        errors.append(f"Missing 'images' directory in {dataset_dir}")
    if not labels_dir.exists():
        errors.append(f"Missing 'labels' directory in {dataset_dir}")

    if errors:
        return {
            "format": "yolo",
            "is_valid": False,
            "dataset_path": str(dataset_dir),
            "total_images": 0,
            "total_annotations": 0,
            "valid_samples": 0,
            "invalid_samples": 0,
            "missing_files": missing_files,
            "class_distribution": {},
            "split_distribution": {},
            "warnings": warnings,
            "errors": errors,
        }

    splits = [d.name for d in images_dir.iterdir() if d.is_dir()]
    if not splits:
        errors.append(f"No split subdirectories (e.g., 'train', 'val', 'test') found in {images_dir}")

    total_images = 0
    total_annotations = 0
    valid_samples = 0
    invalid_samples = 0
    background_images = 0

    class_distribution: Dict[str, Dict[str, int]] = {s: {c: 0 for c in CLASS_NAMES} for s in splits}
    split_distribution: Dict[str, int] = {}
    image_metadata_by_split: Dict[str, Dict[str, Tuple[str, int, str]]] = {}
    leakage_records: List[Dict[str, str]] = []

    for split in splits:
        split_img_dir = images_dir / split
        split_lbl_dir = labels_dir / split

        if not split_lbl_dir.exists():
            errors.append(f"Matching labels split folder missing: 'labels/{split}'")
            continue

        img_stems: Dict[str, Tuple[str, int, str]] = {}
        with os.scandir(split_img_dir) as it:
            for entry in it:
                if entry.is_file():
                    ext = os.path.splitext(entry.name)[1].lower()
                    if ext in VALID_IMAGE_EXTENSIONS:
                        stem = os.path.splitext(entry.name)[0]
                        img_stems[stem] = (entry.name, entry.stat().st_size, entry.path)

        lbl_stems: Dict[str, str] = {}
        with os.scandir(split_lbl_dir) as it:
            for entry in it:
                if entry.is_file() and entry.name.endswith(".txt"):
                    stem = entry.name[:-4]
                    lbl_stems[stem] = entry.path

        split_distribution[split] = len(img_stems)
        total_images += len(img_stems)
        image_metadata_by_split[split] = img_stems

        # Check for orphan labels
        for stem, lbl_path in lbl_stems.items():
            if stem not in img_stems:
                err = f"[{split}] Orphan label file without corresponding image: {os.path.basename(lbl_path)}"
                errors.append(err)
                missing_files.append(f"image for {os.path.basename(lbl_path)}")
                invalid_samples += 1

        # Check missing labels for images
        for stem, (img_name, size, img_path) in img_stems.items():
            if stem not in lbl_stems:
                err = f"[{split}] Missing label file for image: {img_name}"
                errors.append(err)
                missing_files.append(f"labels/{split}/{stem}.txt")
                invalid_samples += 1

        # Validate each label and its bounding boxes
        for stem, lbl_path in lbl_stems.items():
            if stem not in img_stems:
                continue

            try:
                with open(lbl_path, "r", encoding="utf-8") as f:
                    content = f.read().strip()
            except Exception as e:
                errors.append(f"[{split}] Could not read label {os.path.basename(lbl_path)}: {e}")
                invalid_samples += 1
                continue

            if not content:
                # Valid negative/background image
                background_images += 1
                valid_samples += 1
                continue

            lines = [ln.strip() for ln in content.splitlines() if ln.strip()]
            sample_valid = True

            for line_no, line in enumerate(lines, start=1):
                tokens = line.split()
                if len(tokens) != 5:
                    errors.append(
                        f"[{split}:{os.path.basename(lbl_path)}:L{line_no}] Invalid YOLO token count ({len(tokens)} != 5): '{line}'"
                    )
                    sample_valid = False
                    continue

                class_str, xc_str, yc_str, w_str, h_str = tokens
                try:
                    class_id = int(class_str)
                except ValueError:
                    errors.append(f"[{split}:{os.path.basename(lbl_path)}:L{line_no}] Non-integer class index: '{class_str}'")
                    sample_valid = False
                    continue

                if class_id not in (0, 1, 2, 3):
                    errors.append(
                        f"[{split}:{os.path.basename(lbl_path)}:L{line_no}] Invalid class ID {class_id}. "
                        "Must strictly be in {0: D00, 1: D10, 2: D20, 3: D40}."
                    )
                    sample_valid = False
                    continue

                class_name = CLASS_NAMES[class_id]
                class_distribution[split][class_name] += 1
                total_annotations += 1

                try:
                    xc, yc, w, h = float(xc_str), float(yc_str), float(w_str), float(h_str)
                except ValueError:
                    errors.append(f"[{split}:{os.path.basename(lbl_path)}:L{line_no}] Non-numeric bbox values: '{line}'")
                    sample_valid = False
                    continue

                if not (0.0 <= xc <= 1.0 and 0.0 <= yc <= 1.0 and 0.0 < w <= 1.0 and 0.0 < h <= 1.0):
                    errors.append(
                        f"[{split}:{os.path.basename(lbl_path)}:L{line_no}] Bbox out of [0, 1] bounds: ({xc}, {yc}, {w}, {h})"
                    )
                    sample_valid = False
                    continue

                # Coordinate consistency check
                xmin = xc - (w / 2.0)
                xmax = xc + (w / 2.0)
                ymin = yc - (h / 2.0)
                ymax = yc + (h / 2.0)
                if xmin < -0.05 or xmax > 1.05 or ymin < -0.05 or ymax > 1.05:
                    warnings.append(
                        f"[{split}:{os.path.basename(lbl_path)}:L{line_no}] Bbox slightly extends outside image boundaries: [{xmin:.2f}, {ymin:.2f}, {xmax:.2f}, {ymax:.2f}]"
                    )

            if sample_valid:
                valid_samples += 1
            else:
                invalid_samples += 1

    # Cross-split duplicate check (prevent data leakage)
    split_names = list(image_metadata_by_split.keys())
    for i in range(len(split_names)):
        for j in range(i + 1, len(split_names)):
            s1, s2 = split_names[i], split_names[j]
            overlap = set(image_metadata_by_split[s1].keys()).intersection(set(image_metadata_by_split[s2].keys()))
            for stem in overlap:
                img1 = image_metadata_by_split[s1][stem][0]
                img2 = image_metadata_by_split[s2][stem][0]
                leakage_records.append({
                    "split_a": s1,
                    "image_a": img1,
                    "split_b": s2,
                    "image_b": img2,
                    "stem": stem,
                })
                errors.append(f"DATA LEAKAGE: Image duplicate across '{s1}' ({img1}) and '{s2}' ({img2}).")

    # Sequential frame adjacency audit (dashcam video sequences like RDD2020)
    seq_pattern = re.compile(r"^([A-Za-z]+)_(\d+)$")
    train_stems = set(image_metadata_by_split.get("train", {}).keys())
    sequence_leakage_audit: Dict[str, Any] = {}

    for chk_split in ["val", "test"]:
        s_dict = image_metadata_by_split.get(chk_split, {})
        audited = 0
        adjacent_count = 0
        for stem in s_dict:
            m = seq_pattern.match(stem)
            if m:
                audited += 1
                c, idx_s = m.group(1), m.group(2)
                idx, pad = int(idx_s), len(idx_s)
                prev_s = f"{c}_{idx-1:0{pad}d}"
                next_s = f"{c}_{idx+1:0{pad}d}"
                if prev_s in train_stems or next_s in train_stems:
                    adjacent_count += 1
        pct = round(adjacent_count / audited * 100, 2) if audited else 0.0
        sequence_leakage_audit[f"{chk_split}_adjacent_to_train_count"] = adjacent_count
        sequence_leakage_audit[f"{chk_split}_adjacent_to_train_pct"] = pct
        sequence_leakage_audit[f"{chk_split}_audited_count"] = audited

    for chk_split in ("val", "test"):
        adjacent_count = sequence_leakage_audit.get(
            f"{chk_split}_adjacent_to_train_count", 0
        )
        if adjacent_count:
            errors.append(
                f"SEQUENCE LEAKAGE: {adjacent_count} '{chk_split}' frames have an adjacent "
                "predecessor/successor frame in the train set. Purge sequence boundaries before training."
            )

    is_valid = (len(errors) == 0) and (total_images > 0)

    return {
        "format": "yolo",
        "is_valid": is_valid,
        "dataset_path": str(dataset_dir),
        "total_images": total_images,
        "total_annotations": total_annotations,
        "valid_samples": valid_samples,
        "invalid_samples": invalid_samples,
        "background_images": background_images,
        "missing_files": missing_files[:50],
        "class_distribution": class_distribution,
        "split_distribution": split_distribution,
        "data_leakage_detected": len(leakage_records) > 0,
        "leakage_records": leakage_records,
        "sequence_leakage_audit": sequence_leakage_audit,
        "warnings": warnings[:50],
        "errors": errors[:50],
    }


def validate_rdd_voc_dataset(dataset_dir: Path) -> Dict[str, Any]:
    """Validate a raw Pascal VOC RDD2020 / RDD2022 dataset directory.

    Supports both flat VOC layouts (Annotations/ + JPEGImages/) and country-nested
    hierarchies (e.g. train/{India,Japan,Czech}/annotations/xmls and images/).
    """
    logger.info(f"Validating Pascal VOC RDD dataset structure at: {dataset_dir}")
    errors: List[str] = []
    warnings: List[str] = []
    missing_files: List[str] = []

    # Check for direct or nested XML files
    xml_files = list(dataset_dir.rglob("*.xml"))
    if not xml_files:
        errors.append(f"No Pascal VOC XML annotation files found in {dataset_dir}")
        return {
            "format": "pascal_voc_rdd",
            "is_valid": False,
            "dataset_path": str(dataset_dir),
            "total_images": 0,
            "total_annotations": 0,
            "valid_samples": 0,
            "invalid_samples": 0,
            "missing_files": missing_files,
            "class_distribution": {},
            "split_distribution": {"unsplit_raw": 0},
            "warnings": warnings,
            "errors": errors,
        }

    total_images_found: Set[str] = set()
    total_annotations = 0
    valid_samples = 0
    invalid_samples = 0

    class_counts = {c: 0 for c in CLASS_NAMES}
    non_target_classes: Dict[str, int] = {}

    for xml_file in xml_files:
        stem = xml_file.stem
        # Candidate image paths across flat and country-nested layouts
        img_candidates = [
            xml_file.parent.parent / "JPEGImages" / f"{stem}.jpg",
            xml_file.parent.parent / "images" / f"{stem}.jpg",
            xml_file.parent.parent.parent / "images" / f"{stem}.jpg",
            xml_file.parent.parent.parent / "JPEGImages" / f"{stem}.jpg",
            xml_file.parent / f"{stem}.jpg",
            xml_file.parent / f"{stem}.png",
            xml_file.parent / f"{stem}.jpeg",
        ]
        img_path = None
        for cand in img_candidates:
            if cand.exists():
                img_path = cand
                break

        if img_path is None:
            errors.append(f"Orphan XML annotation without image: {xml_file.name}")
            missing_files.append(f"{stem}.jpg")
            invalid_samples += 1
            continue

        total_images_found.add(str(img_path))

        try:
            tree = ET.parse(xml_file)
            root = tree.getroot()
        except Exception as e:
            errors.append(f"XML parse error in {xml_file.name}: {e}")
            invalid_samples += 1
            continue

        size = root.find("size")
        if size is None:
            warnings.append(f"No <size> element in {xml_file.name}")
            img_w, img_h = 0, 0
        else:
            w_elem = size.find("width")
            h_elem = size.find("height")
            img_w = int(w_elem.text) if w_elem is not None and w_elem.text else 0
            img_h = int(h_elem.text) if h_elem is not None and h_elem.text else 0

        objects = root.findall("object")
        sample_valid = True

        for obj in objects:
            name_elem = obj.find("name")
            if name_elem is None or not name_elem.text:
                continue
            name = name_elem.text.strip()

            if name in TARGET_CLASSES:
                class_counts[name] += 1
                total_annotations += 1
            else:
                non_target_classes[name] = non_target_classes.get(name, 0) + 1

            bndbox = obj.find("bndbox")
            if bndbox is not None:
                try:
                    xmin = float(bndbox.find("xmin").text)
                    ymin = float(bndbox.find("ymin").text)
                    xmax = float(bndbox.find("xmax").text)
                    ymax = float(bndbox.find("ymax").text)

                    if xmin >= xmax or ymin >= ymax:
                        errors.append(f"[{xml_file.name}] Inverted bbox: ({xmin}, {ymin}, {xmax}, {ymax})")
                        sample_valid = False
                    elif img_w > 0 and img_h > 0:
                        if xmax > img_w or ymax > img_h or xmin < 0 or ymin < 0:
                            warnings.append(
                                f"[{xml_file.name}] Bbox coordinates extend beyond image dimensions: "
                                f"box=({xmin}, {ymin}, {xmax}, {ymax}), img=({img_w}, {img_h})"
                            )
                except Exception as e:
                    errors.append(f"[{xml_file.name}] Corrupt bndbox coordinate: {e}")
                    sample_valid = False

        if sample_valid:
            valid_samples += 1
        else:
            invalid_samples += 1

    total_images = len(total_images_found)
    is_valid = (len(errors) == 0) and (total_images > 0)

    return {
        "format": "pascal_voc_rdd",
        "is_valid": is_valid,
        "dataset_path": str(dataset_dir),
        "total_images": total_images,
        "total_xml_annotations": len(xml_files),
        "total_target_annotations": total_annotations,
        "valid_samples": valid_samples,
        "invalid_samples": invalid_samples,
        "missing_files": missing_files[:50],
        "class_distribution": {"all": class_counts},
        "non_target_classes_found": non_target_classes,
        "split_distribution": {"unsplit_raw": total_images},
        "warnings": warnings[:50],
        "errors": errors[:50],
    }


def main():
    parser = argparse.ArgumentParser(description="Strict Road Damage Dataset Validator.")
    parser.add_argument("dataset_path", type=str, help="Path to dataset directory.")
    parser.add_argument(
        "--format",
        type=str,
        choices=["auto", "yolo", "voc"],
        default="auto",
        help="Dataset format: 'yolo', 'voc' (Pascal VOC / RDD), or 'auto'.",
    )
    parser.add_argument("--output-json", type=str, default=None, help="Save report to JSON file.")
    args = parser.parse_args()

    ds_path = Path(args.dataset_path).resolve()
    if not ds_path.exists():
        logger.error(f"Provided dataset path does not exist: {ds_path}")
        report = {
            "is_valid": False,
            "dataset_path": str(ds_path),
            "errors": [f"Path does not exist: {ds_path}"],
            "total_images": 0,
            "total_annotations": 0,
            "valid_samples": 0,
            "invalid_samples": 0,
            "missing_files": [],
            "class_distribution": {},
            "split_distribution": {},
            "warnings": [],
        }
        print(json.dumps(report, indent=2))
        sys.exit(1)

    # Determine format
    fmt = args.format
    if fmt == "auto":
        if (ds_path / "Annotations").exists() or (ds_path / "JPEGImages").exists():
            fmt = "voc"
        else:
            fmt = "yolo"

    if fmt == "voc":
        report = validate_rdd_voc_dataset(ds_path)
    else:
        report = validate_yolo_dataset(ds_path)

    # Pretty print summary
    print("\n" + "=" * 60)
    print(" ROAD DAMAGE DATASET VALIDATION REPORT")
    print("=" * 60)
    print(f"Dataset Path:       {report['dataset_path']}")
    print(f"Detected Format:    {report.get('format', 'unknown').upper()}")
    print(f"Validation Status:  {'PASS (VALID)' if report['is_valid'] else 'FAIL (INVALID)'}")
    print(f"Total Images:       {report['total_images']}")
    print(f"Total Annotations:  {report.get('total_annotations', report.get('total_target_annotations', 0))}")
    print(f"Valid Samples:      {report['valid_samples']}")
    print(f"Invalid Samples:    {report['invalid_samples']}")
    print(f"Class Mapping:      {TARGET_CLASSES}")
    print(f"Class Distribution: {json.dumps(report['class_distribution'], indent=2)}")
    print(f"Split Distribution: {json.dumps(report['split_distribution'], indent=2)}")
    if "sequence_leakage_audit" in report and report["sequence_leakage_audit"]:
        print(f"Sequence Leakage:   {json.dumps(report['sequence_leakage_audit'], indent=2)}")
    print(f"Errors ({len(report['errors'])}):")
    for err in report['errors']:
        print(f"  [ERROR] {err}")
    print(f"Warnings ({len(report['warnings'])}):")
    for warn in report['warnings']:
        print(f"  [WARN]  {warn}")
    print("=" * 60 + "\n")

    if args.output_json:
        out_p = Path(args.output_json).resolve()
        out_p.parent.mkdir(parents=True, exist_ok=True)
        with open(out_p, "w", encoding="utf-8") as f:
            json.dump(report, f, indent=2)
        logger.info(f"JSON validation report written to: {out_p}")

    sys.exit(0 if report["is_valid"] else 1)


if __name__ == "__main__":
    main()
