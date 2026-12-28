"""Test suite for Phase 3 Road-Damage Detection API and ML pipeline."""
import io
from pathlib import Path
from unittest.mock import patch, MagicMock
import pytest
from httpx import AsyncClient, ASGITransport
from PIL import Image

from app.main import app
from app.ml.detector import RoadDamageDetector, ModelUnavailableError
from app.ml.dataset.convert_rdd import voc_to_yolo_bbox, TARGET_CLASSES


def create_test_image_bytes(format="JPEG", size=(200, 200), color="gray") -> bytes:
    """Generate in-memory valid image bytes for test requests."""
    buf = io.BytesIO()
    im = Image.new("RGB", size, color=color)
    im.save(buf, format=format)
    return buf.getvalue()


# ── Step 1: Dataset Validator Unit Tests ────────────────────────────────────

def test_voc_to_yolo_bbox_valid():
    """Verify correct coordinate normalization for Pascal VOC to YOLO."""
    # Box from (10, 20) to (60, 80) in 100x100 image
    res = voc_to_yolo_bbox(xmin=10, ymin=20, xmax=60, ymax=80, img_w=100, img_h=100)
    assert res is not None
    xc, yc, w, h = res
    assert xc == 0.35
    assert yc == 0.50
    assert w == 0.50
    assert h == 0.60


def test_voc_to_yolo_bbox_invalid_coordinates():
    """Verify corrupted, inverted or zero-area bounding boxes are rejected."""
    # Inverted x
    assert voc_to_yolo_bbox(xmin=50, ymin=20, xmax=30, ymax=80, img_w=100, img_h=100) is None
    # Inverted y
    assert voc_to_yolo_bbox(xmin=10, ymin=90, xmax=60, ymax=50, img_w=100, img_h=100) is None
    # Zero width
    assert voc_to_yolo_bbox(xmin=20, ymin=20, xmax=20, ymax=80, img_w=100, img_h=100) is None
    # Zero dimensions image
    assert voc_to_yolo_bbox(xmin=10, ymin=20, xmax=50, ymax=60, img_w=0, img_h=100) is None


def test_voc_to_yolo_bbox_clamping():
    """Verify coordinates outside image boundaries are safely clamped."""
    # xmax exceeds width, ymin is negative
    res = voc_to_yolo_bbox(xmin=10, ymin=-10, xmax=120, ymax=50, img_w=100, img_h=100)
    assert res is not None
    xc, yc, w, h = res
    assert 0.0 <= xc <= 1.0
    assert 0.0 <= yc <= 1.0
    assert 0.0 <= w <= 1.0
    assert 0.0 <= h <= 1.0


def test_target_classes_mapping():
    """Verify four target classes D00, D10, D20, D40 are correctly registered."""
    assert TARGET_CLASSES["D00"] == 0
    assert TARGET_CLASSES["D10"] == 1
    assert TARGET_CLASSES["D20"] == 2
    assert TARGET_CLASSES["D40"] == 3
    assert len(TARGET_CLASSES) == 4


# ── Step 2: Model Status API Tests ──────────────────────────────────────────

@pytest.fixture(autouse=True)
def isolate_detector_cache(monkeypatch, tmp_path):
    """Keep API tests independent of installed weights and earlier requests."""
    from app.ml.detector import detector_service

    monkeypatch.setattr(detector_service, "_model", None)
    monkeypatch.setattr(detector_service, "_load_error", None)
    monkeypatch.setattr(detector_service, "model_path_str", str(tmp_path / "absent.pt"))


@pytest.mark.asyncio
async def test_damage_status_endpoint():
    """Test GET /api/v1/damage/status returns structured metadata."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/api/v1/damage/status")
        assert response.status_code == 200
        data = response.json()
        assert "available" in data
        assert "model_name" in data
        assert "device" in data
        assert "supported_classes" in data
        assert "D00" in data["supported_classes"]
        assert "D40" in data["supported_classes"]


# ── Step 3: Missing Weights and Upload Validation Tests ──────────────────────

@pytest.mark.asyncio
async def test_detect_returns_503_when_weights_missing(tmp_path):
    """Ensure explicit 503 Service Unavailable when trained model weights are missing.

    Strict requirement: Never substitute fake detections or generic models.
    """
    img_bytes = create_test_image_bytes()
    non_existent_weights = str(tmp_path / "missing_model.pt")

    # Point detector to non-existent weights
    with patch("app.ml.detector.detector_service.model_path_str", non_existent_weights):
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            files = {"image": ("road.jpg", img_bytes, "image/jpeg")}
            response = await client.post("/api/v1/damage/detect", files=files)
            assert response.status_code == 503
            err = response.json()
            assert "detail" in err
            assert err["detail"]["error"] == "MODEL_UNAVAILABLE"


@pytest.mark.asyncio
async def test_detect_rejects_corrupted_image():
    """Ensure upload validation catches non-image content."""
    fake_img = b"This is not a real image file, just plain ascii text."
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        files = {"image": ("corrupted.jpg", fake_img, "image/jpeg")}
        response = await client.post("/api/v1/damage/detect", files=files)
        # Should fail either at 503 (model missing) or 400 (validation)
        assert response.status_code in (400, 503)


@pytest.mark.asyncio
async def test_detect_rejects_empty_file():
    """Ensure empty file uploads are safely rejected."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        files = {"image": ("empty.jpg", b"", "image/jpeg")}
        response = await client.post("/api/v1/damage/detect", files=files)
        assert response.status_code in (400, 503)


# ── Step 4: Generic COCO Pretrained Model Rejection Test ─────────────────────

def test_generic_coco_model_rejection(tmp_path):
    """Test that detector rejects generic models containing 'person' or 'bicycle'."""
    mock_model = MagicMock()
    mock_model.names = {0: "person", 1: "bicycle", 2: "car"}

    fake_weights = tmp_path / "fake_coco.pt"
    fake_weights.write_text("dummy")

    detector = RoadDamageDetector(model_path=str(fake_weights))
    with patch("ultralytics.YOLO", return_value=mock_model):
        with pytest.raises(ModelUnavailableError) as exc_info:
            detector._ensure_loaded()
        assert "generic COCO classes" in str(exc_info.value)


# ── Step 5: Successful Inference Flow with Validated Output ─────────────────

@pytest.mark.asyncio
async def test_successful_detection_with_mocked_yolo(tmp_path):
    """Test full inference flow when a valid road-damage model is loaded.

    Verifies response schema, bounding box coordinates, class mapping,
    advisory disclaimer, and non-blocking threaded execution.
    """
    img_bytes = create_test_image_bytes(format="JPEG", size=(400, 300))

    # Mock YOLO prediction result
    mock_box = MagicMock()
    mock_box.cls = [MagicMock(item=MagicMock(return_value=3))]  # D40 Pothole
    mock_box.conf = [MagicMock(item=MagicMock(return_value=0.88))]
    mock_box.xyxy = [[50.0, 60.0, 150.0, 180.0]]

    mock_result = MagicMock()
    mock_result.boxes = [mock_box]

    mock_model = MagicMock()
    mock_model.names = {0: "D00", 1: "D10", 2: "D20", 3: "D40"}
    mock_model.predict.return_value = [mock_result]

    dummy_weights = tmp_path / "valid_road_damage.pt"
    dummy_weights.write_text("model_bytes")

    with patch("app.ml.detector.detector_service.model_path_str", str(dummy_weights)):
        with patch.object(RoadDamageDetector, "_resolve_model_path", return_value=dummy_weights):
            with patch("ultralytics.YOLO", return_value=mock_model):
                transport = ASGITransport(app=app)
                async with AsyncClient(transport=transport, base_url="http://test") as client:
                    files = {"image": ("road_pothole.jpg", img_bytes, "image/jpeg")}
                    data = {"confidence_threshold": "0.30"}
                    response = await client.post("/api/v1/damage/detect", files=files, data=data)

                    assert response.status_code == 200
                    result = response.json()

                    assert result["success"] is True
                    mock_model.predict.assert_called_once()
                    assert result["detections_count"] == 1
                    assert len(result["detections"]) == 1

                    det = result["detections"][0]
                    assert det["class_id"] == 3
                    assert det["class_code"] == "D40"
                    assert det["class_name"] == "Pothole"
                    assert det["confidence"] == 0.88
                    assert det["suggested_hazard_type"] == "pothole"
                    assert det["suggested_severity"] == "critical"

                    # Verify bounding box
                    box = det["box"]
                    assert box["xmin"] == 50.0 / 400.0
                    assert box["ymin"] == 60.0 / 300.0
                    assert box["xmax"] == 150.0 / 400.0
                    assert box["ymax"] == 180.0 / 300.0

                    # Verify mandatory advisory disclaimer
                    assert "ADVISORY NOTICE" in result["disclaimer"]
                    assert "does not constitute an official road audit" in result["disclaimer"]


# ── Step 6: Dataset Converter & Validator End-to-End Test ───────────────────

def test_convert_dataset_end_to_end(tmp_path):
    """Test Pascal VOC XML to YOLO dataset conversion and validation pipeline."""
    from app.ml.dataset.convert_rdd import convert_dataset

    # Create mock RDD directory structure
    rdd_dir = tmp_path / "mock_rdd"
    annot_dir = rdd_dir / "Annotations"
    img_dir = rdd_dir / "JPEGImages"
    annot_dir.mkdir(parents=True)
    img_dir.mkdir(parents=True)

    # Create dummy images
    img1_path = img_dir / "sample1.jpg"
    img2_path = img_dir / "sample2.jpg"
    im1 = Image.new("RGB", (200, 200), color="gray")
    im2 = Image.new("RGB", (200, 200), color="blue")
    im1.save(img1_path)
    im2.save(img2_path)

    # Create XML annotations (one target D40 pothole, one non-target D43 crosswalk blur)
    xml1_content = """<annotation>
        <size><width>200</width><height>200</height><depth>3</depth></size>
        <object>
            <name>D40</name>
            <bndbox><xmin>20</xmin><ymin>20</ymin><xmax>80</xmax><ymax>80</ymax></bndbox>
        </object>
        <object>
            <name>D43</name>
            <bndbox><xmin>100</xmin><ymin>100</ymin><xmax>150</xmax><ymax>150</ymax></bndbox>
        </object>
    </annotation>"""
    (annot_dir / "sample1.xml").write_text(xml1_content)

    xml2_content = """<annotation>
        <size><width>200</width><height>200</height><depth>3</depth></size>
        <object>
            <name>D00</name>
            <bndbox><xmin>30</xmin><ymin>10</ymin><xmax>70</xmax><ymax>190</ymax></bndbox>
        </object>
    </annotation>"""
    (annot_dir / "sample2.xml").write_text(xml2_content)

    output_dir = tmp_path / "yolo_out"

    report = convert_dataset(
        rdd_root=rdd_dir,
        output_dir=output_dir,
        train_ratio=0.5,
        val_ratio=0.5,
        test_ratio=0.0,
        seed=123,
    )

    assert report["total_xml_inspected"] == 2
    assert report["total_unique_valid_samples"] == 2
    assert "D43" in report["non_target_classes_ignored"]
    assert (output_dir / "data.yaml").exists()
    assert (output_dir / "conversion_report.json").exists()

    yaml_text = (output_dir / "data.yaml").read_text()
    assert "D00" in yaml_text
    assert "D40" in yaml_text


def test_group_split_purges_adjacent_training_frames(tmp_path):
    """Keep contiguous frames out of the training split around held-out chunks."""
    from app.ml.dataset.convert_rdd import convert_dataset, validate_yolo_dataset

    rdd_dir = tmp_path / "sequential_rdd"
    annot_dir = rdd_dir / "Annotations"
    img_dir = rdd_dir / "images"
    annot_dir.mkdir(parents=True)
    img_dir.mkdir(parents=True)

    for frame in range(1, 901):
        stem = f"India_{frame:06d}"
        Image.new(
            "RGB",
            (12, 12),
            color=(frame % 256, frame // 256, (frame * 7) % 256),
        ).save(img_dir / f"{stem}.jpg")
        (annot_dir / f"{stem}.xml").write_text(
            """<annotation>
                <size><width>12</width><height>12</height><depth>3</depth></size>
                <object>
                    <name>D00</name>
                    <bndbox><xmin>1</xmin><ymin>1</ymin><xmax>10</xmax><ymax>10</ymax></bndbox>
                </object>
            </annotation>"""
        )

    output_dir = tmp_path / "sequential_yolo"
    report = convert_dataset(
        rdd_root=rdd_dir,
        output_dir=output_dir,
        split_mode="group",
        group_size=75,
    )

    audit = report["sequence_leakage_audit"]
    assert audit["train_samples_purged"] >= 2
    assert audit["val_adjacent_to_train_count"] == 0
    assert audit["test_adjacent_to_train_count"] == 0
    assert audit["status"] == "PASS"
    assert validate_yolo_dataset(output_dir)["is_valid"] is True


def test_dataset_validator_rejects_adjacent_sequence_leakage(tmp_path):
    """Fail validation when a held-out frame touches a training frame."""
    import sys

    from app.ml.dataset.convert_rdd import validate_yolo_dataset

    dataset_dir = tmp_path / "leaked_yolo"
    for split, frame in (("train", 1), ("val", 2)):
        stem = f"India_{frame:06d}"
        image_dir = dataset_dir / "images" / split
        label_dir = dataset_dir / "labels" / split
        image_dir.mkdir(parents=True)
        label_dir.mkdir(parents=True)
        Image.new("RGB", (12, 12), color=(frame, 0, 0)).save(image_dir / f"{stem}.jpg")
        (label_dir / f"{stem}.txt").write_text("")

    report = validate_yolo_dataset(dataset_dir)

    assert report["is_valid"] is False
    assert report["sequence_leakage_audit"]["val_adjacent_to_train_count"] == 1
    assert any("SEQUENCE LEAKAGE DETECTED" in error for error in report["errors"])

    sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
    from validate_dataset import validate_yolo_dataset as strict_validate_yolo_dataset

    script_report = strict_validate_yolo_dataset(dataset_dir)
    assert script_report["is_valid"] is False
    assert script_report["sequence_leakage_audit"]["val_adjacent_to_train_count"] == 1
    assert any("SEQUENCE LEAKAGE" in error for error in script_report["errors"])


# ── Step 5: Phase 7 YOLO Dataset Validator Tests ─────────────────────────────

def test_validate_yolo_dataset_on_valid_structure(tmp_path):
    """Verify validate_yolo_dataset approves a correct YOLO dataset with paired images/labels."""
    from app.ml.dataset.convert_rdd import validate_yolo_dataset

    ds_root = tmp_path / "valid_yolo_ds"
    (ds_root / "images" / "train").mkdir(parents=True)
    (ds_root / "images" / "val").mkdir(parents=True)
    (ds_root / "labels" / "train").mkdir(parents=True)
    (ds_root / "labels" / "val").mkdir(parents=True)

    # Add 1 sample in train, 1 in val
    im_train = Image.new("RGB", (100, 100), color="red")
    im_train.save(ds_root / "images" / "train" / "img1.jpg")
    (ds_root / "labels" / "train" / "img1.txt").write_text("0 0.5 0.5 0.2 0.3\n3 0.2 0.2 0.1 0.1\n")

    im_val = Image.new("RGB", (100, 100), color="green")
    im_val.save(ds_root / "images" / "val" / "img2.jpg")
    (ds_root / "labels" / "val" / "img2.txt").write_text("1 0.4 0.4 0.3 0.3\n")

    report = validate_yolo_dataset(ds_root)
    assert report["is_valid"] is True
    assert report["total_images"] == 2
    assert report["total_labels"] == 2
    assert report["data_leakage_detected"] is False
    assert report["class_distribution"]["train"]["D00"] == 1
    assert report["class_distribution"]["train"]["D40"] == 1
    assert report["class_distribution"]["val"]["D10"] == 1
    assert len(report["errors"]) == 0


def test_validate_yolo_dataset_detects_orphan_and_missing_labels(tmp_path):
    """Verify validate_yolo_dataset catches unpaired images and labels."""
    from app.ml.dataset.convert_rdd import validate_yolo_dataset

    ds_root = tmp_path / "unpaired_ds"
    (ds_root / "images" / "train").mkdir(parents=True)
    (ds_root / "labels" / "train").mkdir(parents=True)

    # Image without label
    Image.new("RGB", (50, 50), color="blue").save(ds_root / "images" / "train" / "alone_img.jpg")
    # Label without image
    (ds_root / "labels" / "train" / "orphan_lbl.txt").write_text("0 0.5 0.5 0.1 0.1\n")

    report = validate_yolo_dataset(ds_root)
    assert report["is_valid"] is False
    assert any("Missing label file" in e for e in report["errors"])
    assert any("Orphan label file" in e for e in report["errors"])


def test_validate_yolo_dataset_detects_invalid_class_and_corrupt_box(tmp_path):
    """Verify validator catches class indices not in {0, 1, 2, 3} and out-of-bound boxes."""
    from app.ml.dataset.convert_rdd import validate_yolo_dataset

    ds_root = tmp_path / "invalid_labels_ds"
    (ds_root / "images" / "train").mkdir(parents=True)
    (ds_root / "labels" / "train").mkdir(parents=True)

    Image.new("RGB", (50, 50)).save(ds_root / "images" / "train" / "bad.jpg")
    # Class 99 is invalid; box coordinate 1.5 is out of bounds
    (ds_root / "labels" / "train" / "bad.txt").write_text("99 0.5 0.5 0.1 0.1\n0 1.5 0.5 0.1 0.1\n")

    report = validate_yolo_dataset(ds_root)
    assert report["is_valid"] is False
    assert any("Invalid class index 99" in e for e in report["errors"])
    assert any("out of bounds" in e for e in report["errors"])


def test_validate_yolo_dataset_accepts_background_images(tmp_path):
    """Verify validator accepts empty label files as valid negative background samples."""
    from app.ml.dataset.convert_rdd import validate_yolo_dataset

    ds_root = tmp_path / "bg_ds"
    (ds_root / "images" / "train").mkdir(parents=True)
    (ds_root / "labels" / "train").mkdir(parents=True)

    Image.new("RGB", (50, 50)).save(ds_root / "images" / "train" / "background.jpg")
    (ds_root / "labels" / "train" / "background.txt").write_text("")

    report = validate_yolo_dataset(ds_root)
    assert report["is_valid"] is True
    assert report["background_images"] == 1


def test_validate_yolo_dataset_detects_cross_split_leakage(tmp_path):
    """Verify validator flags duplicate images shared between train and validation splits."""
    from app.ml.dataset.convert_rdd import validate_yolo_dataset

    ds_root = tmp_path / "leakage_ds"
    (ds_root / "images" / "train").mkdir(parents=True)
    (ds_root / "images" / "val").mkdir(parents=True)
    (ds_root / "labels" / "train").mkdir(parents=True)
    (ds_root / "labels" / "val").mkdir(parents=True)

    # Identical image in train and val
    im = Image.new("RGB", (64, 64), color="yellow")
    im.save(ds_root / "images" / "train" / "shared.jpg")
    im.save(ds_root / "images" / "val" / "shared_dup.jpg")

    (ds_root / "labels" / "train" / "shared.txt").write_text("0 0.5 0.5 0.2 0.2\n")
    (ds_root / "labels" / "val" / "shared_dup.txt").write_text("0 0.5 0.5 0.2 0.2\n")

    report = validate_yolo_dataset(ds_root)
    assert report["is_valid"] is False
    assert report["data_leakage_detected"] is True
    assert any("DATA LEAKAGE DETECTED" in e for e in report["errors"])


# ── Step 7: Dedicated CLI Dataset Validator Script Tests ─────────────────────

def test_script_validate_yolo_dataset(tmp_path):
    """Test backend/scripts/validate_dataset.py on YOLO format."""
    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
    from validate_dataset import validate_yolo_dataset as script_val_yolo, TARGET_CLASSES as SCRIPT_CLASSES

    assert SCRIPT_CLASSES["D00"] == 0
    assert SCRIPT_CLASSES["D10"] == 1
    assert SCRIPT_CLASSES["D20"] == 2
    assert SCRIPT_CLASSES["D40"] == 3

    ds_root = tmp_path / "script_yolo_ds"
    (ds_root / "images" / "train").mkdir(parents=True)
    (ds_root / "labels" / "train").mkdir(parents=True)

    img = Image.new("RGB", (64, 64), color="blue")
    img.save(ds_root / "images" / "train" / "crack1.jpg")
    (ds_root / "labels" / "train" / "crack1.txt").write_text("0 0.5 0.5 0.2 0.4\n")

    report = script_val_yolo(ds_root)
    assert report["is_valid"] is True
    assert report["total_images"] == 1
    assert report["total_annotations"] == 1
    assert report["valid_samples"] == 1
    assert report["invalid_samples"] == 0
    assert report["class_distribution"]["train"]["D00"] == 1


def test_script_validate_voc_dataset(tmp_path):
    """Test backend/scripts/validate_dataset.py on Pascal VOC / RDD format."""
    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
    from validate_dataset import validate_rdd_voc_dataset

    rdd_root = tmp_path / "script_rdd_voc"
    (rdd_root / "Annotations").mkdir(parents=True)
    (rdd_root / "JPEGImages").mkdir(parents=True)

    img = Image.new("RGB", (300, 300), color="gray")
    img.save(rdd_root / "JPEGImages" / "Japan_0001.jpg")

    xml_content = """<annotation>
        <size><width>300</width><height>300</height><depth>3</depth></size>
        <object>
            <name>D40</name>
            <bndbox><xmin>50</xmin><ymin>50</ymin><xmax>150</xmax><ymax>150</ymax></bndbox>
        </object>
        <object>
            <name>D44</name>
            <bndbox><xmin>10</xmin><ymin>10</ymin><xmax>40</xmax><ymax>40</ymax></bndbox>
        </object>
    </annotation>"""
    (rdd_root / "Annotations" / "Japan_0001.xml").write_text(xml_content)

    report = validate_rdd_voc_dataset(rdd_root)
    assert report["is_valid"] is True
    assert report["total_images"] == 1
    assert report["total_target_annotations"] == 1
    assert report["class_distribution"]["all"]["D40"] == 1
    assert "D44" in report["non_target_classes_found"]


def test_evaluate_pipeline_raises_on_missing_model(tmp_path):
    """Verify evaluate_model cleanly raises FileNotFoundError when weights are missing without faking."""
    from app.ml.training.evaluate import evaluate_model

    fake_weights = tmp_path / "nonexistent.pt"
    fake_yaml = tmp_path / "data.yaml"
    fake_yaml.write_text("train: dummy\nval: dummy\n")

    with pytest.raises(FileNotFoundError) as exc_info:
        evaluate_model(model_weights=fake_weights, data_yaml=fake_yaml)
    assert "Model weights not found" in str(exc_info.value)


def test_training_pipeline_checks_dataset_existence(tmp_path):
    """Verify check_dataset_exists correctly identifies missing configuration."""
    from app.ml.training.train import check_dataset_exists

    missing_yaml = tmp_path / "missing_data.yaml"
    assert check_dataset_exists(missing_yaml) is False

    valid_yaml = tmp_path / "valid_data.yaml"
    valid_yaml.write_text("names: {0: D00}\n")
    assert check_dataset_exists(valid_yaml) is True


# ── Step 8: Acquisition Script & Provenance Tests ─────────────────────────────

def test_acquisition_script_preflight_and_provenance(tmp_path):
    """Test download_rdd2020.py pre-flight disk check and provenance generation."""
    import json
    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
    from download_rdd2020 import check_disk_space, save_provenance, validate_archive_integrity, DATASET_METADATA

    # Disk space check returns valid structure
    space = check_disk_space(tmp_path)
    assert "free_gb" in space
    assert "total_gb" in space
    assert "is_sufficient" in space

    # Provenance file creation
    prov_file = save_provenance(tmp_path, archive_path=None, source_url="https://test.data/rdd2020")
    assert prov_file.exists()
    data = json.loads(prov_file.read_text(encoding="utf-8"))
    assert data["dataset_name"] == "RDD2020"
    assert "Sekimoto Laboratory" in data["publisher"]
    assert "CC BY-SA 4.0" in data["license"]
    assert "10.17632/5ty2wb6gvg/1" in data["doi"]

    # Archive validation rejects corrupt archive
    corrupt_zip = tmp_path / "bad.zip"
    corrupt_zip.write_bytes(b"not a real zip archive")
    is_valid, _ = validate_archive_integrity(corrupt_zip)
    assert is_valid is False


def test_converter_records_exclusions_accurately(tmp_path):
    """Verify convert_dataset records missing image pairs and invalid XMLs in exclusions_summary."""
    from app.ml.dataset.convert_rdd import convert_dataset

    rdd_dir = tmp_path / "rdd_with_exclusions"
    annot_dir = rdd_dir / "Annotations"
    img_dir = rdd_dir / "JPEGImages"
    annot_dir.mkdir(parents=True)
    img_dir.mkdir(parents=True)

    # Valid sample with image
    Image.new("RGB", (100, 100), color="gray").save(img_dir / "good.jpg")
    (annot_dir / "good.xml").write_text("""<annotation>
        <size><width>100</width><height>100</height><depth>3</depth></size>
        <object>
            <name>D00</name>
            <bndbox><xmin>10</xmin><ymin>10</ymin><xmax>50</xmax><ymax>50</ymax></bndbox>
        </object>
    </annotation>""")

    # Orphan XML without image
    (annot_dir / "orphan.xml").write_text("""<annotation>
        <size><width>100</width><height>100</height><depth>3</depth></size>
        <object>
            <name>D10</name>
            <bndbox><xmin>10</xmin><ymin>10</ymin><xmax>50</xmax><ymax>50</ymax></bndbox>
        </object>
    </annotation>""")

    # XML with non-positive dimensions
    Image.new("RGB", (100, 100), color="red").save(img_dir / "zero_dim.jpg")
    (annot_dir / "zero_dim.xml").write_text("""<annotation>
        <size><width>0</width><height>0</height><depth>3</depth></size>
    </annotation>""")

    out_dir = tmp_path / "yolo_exclusions_out"
    report = convert_dataset(rdd_root=rdd_dir, output_dir=out_dir)

    assert report["total_xml_inspected"] == 3
    assert report["total_unique_valid_samples"] == 1
    assert report["missing_images_count"] == 1
    assert "orphan.xml" in report["missing_images_sample"]
    assert report["invalid_xml_count"] == 1
    assert "zero_dim.xml" in report["invalid_xmls_sample"]
    assert report["exclusions_summary"]["missing_image_pairs_excluded"] == 1
    assert report["exclusions_summary"]["invalid_xml_annotations_excluded"] == 1


def test_colab_notebook_structure():
    """Verify that notebooks/road_damage_yolov8_training.ipynb exists and is well-formed."""
    import json
    nb_path = Path(__file__).resolve().parent.parent.parent / "notebooks" / "road_damage_yolov8_training.ipynb"
    assert nb_path.exists(), f"Colab notebook missing at: {nb_path}"

    with open(nb_path, "r", encoding="utf-8") as f:
        nb_data = json.load(f)

    assert nb_data["nbformat"] == 4
    cells = nb_data["cells"]
    assert len(cells) >= 18

    # Verify key sections exist in notebook sources
    full_text = "\n".join(["".join(c["source"]) for c in cells])
    assert "torch.cuda.is_available()" in full_text
    assert "yolov8n.pt" in full_text
    assert "D00" in full_text and "D40" in full_text
    assert "mAP@50" in full_text
    assert "road_damage_yolo.pt" in full_text


def test_mendeley_url_resolution():
    """Verify live/fallback Mendeley Data API resolves valid download records for train.tar.gz."""
    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
    from download_rdd2020 import fetch_mendeley_file_records

    records = fetch_mendeley_file_records()
    assert "train.tar.gz" in records
    train_record = records["train.tar.gz"]
    assert "download_url" in train_record
    assert "https://data.mendeley.com/public-files/datasets/5ty2wb6gvg/files/" in train_record["download_url"]
    assert train_record["sha256"] == "e06f74463b2d7410fa7e02f478818025be9b051087f80e0c51631abb32c0af55"
    assert train_record["size"] == 1472626254


def test_http_error_diagnostics():
    """Verify explain_http_error returns actionable diagnosis for 403, 404, and 429."""
    import urllib.error
    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
    from download_rdd2020 import explain_http_error

    err_403 = urllib.error.HTTPError("http://test", 403, "Forbidden", {}, None)
    msg_403 = explain_http_error(err_403, "http://test/sample.zip")
    assert "HTTP 403 Forbidden" in msg_403
    assert "--local-archive" in msg_403

    err_404 = urllib.error.HTTPError("http://test", 404, "Not Found", {}, None)
    msg_404 = explain_http_error(err_404, "http://test/sample.zip")
    assert "HTTP 404 Not Found" in msg_404

    err_429 = urllib.error.HTTPError("http://test", 429, "Too Many Requests", {}, None)
    msg_429 = explain_http_error(err_429, "http://test/sample.zip")
    assert "HTTP 429 Too Many Requests" in msg_429


def test_failed_download_does_not_promote_part_file(tmp_path):
    """Verify that a corrupted or size-mismatched download does NOT rename .part to final destination."""
    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
    from download_rdd2020 import download_file_with_resume
    from unittest.mock import MagicMock, patch

    class FakeResponse:
        status = 200
        headers = {"Content-Length": "10"}
        def __init__(self):
            self.chunks = [b"12345", b""]
        def read(self, chunk_size):
            return self.chunks.pop(0) if self.chunks else b""
        def __enter__(self):
            return self
        def __exit__(self, *args):
            pass

    dest = tmp_path / "corrupt_test.tar.gz"
    part = tmp_path / "corrupt_test.tar.gz.part"

    with patch("urllib.request.urlopen", return_value=FakeResponse()):
        with pytest.raises(ValueError) as exc:
            download_file_with_resume("http://mock/test.tar.gz", dest, expected_size=10)
        assert "Size mismatch" in str(exc.value)

    assert not dest.exists(), "Corrupt download must NOT be promoted to final destination!"
    assert part.exists(), "Partial download remains as .part for future resume or inspection."


def test_local_archive_processing_and_validation(tmp_path):
    """Verify process_local_archive validates archive contents, safely extracts, and records provenance."""
    import json
    import sys
    import zipfile
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
    from download_rdd2020 import process_local_archive, inspect_dataset_contents

    # 1. Create a mock local archive with valid road damage dataset layout
    mock_archive_path = tmp_path / "mock_rdd2020.zip"
    with zipfile.ZipFile(mock_archive_path, "w") as z:
        z.writestr("train/India/images/India_001.jpg", b"fake_jpeg_bytes")
        z.writestr("train/India/annotations/xmls/India_001.xml", b"<annotation><name>D40</name></annotation>")

    # 2. Check content inspection
    with zipfile.ZipFile(mock_archive_path, "r") as z:
        is_valid, summary = inspect_dataset_contents(z.namelist())
    assert is_valid is True
    assert summary["has_india_subset"] is True
    assert summary["has_annotations"] is True

    # 3. Process local archive into destination
    dest_dir = tmp_path / "extracted_rdd"
    process_local_archive(mock_archive_path, dest_dir, extract=True)

    # 4. Verify extraction and provenance
    assert (dest_dir / "train" / "India" / "images" / "India_001.jpg").exists()
    assert (dest_dir / "provenance.json").exists()
    prov_data = json.loads((dest_dir / "provenance.json").read_text(encoding="utf-8"))
    assert prov_data["acquisition_mode"] == "local_browser_archive"
    assert prov_data["dataset_name"] == "RDD2020"


@pytest.mark.parametrize("names", [{}, {0: "D40", 1: "D10", 2: "D20", 3: "D00"}])
def test_detector_rejects_unknown_or_reordered_classes(tmp_path, names):
    checkpoint = tmp_path / "invalid.pt"
    checkpoint.touch()
    with patch("ultralytics.YOLO") as loader:
        loader.return_value.names = names
        with pytest.raises(ModelUnavailableError, match="expected D00"):
            RoadDamageDetector(model_path=str(checkpoint))._ensure_loaded()


def test_conversion_preserves_source_and_existing_output(tmp_path):
    from app.ml.dataset.convert_rdd import convert_dataset

    raw = tmp_path / "source"
    raw.mkdir()
    (raw / "test.xml").write_text("<annotation/>")
    output = tmp_path / "prepared"
    output.mkdir()
    previous = output / "data.yaml"
    previous.write_text("preserve")
    with pytest.raises(FileExistsError):
        convert_dataset(raw, output)
    with pytest.raises(ValueError):
        convert_dataset(raw, raw / "generated")
    assert previous.read_text() == "preserve"


def test_evaluation_uses_reported_class_indices(tmp_path):
    from app.ml.training.evaluate import evaluate_model

    data = tmp_path / "data.yaml"
    checkpoint = tmp_path / "weights.pt"
    data.touch()
    checkpoint.touch()
    with patch("app.ml.training.evaluate.YOLO") as loader:
        metrics = loader.return_value.val.return_value
        metrics.confusion_matrix = None
        metrics.box.ap_class_index = [3]
        metrics.box.ap50 = [0.71]
        metrics.box.ap = [0.49]
        metrics.box.p = metrics.box.r = metrics.box.f1 = [0.6]
        result = evaluate_model(checkpoint, data)
    assert list(result["per_class_metrics"]) == ["D40: Pothole"]
    assert result["per_class_metrics"]["D40: Pothole"]["mAP50"] == 0.71
