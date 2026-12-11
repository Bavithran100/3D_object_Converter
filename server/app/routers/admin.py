from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..dependencies import require_admin
from ..models import GenerationJob, RefreshToken, User
from ..schemas import AdminStatsOut, AdminUserOut, AdminUserUpdate, GenerationJobOut
from .generations import job_to_out

router = APIRouter(prefix="/api/admin", tags=["Admin"])
settings = get_settings()


@router.get("/stats", response_model=AdminStatsOut)
def get_stats(
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    total_users = db.query(func.count(User.id)).scalar() or 0
    active_users = db.query(func.count(User.id)).filter(User.is_active.is_(True)).scalar() or 0
    total_jobs = db.query(func.count(GenerationJob.id)).scalar() or 0
    completed_jobs = (
        db.query(func.count(GenerationJob.id)).filter(GenerationJob.status == "completed").scalar() or 0
    )
    failed_jobs = (
        db.query(func.count(GenerationJob.id)).filter(GenerationJob.status == "failed").scalar() or 0
    )
    active_jobs = (
        db.query(func.count(GenerationJob.id))
        .filter(GenerationJob.status.notin_(["completed", "failed"]))
        .scalar()
        or 0
    )

    return AdminStatsOut(
        total_users=total_users,
        active_users=active_users,
        total_jobs=total_jobs,
        completed_jobs=completed_jobs,
        failed_jobs=failed_jobs,
        active_jobs=active_jobs,
        ai_provider=settings.AI_PROVIDER,
        hf_space_id=settings.HF_SPACE_ID,
        vision_enabled=bool(settings.GROQ_API_KEY),
    )


@router.get("/users", response_model=list[AdminUserOut])
def list_users(
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(User, func.count(GenerationJob.id).label("job_count"))
        .outerjoin(GenerationJob, GenerationJob.user_id == User.id)
        .group_by(User.id)
        .order_by(User.created_at.desc())
        .all()
    )
    return [
        AdminUserOut(
            id=user.id,
            name=user.name,
            email=user.email,
            role=user.role,
            is_active=user.is_active,
            created_at=user.created_at,
            job_count=job_count,
        )
        for user, job_count in rows
    ]


@router.patch("/users/{user_id}", response_model=AdminUserOut)
def update_user(
    user_id: str,
    payload: AdminUserUpdate,
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    if user.id == admin_user.id:
        if payload.role is not None and payload.role != "admin":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="You cannot remove your own admin role",
            )
        if payload.is_active is False:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="You cannot deactivate your own account",
            )

    if payload.role is not None:
        user.role = payload.role
    if payload.is_active is not None:
        user.is_active = payload.is_active
        if not payload.is_active:
            db.query(RefreshToken).filter(RefreshToken.user_id == user.id).update({"revoked": True})

    db.commit()
    db.refresh(user)
    job_count = db.query(func.count(GenerationJob.id)).filter(GenerationJob.user_id == user.id).scalar() or 0
    return AdminUserOut(
        id=user.id,
        name=user.name,
        email=user.email,
        role=user.role,
        is_active=user.is_active,
        created_at=user.created_at,
        job_count=job_count,
    )


@router.get("/jobs", response_model=list[GenerationJobOut])
def list_all_jobs(
    limit: int = 50,
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    jobs = (
        db.query(GenerationJob)
        .order_by(GenerationJob.created_at.desc())
        .limit(min(max(limit, 1), 200))
        .all()
    )
    return [job_to_out(job) for job in jobs]
