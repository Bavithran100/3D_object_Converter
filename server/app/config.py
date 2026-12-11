from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "Triplex3D API"
    APP_VERSION: str = "1.0.0"

    # MySQL
    DATABASE_URL: str = "mysql+pymysql://root:password@localhost:3306/object_gen_3d"

    # Security / JWT
    JWT_SECRET_KEY: str = "dev-secret-change-in-production-at-least-32-chars"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    COOKIE_SECURE: bool = False
    COOKIE_SAMESITE: str = "lax"

    # CORS
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Groq Vision LLM
    GROQ_API_KEY: str = ""
    GROQ_VISION_MODEL: str = "qwen/qwen3.8-27b"

    # 3D Generation Provider ("trellis_hf" or "demo")
    AI_PROVIDER: str = "trellis_hf"
    HF_SPACE_ID: str = "microsoft/TRELLIS"
    HF_TOKEN: str = ""

    # Storage
    STORAGE_DIR: str = "./storage"
    MAX_UPLOAD_MB: int = 15

    # Seed Admin
    SEED_ADMIN_EMAIL: str = "admin@triplex3d.com"
    SEED_ADMIN_PASSWORD: str = "Admin@12345"
    SEED_ADMIN_NAME: str = "Studio Admin"

    @property
    def cors_origins_list(self) -> List[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]

    @property
    def storage_path(self) -> Path:
        return Path(self.STORAGE_DIR).resolve()


@lru_cache
def get_settings() -> Settings:
    return Settings()
