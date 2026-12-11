import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import get_settings
from .database import Base, SessionLocal, engine, ensure_mysql_database
from .models import User
from .routers import admin, auth, generations
from .security import hash_password

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)
settings = get_settings()


def _seed_initial_admin() -> None:
    db = SessionLocal()
    try:
        admin_email = settings.SEED_ADMIN_EMAIL.strip().lower()
        # Migrate legacy reserved .local seed if present
        legacy_admin = db.query(User).filter(User.email == "admin@triplex3d.local").first()
        if legacy_admin and admin_email != "admin@triplex3d.local":
            existing_target = db.query(User).filter(User.email == admin_email).first()
            if not existing_target:
                legacy_admin.email = admin_email
                db.commit()
                logger.info("Migrated legacy admin email to: %s", admin_email)
                return

        has_admin = db.query(User).filter(User.role == "admin").first()
        if not has_admin:
            existing = db.query(User).filter(User.email == admin_email).first()
            if existing:
                existing.role = "admin"
            else:
                db.add(
                    User(
                        name=settings.SEED_ADMIN_NAME,
                        email=admin_email,
                        password_hash=hash_password(settings.SEED_ADMIN_PASSWORD),
                        role="admin",
                        is_active=True,
                    )
                )
            db.commit()
            logger.info("Seeded default admin account: %s", admin_email)
    finally:
        db.close()


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings.storage_path.mkdir(parents=True, exist_ok=True)
    ensure_mysql_database()
    Base.metadata.create_all(bind=engine)
    _seed_initial_admin()
    logger.info("Triplex3D API ready (provider=%s, hf_space=%s)", settings.AI_PROVIDER, settings.HF_SPACE_ID)
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(generations.router)
app.include_router(admin.router)


@app.get("/api/health", tags=["Health"])
def health_check():
    return {
        "status": "ok",
        "app": settings.APP_NAME,
        "provider": settings.AI_PROVIDER,
        "hf_space": settings.HF_SPACE_ID,
        "vision_configured": bool(settings.GROQ_API_KEY),
    }
