import logging
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageOps

logger = logging.getLogger(__name__)


def _remove_background_rembg(pil_img: Image.Image) -> Image.Image | None:
    u2net_path = Path.home() / ".u2net" / "u2net.onnx"
    if not u2net_path.exists() or u2net_path.stat().st_size < 1_000_000:
        logger.info("rembg u2net model not cached locally; using fast OpenCV foreground extraction")
        return None
    try:
        from rembg import remove

        result = remove(pil_img)
        if isinstance(result, Image.Image):
            return result.convert("RGBA")
    except Exception as exc:
        logger.info("rembg unavailable or skipped (%s); falling back to OpenCV foreground extraction", exc)
    return None


def _remove_background_grabcut(rgba_img: Image.Image) -> Image.Image:
    """Lightweight OpenCV GrabCut fallback when rembg is not installed."""
    arr = np.array(rgba_img)
    # If image already carries meaningful transparency, keep it as-is
    if arr.shape[2] == 4 and np.min(arr[:, :, 3]) < 245:
        return rgba_img

    rgb = arr[:, :, :3]
    h, w = rgb.shape[:2]
    if h < 16 or w < 16:
        return rgba_img

    mask = np.zeros((h, w), np.uint8)
    bgd_model = np.zeros((1, 65), np.float64)
    fgd_model = np.zeros((1, 65), np.float64)
    margin_x = max(2, int(w * 0.06))
    margin_y = max(2, int(h * 0.06))
    rect = (margin_x, margin_y, max(4, w - 2 * margin_x), max(4, h - 2 * margin_y))

    try:
        cv2.grabCut(rgb, mask, rect, bgd_model, fgd_model, 3, cv2.GC_INIT_WITH_RECT)
        fg_mask = np.where((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD), 255, 0).astype("uint8")
        # Feather mask slightly
        fg_mask = cv2.GaussianBlur(fg_mask, (5, 5), 0)
        if np.count_nonzero(fg_mask > 20) < (h * w * 0.03):
            # If GrabCut collapsed, keep full image opaque
            return rgba_img
        out = arr.copy()
        out[:, :, 3] = fg_mask
        return Image.fromarray(out, mode="RGBA")
    except Exception as exc:
        logger.warning("OpenCV GrabCut fallback failed (%s); keeping original image", exc)
        return rgba_img


def preprocess_image(input_path: Path, output_path: Path, canvas_size: int = 1024) -> Path:
    """Normalize orientation, extract foreground object, center, and pad on a square RGBA PNG."""
    output_path.parent.mkdir(parents=True, exist_ok=True)

    with Image.open(input_path) as raw:
        img = ImageOps.exif_transpose(raw).convert("RGBA")

    # Resize large inputs before segmentation to keep preprocessing fast
    max_dim = max(img.size)
    if max_dim > 1536:
        scale = 1536 / max_dim
        img = img.resize((int(img.width * scale), int(img.height * scale)), Image.Resampling.LANCZOS)

    segmented = _remove_background_rembg(img)
    if segmented is None:
        segmented = _remove_background_grabcut(img)

    alpha = np.array(segmented)[:, :, 3]
    ys, xs = np.where(alpha > 20)
    if len(xs) > 0 and len(ys) > 0:
        x0, x1 = int(xs.min()), int(xs.max()) + 1
        y0, y1 = int(ys.min()), int(ys.max()) + 1
        cropped = segmented.crop((x0, y0, x1, y1))
    else:
        cropped = segmented

    # Fit cropped foreground into 85% of the square canvas
    target_box = int(canvas_size * 0.85)
    cw, ch = cropped.size
    scale = min(target_box / max(cw, 1), target_box / max(ch, 1))
    new_w = max(1, int(cw * scale))
    new_h = max(1, int(ch * scale))
    resized = cropped.resize((new_w, new_h), Image.Resampling.LANCZOS)

    canvas = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    offset_x = (canvas_size - new_w) // 2
    offset_y = (canvas_size - new_h) // 2
    canvas.paste(resized, (offset_x, offset_y), resized)
    canvas.save(output_path, format="PNG")
    return output_path
