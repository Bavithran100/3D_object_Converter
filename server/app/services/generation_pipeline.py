import logging
import time
from pathlib import Path

from ..config import get_settings
from ..database import SessionLocal
from ..models import GenerationJob
from .image_processor import preprocess_image
from .mesh_service import process_and_export_mesh
from .trellis_service import get_3d_provider
from .vision_service import analyze_image_with_groq, analyze_text_prompt_with_groq

logger = logging.getLogger(__name__)
settings = get_settings()


def _update_job(db, job: GenerationJob, **fields) -> None:
    for k, v in fields.items():
        setattr(job, k, v)
    db.commit()
    db.refresh(job)


def run_generation_pipeline(job_id: str, seed: int = 42, texture_size: int = 1024, enhance_prompt: bool = True) -> None:
    """Background pipeline: Preprocess -> Groq Vision -> TRELLIS 3D -> Trimesh Repair/Export."""
    started = time.perf_counter()
    db = SessionLocal()

    try:
        job = db.query(GenerationJob).filter(GenerationJob.id == job_id).first()
        if not job:
            return

        job_dir = settings.storage_path / "jobs" / job.id
        job_dir.mkdir(parents=True, exist_ok=True)
        provider = get_3d_provider()

        if job.mode in ("image", "multi_image"):
            raw_paths = [Path(p) for p in (job.input_image_paths or [])]
            if not raw_paths:
                raise ValueError("No input images attached to job")

            # Step 1: OpenCV / rembg foreground extraction
            _update_job(
                db,
                job,
                status="preprocessing",
                progress=15,
                current_step_label="Removing background & centering object",
            )
            processed_paths: list[Path] = []
            for idx, src in enumerate(raw_paths):
                out_png = job_dir / f"processed_{idx}.png"
                processed_paths.append(preprocess_image(src, out_png))

            _update_job(db, job, processed_image_path=str(processed_paths[0]))

            # Step 2: Groq Vision Recognition & Dimension Estimation
            _update_job(
                db,
                job,
                status="vision_analysis",
                progress=35,
                current_step_label="Recognizing object & estimating real-world dimensions",
            )
            vision_meta = analyze_image_with_groq(processed_paths[0])
            if vision_meta:
                _update_job(
                    db,
                    job,
                    object_name=vision_meta["object_name"],
                    category=vision_meta["category"],
                    description=vision_meta["description"],
                    tags=vision_meta["tags"],
                    estimated_dimensions_cm=vision_meta["estimated_dimensions_cm"],
                )
            else:
                _update_job(
                    db,
                    job,
                    object_name=raw_paths[0].stem.replace("_", " ").title()[:80],
                    category="Object",
                    estimated_dimensions_cm={"width": 12.0, "height": 12.0, "depth": 12.0},
                )

            # Step 3: 3D Reconstruction via TRELLIS
            _update_job(
                db,
                job,
                status="reconstructing_3d",
                progress=60,
                current_step_label=f"Generating 3D geometry & textures ({provider.name})",
                provider_used=provider.name,
            )
            raw_glb = job_dir / "raw_model.glb"
            provider.generate_from_images(
                processed_paths,
                raw_glb,
                seed=seed,
                texture_size=texture_size,
            )

        elif job.mode == "text":
            if not job.prompt:
                raise ValueError("Text prompt is required")

            _update_job(
                db,
                job,
                status="vision_analysis",
                progress=25,
                current_step_label="Enhancing prompt & estimating target scale",
            )
            final_prompt, text_meta = analyze_text_prompt_with_groq(job.prompt, should_enhance=enhance_prompt)
            meta_updates = {"enhanced_prompt": final_prompt}
            if text_meta:
                meta_updates.update(
                    {
                        "object_name": text_meta["object_name"],
                        "category": text_meta["category"],
                        "description": text_meta["description"],
                        "tags": text_meta["tags"],
                        "estimated_dimensions_cm": text_meta["estimated_dimensions_cm"],
                    }
                )
            else:
                meta_updates.update(
                    {
                        "object_name": job.prompt[:80],
                        "category": "Text Concept",
                        "estimated_dimensions_cm": {"width": 12.0, "height": 12.0, "depth": 12.0},
                    }
                )
            _update_job(db, job, **meta_updates)

            _update_job(
                db,
                job,
                status="reconstructing_3d",
                progress=60,
                current_step_label=f"Synthesizing 3D model from text ({provider.name})",
                provider_used=provider.name,
            )
            raw_glb = job_dir / "raw_model.glb"
            provider.generate_from_text(
                final_prompt,
                raw_glb,
                seed=seed,
                texture_size=texture_size,
            )
        else:
            raise ValueError(f"Unsupported generation mode: {job.mode}")

        # Step 4: Trimesh Repair, Scaling & Export (GLB, OBJ, STL)
        _update_job(
            db,
            job,
            status="mesh_processing",
            progress=85,
            current_step_label="Repairing mesh & exporting GLB / OBJ / printable STL",
        )
        export_info = process_and_export_mesh(
            raw_glb,
            job_dir,
            estimated_dimensions_cm=job.estimated_dimensions_cm,
        )

        elapsed = round(time.perf_counter() - started, 2)
        _update_job(
            db,
            job,
            status="completed",
            progress=100,
            current_step_label="3D model ready",
            glb_path=export_info["glb_path"],
            obj_path=export_info["obj_path"],
            stl_path=export_info["stl_path"],
            mesh_stats=export_info["mesh_stats"],
            duration_seconds=elapsed,
        )
    except Exception as exc:
        logger.exception("Generation job %s failed", job_id)
        job = db.query(GenerationJob).filter(GenerationJob.id == job_id).first()
        if job:
            _update_job(
                db,
                job,
                status="failed",
                current_step_label="Generation failed",
                error_message=str(exc)[:2000],
                duration_seconds=round(time.perf_counter() - started, 2),
            )
    finally:
        db.close()
