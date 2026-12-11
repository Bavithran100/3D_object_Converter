import hashlib
import logging
import shutil
from abc import ABC, abstractmethod
from pathlib import Path
from typing import Any

import httpx
import numpy as np
import trimesh

from ..config import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()


class Base3DProvider(ABC):
    name: str

    @abstractmethod
    def generate_from_images(
        self,
        image_paths: list[Path],
        output_glb_path: Path,
        seed: int = 42,
        texture_size: int = 1024,
    ) -> Path:
        raise NotImplementedError

    @abstractmethod
    def generate_from_text(
        self,
        prompt: str,
        output_glb_path: Path,
        seed: int = 42,
        texture_size: int = 1024,
    ) -> Path:
        raise NotImplementedError


def _extract_file_path_from_gradio_result(result: Any) -> Path | None:
    if isinstance(result, str) and Path(result).exists():
        return Path(result)
    if isinstance(result, dict):
        for key in ("value", "path", "url"):
            val = result.get(key)
            if isinstance(val, str) and Path(val).exists():
                return Path(val)
    if isinstance(result, (list, tuple)):
        for item in result:
            found = _extract_file_path_from_gradio_result(item)
            if found is not None:
                return found
    return None


class TrellisHFProvider(Base3DProvider):
    """Calls a Microsoft TRELLIS Gradio Space hosted on Hugging Face ZeroGPU."""

    name = "trellis_hf"

    @staticmethod
    def _normalize_space_id(raw_space: str) -> str:
        val = raw_space.strip().rstrip("/")
        prefix = "https://huggingface.co/spaces/"
        if val.startswith(prefix):
            return val[len(prefix) :]
        return val

    def _connect(self):
        from gradio_client import Client

        space_id = self._normalize_space_id(settings.HF_SPACE_ID)
        return Client(
            space_id,
            token=settings.HF_TOKEN or None,
        )

    @staticmethod
    def _available_endpoints(client) -> set[str]:
        # Avoid gradio_client.view_api() bug with boolean additionalProperties in Gradio 5 schemas
        try:
            headers = {"Authorization": f"Bearer {settings.HF_TOKEN}"} if settings.HF_TOKEN else {}
            resp = httpx.get(
                f"{client.src.rstrip('/')}/gradio_api/info?serialize=False",
                headers=headers,
                timeout=15.0,
            )
            if resp.status_code == 200:
                named = resp.json().get("named_endpoints", {})
                if isinstance(named, dict):
                    return set(named.keys())
        except Exception as exc:
            logger.debug("Direct /gradio_api/info lookup failed: %s", exc)

        try:
            api = client.view_api(return_format="dict")
            named = api.get("named_endpoints", {}) if isinstance(api, dict) else {}
            return set(named.keys())
        except Exception:
            return set()

    def generate_from_images(
        self,
        image_paths: list[Path],
        output_glb_path: Path,
        seed: int = 42,
        texture_size: int = 1024,
    ) -> Path:
        from gradio_client import handle_file

        if not image_paths:
            raise ValueError("At least one input image is required")

        output_glb_path.parent.mkdir(parents=True, exist_ok=True)
        client = self._connect()
        endpoints = self._available_endpoints(client)
        logger.info("Connected to HF Space %s (endpoints: %s)", settings.HF_SPACE_ID, sorted(endpoints))

        if "/start_session" in endpoints:
            try:
                client.predict(api_name="/start_session")
            except Exception as exc:
                logger.debug("/start_session skipped: %s", exc)

        # Case 1: Combined single-call endpoint (/generate_and_extract_glb on microsoft/TRELLIS)
        if "/generate_and_extract_glb" in endpoints:
            multiimages = (
                [{"image": handle_file(str(p)), "caption": ""} for p in image_paths[:4]]
                if len(image_paths) > 1
                else []
            )
            res = client.predict(
                image=handle_file(str(image_paths[0])),
                multiimages=multiimages,
                seed=seed,
                ss_guidance_strength=7.5,
                ss_sampling_steps=12,
                slat_guidance_strength=3.0,
                slat_sampling_steps=12,
                multiimage_algo="stochastic",
                mesh_simplify=0.95,
                texture_size=texture_size,
                api_name="/generate_and_extract_glb",
            )
            glb_src = _extract_file_path_from_gradio_result(res)
            if glb_src:
                shutil.copyfile(glb_src, output_glb_path)
                return output_glb_path

        # Case 2: Custom single-endpoint wrapper (/generate_3d or /generate_glb)
        for direct_ep in ("/generate_3d", "/generate_glb"):
            if direct_ep in endpoints:
                res = client.predict(
                    handle_file(str(image_paths[0])),
                    api_name=direct_ep,
                )
                glb_src = _extract_file_path_from_gradio_result(res)
                if glb_src:
                    shutil.copyfile(glb_src, output_glb_path)
                    return output_glb_path

        # Case 3: Two-step TRELLIS Space (/image_to_3d -> /extract_glb)
        if "/image_to_3d" in endpoints:
            multi_images = len(image_paths) > 1
            if multi_images:
                try:
                    state_res = client.predict(
                        image=handle_file(str(image_paths[0])),
                        multiimages=[{"image": handle_file(str(p))} for p in image_paths[:4]],
                        seed=seed,
                        ss_guidance_strength=7.5,
                        ss_sampling_steps=12,
                        slat_guidance_strength=3.0,
                        slat_sampling_steps=12,
                        multiimage_algo="stochastic",
                        api_name="/image_to_3d",
                    )
                except Exception:
                    state_res = client.predict(
                        handle_file(str(image_paths[0])),
                        api_name="/image_to_3d",
                    )
            else:
                try:
                    state_res = client.predict(
                        image=handle_file(str(image_paths[0])),
                        seed=seed,
                        ss_guidance_strength=7.5,
                        ss_sampling_steps=12,
                        slat_guidance_strength=3.0,
                        slat_sampling_steps=12,
                        api_name="/image_to_3d",
                    )
                except Exception:
                    state_res = client.predict(
                        handle_file(str(image_paths[0])),
                        api_name="/image_to_3d",
                    )

            state_buffer = state_res[0] if isinstance(state_res, (list, tuple)) else state_res

            if "/extract_glb" in endpoints:
                try:
                    glb_res = client.predict(
                        state=state_buffer,
                        mesh_simplify=0.95,
                        texture_size=texture_size,
                        api_name="/extract_glb",
                    )
                except Exception:
                    glb_res = client.predict(state_buffer, api_name="/extract_glb")
                glb_src = _extract_file_path_from_gradio_result(glb_res)
                if glb_src:
                    shutil.copyfile(glb_src, output_glb_path)
                    return output_glb_path

        raise RuntimeError(
            f"HF Space '{settings.HF_SPACE_ID}' did not return a .glb file. "
            f"Detected endpoints: {sorted(endpoints)}"
        )

    def generate_from_text(
        self,
        prompt: str,
        output_glb_path: Path,
        seed: int = 42,
        texture_size: int = 1024,
    ) -> Path:
        output_glb_path.parent.mkdir(parents=True, exist_ok=True)
        client = self._connect()
        endpoints = self._available_endpoints(client)

        if "/text_to_3d" not in endpoints:
            # Fallback: synthesize a clean studio product image via FLUX.1-schnell Space, then run Image-to-3D
            from gradio_client import Client

            logger.info("Space '%s' has no /text_to_3d; synthesizing concept image via FLUX.1-schnell", settings.HF_SPACE_ID)
            t2i_client = Client("black-forest-labs/FLUX.1-schnell", token=settings.HF_TOKEN or None)
            img_prompt = (
                f"{prompt}, single isolated physical object centered on a pure white studio background, "
                "product photography, clean lighting, no text"
            )
            t2i_res = t2i_client.predict(
                prompt=img_prompt,
                seed=seed,
                randomize_seed=False,
                width=1024,
                height=1024,
                num_inference_steps=4,
                api_name="/infer",
            )
            img_path = _extract_file_path_from_gradio_result(t2i_res)
            if not img_path:
                raise RuntimeError("Text-to-Image concept synthesis failed to produce an image")
            return self.generate_from_images(
                [img_path],
                output_glb_path,
                seed=seed,
                texture_size=texture_size,
            )

        try:
            state_res = client.predict(
                prompt=prompt,
                seed=seed,
                ss_guidance_strength=7.5,
                ss_sampling_steps=25,
                slat_guidance_strength=7.5,
                slat_sampling_steps=25,
                api_name="/text_to_3d",
            )
        except Exception:
            state_res = client.predict(prompt, api_name="/text_to_3d")

        state_buffer = state_res[0] if isinstance(state_res, (list, tuple)) else state_res
        glb_src = _extract_file_path_from_gradio_result(state_res)
        if glb_src:
            shutil.copyfile(glb_src, output_glb_path)
            return output_glb_path

        if "/extract_glb" in endpoints:
            try:
                glb_res = client.predict(
                    state=state_buffer,
                    mesh_simplify=0.95,
                    texture_size=texture_size,
                    api_name="/extract_glb",
                )
            except Exception:
                glb_res = client.predict(state_buffer, api_name="/extract_glb")
            glb_src = _extract_file_path_from_gradio_result(glb_res)
            if glb_src:
                shutil.copyfile(glb_src, output_glb_path)
                return output_glb_path

        raise RuntimeError(f"HF Space '{settings.HF_SPACE_ID}' failed to extract GLB for text prompt.")


class DemoProceduralProvider(Base3DProvider):
    """Offline procedural mesh generator for UI/pipeline testing when AI_PROVIDER=demo."""

    name = "demo_procedural"

    def _build_mesh(self, key: str, output_glb_path: Path) -> Path:
        output_glb_path.parent.mkdir(parents=True, exist_ok=True)
        digest = int(hashlib.sha256(key.encode("utf-8")).hexdigest()[:8], 16)
        variant = digest % 3

        if variant == 0:
            base = trimesh.creation.icosphere(subdivisions=3, radius=0.45)
            ring = trimesh.creation.torus(major_radius=0.58, minor_radius=0.11, major_sections=48, minor_sections=24)
            base.visual.vertex_colors = np.array([72, 187, 255, 255], dtype=np.uint8)
            ring.visual.vertex_colors = np.array([251, 146, 60, 255], dtype=np.uint8)
            scene = trimesh.Scene([base, ring])
        elif variant == 1:
            body = trimesh.creation.cylinder(radius=0.38, height=0.75, sections=48)
            handle = trimesh.creation.torus(major_radius=0.22, minor_radius=0.055, major_sections=32, minor_sections=16)
            handle.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2, [1, 0, 0]))
            handle.apply_translation([0.4, 0, 0])
            body.visual.vertex_colors = np.array([226, 232, 240, 255], dtype=np.uint8)
            handle.visual.vertex_colors = np.array([56, 189, 248, 255], dtype=np.uint8)
            scene = trimesh.Scene([body, handle])
        else:
            pedestal = trimesh.creation.box(extents=[0.9, 0.9, 0.22])
            pedestal.apply_translation([0, 0, -0.35])
            spire = trimesh.creation.cone(radius=0.36, height=0.85, sections=36)
            spire.apply_translation([0, 0, 0.15])
            pedestal.visual.vertex_colors = np.array([51, 65, 85, 255], dtype=np.uint8)
            spire.visual.vertex_colors = np.array([52, 211, 153, 255], dtype=np.uint8)
            scene = trimesh.Scene([pedestal, spire])

        scene.export(output_glb_path, file_type="glb")
        return output_glb_path

    def generate_from_images(
        self,
        image_paths: list[Path],
        output_glb_path: Path,
        seed: int = 42,
        texture_size: int = 1024,
    ) -> Path:
        return self._build_mesh(image_paths[0].name if image_paths else str(seed), output_glb_path)

    def generate_from_text(
        self,
        prompt: str,
        output_glb_path: Path,
        seed: int = 42,
        texture_size: int = 1024,
    ) -> Path:
        return self._build_mesh(prompt, output_glb_path)


def get_3d_provider() -> Base3DProvider:
    if settings.AI_PROVIDER.lower() == "demo":
        return DemoProceduralProvider()
    return TrellisHFProvider()
