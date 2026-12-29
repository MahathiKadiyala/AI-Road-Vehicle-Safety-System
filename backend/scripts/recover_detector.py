"""Stage the verified six-epoch Colab export without replacing the active model."""

import argparse
import base64
import hashlib
import io
import re
from pathlib import Path
from zipfile import ZipFile

EXPECTED = "918f29ac5be236f2c0bce089bf9693a3d97207db1c36607e2a9aa173e878383e"
MODEL = "road_damage_yolo.pt"


def recover(source: Path) -> Path:
    if source.stat().st_size > 64 * 1024**2:
        raise ValueError("Unexpected export size")
    data = source.read_bytes()
    if source.suffix.lower() == ".ipynb":
        link = re.search(rb"data:application/zip;base64,(UEsD[A-Za-z0-9+/=]+)", data)
        if not link:
            raise ValueError("Notebook has no saved ZIP output")
        data = base64.b64decode(link[1], validate=True)
    with ZipFile(io.BytesIO(data)) as archive:
        if sorted(archive.namelist()) != ["road_damage_yolo.evaluation.json", MODEL]:
            raise ValueError("Unexpected files in export")
        if archive.getinfo(MODEL).file_size > 16 * 1024**2:
            raise ValueError("Unexpected checkpoint size")
        weights = archive.read(MODEL)
    if hashlib.sha256(weights).hexdigest() != EXPECTED:
        raise ValueError("Checkpoint does not match the evaluated model")
    target = Path(__file__).resolve().parents[1] / "app/ml/artifacts/candidate_918f29ac.pt"
    with target.open("xb") as output:
        output.write(weights)
    return target


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    print(recover(parser.parse_args().source))
