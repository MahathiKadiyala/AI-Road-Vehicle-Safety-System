#!/usr/bin/env python3
"""Visualize genuine YOLO road damage annotations on sample images.

Produces annotated sample images and a multi-panel visual grid showcasing
each of the four target distress classes:
  - D00: Longitudinal Crack
  - D10: Transverse Crack
  - D20: Alligator Crack
  - D40: Pothole
"""
import argparse
import logging
from pathlib import Path
from typing import Dict, List, Optional, Tuple
import cv2
import numpy as np

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("visualize_samples")

CLASS_NAMES = {
    0: ("D00", "Longitudinal Crack", (0, 165, 255)),   # Orange
    1: ("D10", "Transverse Crack", (255, 191, 0)),     # Deep sky blue / Cyan-orange
    2: ("D20", "Alligator Crack", (50, 205, 50)),      # Lime Green
    3: ("D40", "Pothole", (0, 0, 255)),               # Red
}


def draw_yolo_boxes(
    img: np.ndarray,
    label_path: Path,
) -> np.ndarray:
    """Draw bounding boxes and class tags on image from YOLO format label file."""
    h, w = img.shape[:2]
    annotated = img.copy()

    if not label_path.exists():
        return annotated

    with open(label_path, "r", encoding="utf-8") as f:
        lines = f.readlines()

    for line in lines:
        parts = line.strip().split()
        if len(parts) < 5:
            continue
        try:
            cls_id = int(parts[0])
            xc, yc, bw, bh = map(float, parts[1:5])
        except ValueError:
            continue

        if cls_id not in CLASS_NAMES:
            continue

        code, label_name, color = CLASS_NAMES[cls_id]

        # Convert YOLO normalized coords to pixel bounding box
        xmin = int((xc - bw / 2.0) * w)
        ymin = int((yc - bh / 2.0) * h)
        xmax = int((xc + bw / 2.0) * w)
        ymax = int((yc + bh / 2.0) * h)

        # Clamp
        xmin = max(0, min(w - 1, xmin))
        ymin = max(0, min(h - 1, ymin))
        xmax = max(0, min(w - 1, xmax))
        ymax = max(0, min(h - 1, ymax))

        # Box
        cv2.rectangle(annotated, (xmin, ymin), (xmax, ymax), color, 3)

        # Label tag
        tag_text = f"{code}: {label_name}"
        font = cv2.FONT_HERSHEY_SIMPLEX
        font_scale = 0.6
        thickness = 2
        (text_w, text_h), baseline = cv2.getTextSize(tag_text, font, font_scale, thickness)

        tag_ymin = max(0, ymin - text_h - 8)
        tag_ymax = tag_ymin + text_h + 8
        tag_xmax = min(w, xmin + text_w + 10)

        cv2.rectangle(annotated, (xmin, tag_ymin), (tag_xmax, tag_ymax), color, -1)
        cv2.putText(
            annotated,
            tag_text,
            (xmin + 5, tag_ymax - 5),
            font,
            font_scale,
            (255, 255, 255),
            thickness,
            cv2.LINE_AA,
        )

    return annotated


def find_sample_for_class(
    labels_dir: Path,
    images_dir: Path,
    target_class_id: int,
    prefix: Optional[str] = None,
) -> Optional[Tuple[Path, Path]]:
    """Find an image and label file containing the specified class."""
    for lbl_file in labels_dir.glob("*.txt"):
        if prefix and not lbl_file.name.lower().startswith(prefix.lower()):
            continue
        with open(lbl_file, "r", encoding="utf-8") as f:
            lines = f.readlines()
        has_class = any(line.strip().startswith(f"{target_class_id} ") for line in lines)
        if has_class:
            stem = lbl_file.stem
            for ext in [".jpg", ".png", ".jpeg"]:
                img_cand = images_dir / f"{stem}{ext}"
                if img_cand.exists():
                    return img_cand, lbl_file
    return None


def generate_class_grid(
    dataset_dir: Path,
    output_path: Path,
    split: str = "train",
    prefix: Optional[str] = None,
) -> Path:
    """Generate a 2x2 grid image demonstrating each of the 4 distress classes."""
    images_dir = dataset_dir / "images" / split
    labels_dir = dataset_dir / "labels" / split

    if not images_dir.exists() or not labels_dir.exists():
        raise FileNotFoundError(f"Missing images or labels directory for split '{split}' in {dataset_dir}")

    panels = []
    panel_size = (640, 512)

    for cls_id in sorted(CLASS_NAMES.keys()):
        code, label_name, _ = CLASS_NAMES[cls_id]
        sample = find_sample_for_class(labels_dir, images_dir, cls_id, prefix=prefix)
        if sample:
            img_path, lbl_path = sample
            raw_img = cv2.imread(str(img_path))
            annotated = draw_yolo_boxes(raw_img, lbl_path)
            resized = cv2.resize(annotated, panel_size, interpolation=cv2.INTER_AREA)
            # Add header banner
            banner = np.zeros((36, panel_size[0], 3), dtype=np.uint8)
            cv2.putText(
                banner,
                f"Class {cls_id} | {code} - {label_name} ({img_path.name})",
                (10, 24),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.6,
                (255, 255, 255),
                1,
                cv2.LINE_AA,
            )
            panel = np.vstack([banner, resized])
            panels.append(panel)
            logger.info(f"Visualized sample for {code} ({label_name}): {img_path.name}")
        else:
            logger.warning(f"No sample found for class {cls_id} ({code}) in split {split}")
            blank = np.zeros((panel_size[1] + 36, panel_size[0], 3), dtype=np.uint8)
            cv2.putText(blank, f"No sample for {code}", (50, 200), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (255, 255, 255), 2)
            panels.append(blank)

    # 2x2 grid: top row (panels 0, 1), bottom row (panels 2, 3)
    top_row = np.hstack([panels[0], panels[1]])
    bottom_row = np.hstack([panels[2], panels[3]])
    grid = np.vstack([top_row, bottom_row])

    output_path.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(output_path), grid)
    logger.info(f"Composite visualization saved successfully to: {output_path}")
    return output_path


def main():
    parser = argparse.ArgumentParser(description="Generate YOLO road damage sample visualizations.")
    parser.add_argument(
        "--dataset-dir",
        type=str,
        default="datasets/rdd2020_yolo",
        help="Path to YOLO dataset root directory.",
    )
    parser.add_argument(
        "--output",
        type=str,
        default="datasets/rdd2020_yolo/sample_distress_grid.jpg",
        help="Path for saving output visualization image.",
    )
    parser.add_argument(
        "--split",
        type=str,
        default="train",
        help="Dataset split to sample from (default: train).",
    )
    parser.add_argument(
        "--prefix",
        type=str,
        default=None,
        help="Optional prefix filter for image files (e.g. 'India').",
    )
    args = parser.parse_args()

    dataset_path = Path(args.dataset_dir).resolve()
    output_path = Path(args.output).resolve()
    generate_class_grid(dataset_path, output_path, split=args.split, prefix=args.prefix)


if __name__ == "__main__":
    main()
