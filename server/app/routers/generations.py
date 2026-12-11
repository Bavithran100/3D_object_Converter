import re
import shutil
import uuid
from pathlib import Path
from typing import Literal

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    HTTPException,
    UploadFile,
    status,
)
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..dependencies import get_current_user
from ..models import GenerationJob, User
from ..schemas import GenerationJobOut, TextGenerationRequest
from ..services.generation_pipeline import run_generation_pipeline

router = APIRouter(prefix="/api/generations", tags=["Generations"])
settings = get_settings()

ALLOWED_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp"}


def job_to_out(job: GenerationJob) -> GenerationJobOut:
    return GenerationJobOut(
        id=job.id,
        user_id=job.user_id,
        mode=job.mode,
        prompt=job.prompt,
        enhanced_prompt=job.enhanced_prompt,
        status=job.status,
        progress=job.progress,
        current_step_label=job.current_step_label,
        error_message=job.error_message,
        object_name=job.object_name,
        category=job.category,
        description=job.description,
        tags=job.tags,
        estimated_dimensions_cm=job.estimated_dimensions_cm,
        mesh_stats=job.mesh_stats,
        has_glb=bool(job.glb_path and Path(job.glb_path).exists()),
        has_obj=bool(job.obj_path and Path(job.obj_path).exists()),
        has_stl=bool(job.stl_path and Path(job.stl_path).exists()),
        has_preview_image=bool(
            (job.processed_image_path and Path(job.processed_image_path).exists())
            or (job.input_image_paths and len(job.input_image_paths) > 0)
        ),
        provider_used=job.provider_used,
        duration_seconds=job.duration_seconds,
        created_at=job.created_at,
        updated_at=job.updated_at,
    )


def _get_authorized_job(job_id: str, current_user: User, db: Session) -> GenerationJob:
    job = db.query(GenerationJob).filter(GenerationJob.id == job_id).first()
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Generation job not found")
    if job.user_id != current_user.id and current_user.role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    return job


def _safe_filename(name: str | None) -> str:
    base = re.sub(r"[^a-zA-Z0-9_-]+", "_", (name or "model").strip()).strip("_")
    return (base or "model")[:60].lower()


@router.post("/image", response_model=GenerationJobOut, status_code=status.HTTP_202_ACCEPTED)
async def create_image_generation(
    background_tasks: BackgroundTasks,
    files: list[UploadFile] = File(...),
    seed: int = Form(default=42),
    texture_size: int = Form(default=1024),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not files or len(files) > 4:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Upload between 1 and 4 images (PNG, JPG, or WEBP)",
        )

    job_id = str(uuid.uuid4())
    job_dir = settings.storage_path / "jobs" / job_id
    job_dir.mkdir(parents=True, exist_ok=True)
    saved_paths: list[str] = []
    max_bytes = settings.MAX_UPLOAD_MB * 1024 * 1024

    try:
        for idx, upload in enumerate(files):
            ext = Path(upload.filename or "image.png").suffix.lower()
            if ext not in ALLOWED_EXTENSIONS:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Unsupported file format '{ext}'. Allowed: PNG, JPG, WEBP.",
                )
            content = await upload.read()
            if len(content) == 0:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded file is empty")
            if len(content) > max_bytes:
                raise HTTPException(
                    status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                    detail=f"File exceeds {settings.MAX_UPLOAD_MB} MB limit",
                )

            dest = job_dir / f"input_{idx}{ext}"
            dest.write_bytes(content)
            saved_paths.append(str(dest))
    except Exception:
        shutil.rmtree(job_dir, ignore_errors=True)
        raise

    mode = "multi_image" if len(saved_paths) > 1 else "image"
    job = GenerationJob(
        id=job_id,
        user_id=current_user.id,
        mode=mode,
        status="queued",
        progress=5,
        current_step_label="Queued for 3D reconstruction",
        input_image_paths=saved_paths,
        object_name=Path(files[0].filename or "Object").stem.replace("_", " ").title()[:100],
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    background_tasks.add_task(
        run_generation_pipeline,
        job_id=job.id,
        seed=seed,
        texture_size=min(max(texture_size, 512), 2048),
    )
    return job_to_out(job)


@router.post("/text", response_model=GenerationJobOut, status_code=status.HTTP_202_ACCEPTED)
def create_text_generation(
    payload: TextGenerationRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    job_id = str(uuid.uuid4())
    job_dir = settings.storage_path / "jobs" / job_id
    job_dir.mkdir(parents=True, exist_ok=True)

    job = GenerationJob(
        id=job_id,
        user_id=current_user.id,
        mode="text",
        prompt=payload.prompt.strip(),
        status="queued",
        progress=5,
        current_step_label="Queued for text-to-3D synthesis",
        object_name=payload.prompt.strip()[:100],
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    background_tasks.add_task(
        run_generation_pipeline,
        job_id=job.id,
        seed=payload.seed,
        texture_size=payload.texture_size,
        enhance_prompt=payload.enhance_prompt,
    )
    return job_to_out(job)


@router.get("", response_model=list[GenerationJobOut])
def list_my_generations(
    search: str | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = db.query(GenerationJob).filter(GenerationJob.user_id == current_user.id)
    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.filter(
            (GenerationJob.object_name.ilike(term))
            | (GenerationJob.category.ilike(term))
            | (GenerationJob.prompt.ilike(term))
        )
    jobs = query.order_by(GenerationJob.created_at.desc()).limit(100).all()
    return [job_to_out(job) for job in jobs]


@router.get("/{job_id}", response_model=GenerationJobOut)
def get_generation(
    job_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    job = _get_authorized_job(job_id, current_user, db)
    return job_to_out(job)


@router.get("/{job_id}/preview-image")
def get_preview_image(
    job_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    job = _get_authorized_job(job_id, current_user, db)
    candidates: list[str] = []
    if job.processed_image_path:
        candidates.append(job.processed_image_path)
    if job.input_image_paths:
        candidates.extend(job.input_image_paths)

    for candidate in candidates:
        path = Path(candidate)
        if path.exists():
            return FileResponse(path)

    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Preview image not available")


@router.get("/{job_id}/download/{fmt}")
def download_model(
    job_id: str,
    fmt: Literal["glb", "obj", "stl"],
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    job = _get_authorized_job(job_id, current_user, db)
    path_map = {"glb": job.glb_path, "obj": job.obj_path, "stl": job.stl_path}
    media_map = {
        "glb": "model/gltf-binary",
        "obj": "text/plain",
        "stl": "model/stl",
    }

    target = path_map.get(fmt)
    if not target or not Path(target).exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Export format '{fmt}' is not ready or unavailable",
        )

    download_name = f"{_safe_filename(job.object_name)}.{fmt}"
    return FileResponse(
        path=Path(target),
        media_type=media_map[fmt],
        filename=download_name,
    )


@router.delete("/{job_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_generation(
    job_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    job = _get_authorized_job(job_id, current_user, db)
    job_dir = settings.storage_path / "jobs" / job.id
    db.delete(job)
    db.commit()
    shutil.rmtree(job_dir, ignore_errors=True)
    return None
