#!/usr/bin/env python3
"""Download the trained classifier of Aegis Shield into ml/models/shield/ and check its SHA-256. Standard library only.

Files that are already there and correct are kept. Other files, for example a model you trained, need --force.
"""

import hashlib
import sys
import urllib.error
import urllib.request
from pathlib import Path

RELEASE = "https://github.com/AbderrahimNeji/aegis/releases/download/shield-v1"
FILES = {
    "model.onnx": "250bfc93441d8017ae212afc61e7ef23f89bdccc016a1155fe51f909947c058b",
    "tokenizer.json": "78a060608ff0e28a71f287881ab1cba9db18985c821ede2b6cb41dbd7080c4bf",
    "shield.json": "baef760f85ad4faa05effa3b76309fb8f9cffe4669aad5bb2ad16187fb8957e5",
}
FOLDER = Path(__file__).resolve().parents[1] / "ml/models/shield"


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as f:
        while chunk := f.read(1 << 20):
            digest.update(chunk)
    return digest.hexdigest()


def main(force: bool, folder: Path = FOLDER, release: str = RELEASE) -> None:
    missing = [n for n, digest in FILES.items() if not (folder / n).exists() or sha256(folder / n) != digest]
    if not missing:
        print(f"The classifier is already in {folder}")
        return
    other = [n for n in missing if (folder / n).exists()]
    if other and not force:
        sys.exit(f"{folder} holds another model ({', '.join(other)}): use --force to replace it")
    folder.mkdir(parents=True, exist_ok=True)
    parts = []
    try:
        for name in missing:
            part = folder / f"{name}.part"
            parts.append(part)
            print(f"Downloading {name}...", flush=True)
            with urllib.request.urlopen(f"{release}/{name}", timeout=60) as r, part.open("wb") as f:
                while chunk := r.read(1 << 20):
                    f.write(chunk)
            if sha256(part) != FILES[name]:
                sys.exit(f"{name} is not the expected file: download refused")
        for name in missing:  # only once everything is checked, so that two models are never mixed
            (folder / f"{name}.part").replace(folder / name)
    finally:
        for part in parts:
            part.unlink(missing_ok=True)
    print(f"Done: {folder}\nIf Aegis is running: docker compose restart api worker shield")


if __name__ == "__main__":
    try:
        main("--force" in sys.argv[1:])
    except (urllib.error.URLError, OSError) as exc:
        sys.exit(f"download failed: {exc}")
