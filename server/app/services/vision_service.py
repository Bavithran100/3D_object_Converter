import base64
import json
import logging
from pathlib import Path
from typing import Any

import httpx

from ..config import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()

GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions"


def _extract_json(text: str) -> dict[str, Any] | None:
    text = text.strip()
    if text.startswith("```"):
        lines = text.splitlines()
        if len(lines) >= 3:
            text = "\n".join(lines[1:-1]).strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        start = text.find("{")
        end = text.rfind("}")
        if start != -1 and end > start:
            try:
                return json.loads(text[start : end + 1])
            except json.JSONDecodeError:
                return None
    return None


def _normalize_vision_payload(data: dict[str, Any] | None) -> dict[str, Any] | None:
    if not isinstance(data, dict):
        return None
    dims = data.get("estimated_dimensions_cm") or {}
    try:
        width = max(0.5, float(dims.get("width", 12.0)))
        height = max(0.5, float(dims.get("height", 12.0)))
        depth = max(0.5, float(dims.get("depth", 12.0)))
    except (TypeError, ValueError):
        width, height, depth = 12.0, 12.0, 12.0

    tags = data.get("tags") or []
    if not isinstance(tags, list):
        tags = []

    return {
        "object_name": str(data.get("object_name") or "3D Object")[:180],
        "category": str(data.get("category") or "General")[:80],
        "description": str(data.get("description") or "")[:1000],
        "tags": [str(t).strip()[:40] for t in tags[:8] if str(t).strip()],
        "estimated_dimensions_cm": {
            "width": round(width, 2),
            "height": round(height, 2),
            "depth": round(depth, 2),
        },
    }


def analyze_image_with_groq(image_path: Path) -> dict[str, Any] | None:
    """Identify object, tags, and realistic real-world dimensions via Groq Vision LLM."""
    if not settings.GROQ_API_KEY:
        return None

    try:
        raw_bytes = image_path.read_bytes()
        b64_img = base64.b64encode(raw_bytes).decode("ascii")
        mime = "image/png" if image_path.suffix.lower() == ".png" else "image/jpeg"

        prompt = (
            "Analyze the main physical object in this image for 3D reconstruction and 3D printing. "
            "Respond strictly in JSON with keys: "
            '"object_name" (short title), '
            '"category" (single category like Furniture, Kitchenware, Electronics, Toy, Architecture, Vehicle, Accessory), '
            '"description" (1-2 concise sentences describing shape, materials, and details), '
            '"tags" (array of 3-6 lowercase keywords), '
            '"estimated_dimensions_cm" (object with numeric "width", "height", "depth" in centimeters for a typical real-world or tabletop scale).'
        )

        payload = {
            "model": settings.GROQ_VISION_MODEL,
            "messages": [
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": prompt},
                        {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{b64_img}"}},
                    ],
                }
            ],
            "temperature": 0.2,
            "max_tokens": 450,
            "response_format": {"type": "json_object"},
        }

        with httpx.Client(timeout=20.0) as client:
            resp = client.post(
                GROQ_CHAT_URL,
                headers={
                    "Authorization": f"Bearer {settings.GROQ_API_KEY}",
                    "Content-Type": "application/json",
                },
                json=payload,
            )
            resp.raise_for_status()
            content = resp.json()["choices"][0]["message"]["content"]
            return _normalize_vision_payload(_extract_json(content))
    except Exception as exc:
        logger.warning("Groq vision analysis skipped/failed: %s", exc)
        return None


def analyze_text_prompt_with_groq(prompt: str, should_enhance: bool = True) -> tuple[str, dict[str, Any] | None]:
    """Optionally enrich a Text-to-3D prompt and estimate target metadata via Groq."""
    if not settings.GROQ_API_KEY:
        return prompt, None

    try:
        instruction = (
            f'User 3D object prompt: "{prompt}".\n'
            "Respond strictly in JSON with keys: "
            '"enhanced_prompt" (a concise, vivid single-object 3D generation prompt with clear silhouette, materials, and isolated subject, max 40 words), '
            '"object_name" (short title), '
            '"category" (single category), '
            '"description" (1 sentence), '
            '"tags" (3-5 lowercase keywords), '
            '"estimated_dimensions_cm" (object with numeric "width", "height", "depth" in cm).'
        )

        payload = {
            "model": settings.GROQ_VISION_MODEL,
            "messages": [{"role": "user", "content": instruction}],
            "temperature": 0.3,
            "max_tokens": 350,
            "response_format": {"type": "json_object"},
        }

        with httpx.Client(timeout=15.0) as client:
            resp = client.post(
                GROQ_CHAT_URL,
                headers={
                    "Authorization": f"Bearer {settings.GROQ_API_KEY}",
                    "Content-Type": "application/json",
                },
                json=payload,
            )
            resp.raise_for_status()
            content = resp.json()["choices"][0]["message"]["content"]
            parsed = _extract_json(content) or {}
            enhanced = str(parsed.get("enhanced_prompt") or prompt).strip() if should_enhance else prompt
            return enhanced or prompt, _normalize_vision_payload(parsed)
    except Exception as exc:
        logger.warning("Groq text prompt enrichment skipped/failed: %s", exc)
        return prompt, None
