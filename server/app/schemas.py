from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    email: EmailStr
    role: Literal["user", "admin"]
    is_active: bool
    created_at: datetime


class RegisterRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(..., min_length=8, max_length=128)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=1, max_length=128)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserOut


class TextGenerationRequest(BaseModel):
    prompt: str = Field(..., min_length=3, max_length=500)
    enhance_prompt: bool = True
    seed: int = Field(default=42, ge=0, le=2147483647)
    texture_size: int = Field(default=1024, ge=512, le=2048)


class GenerationJobOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    mode: str
    prompt: str | None = None
    enhanced_prompt: str | None = None
    status: str
    progress: int
    current_step_label: str
    error_message: str | None = None
    object_name: str | None = None
    category: str | None = None
    description: str | None = None
    tags: list[str] | None = None
    estimated_dimensions_cm: dict[str, Any] | None = None
    mesh_stats: dict[str, Any] | None = None
    has_glb: bool = False
    has_obj: bool = False
    has_stl: bool = False
    has_preview_image: bool = False
    provider_used: str | None = None
    duration_seconds: float | None = None
    created_at: datetime
    updated_at: datetime


class AdminUserOut(UserOut):
    job_count: int = 0


class AdminUserUpdate(BaseModel):
    role: Literal["user", "admin"] | None = None
    is_active: bool | None = None


class AdminStatsOut(BaseModel):
    total_users: int
    active_users: int
    total_jobs: int
    completed_jobs: int
    failed_jobs: int
    active_jobs: int
    ai_provider: str
    hf_space_id: str
    vision_enabled: bool
