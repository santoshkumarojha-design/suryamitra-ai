"""Private file storage. Names are random, and files are only ever served through an ownership check."""
import io
import struct
import uuid
from pathlib import Path

from fastapi import HTTPException, UploadFile
from PIL import Image

from app.core.config import get_settings

IMAGE_TYPES = {"JPEG": ("image/jpeg", ".jpg"), "PNG": ("image/png", ".png"), "WEBP": ("image/webp", ".webp")}
MAX_PIXELS = 60_000_000


def storage_path(key: str) -> Path:
    root = get_settings().upload_dir.resolve()
    path = (root / key).resolve()
    if not path.is_relative_to(root):
        raise HTTPException(404, "Not found.")
    return path


def save(data: bytes, suffix: str) -> str:
    key = f"{uuid.uuid4().hex}{suffix}"
    path = storage_path(key)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return key


def delete(key: str | None) -> None:
    if key:
        storage_path(key).unlink(missing_ok=True)


def read_limited(upload: UploadFile, limit_mb: int) -> bytes:
    data = upload.file.read(limit_mb * 1024 * 1024 + 1)
    if len(data) > limit_mb * 1024 * 1024:
        raise HTTPException(413, f"This file is larger than {limit_mb} MB.")
    if not data:
        raise HTTPException(422, "This file is empty.")
    return data


def check_image(data: bytes) -> tuple[str, str, int, int]:
    """Return (content type, suffix, width, height), judged from the bytes, never from the file name."""
    try:
        with Image.open(io.BytesIO(data), formats=list(IMAGE_TYPES)) as img:
            fmt, (w, h) = img.format, img.size
            if w * h > MAX_PIXELS:
                raise HTTPException(422, "This photo has too many pixels. Use one under 60 megapixels.")
            img.verify()
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(422, "This is not a readable JPEG, PNG or WebP photo.") from e
    if min(w, h) < 320:
        raise HTTPException(422, "This photo is too small. Use one at least 320 pixels on each side.")
    content_type, suffix = IMAGE_TYPES[fmt or ""]
    return content_type, suffix, w, h


def check_glb(data: bytes) -> None:
    if len(data) < 20 or data[:4] != b"glTF":
        raise HTTPException(422, "This is not a GLB file.")
    version, length = struct.unpack("<II", data[4:12])
    if version != 2 or length != len(data):
        raise HTTPException(422, "This GLB file is damaged or uses an unsupported version. Export it as glTF 2.0.")
