import logging
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from .config import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()


def ensure_mysql_database() -> None:
    """Create the MySQL target database if it does not exist yet."""
    url = make_url(settings.DATABASE_URL)
    if not url.drivername.startswith("mysql") or not url.database:
        return

    try:
        import pymysql

        conn = pymysql.connect(
            host=url.host or "localhost",
            port=url.port or 3306,
            user=url.username or "root",
            password=url.password or "",
            charset="utf8mb4",
        )
        try:
            with conn.cursor() as cursor:
                db_name = url.database.replace("`", "")
                cursor.execute(
                    f"CREATE DATABASE IF NOT EXISTS `{db_name}` "
                    "CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
                )
            conn.commit()
        finally:
            conn.close()
    except Exception as exc:
        logger.warning("Could not auto-create MySQL database (%s): %s", url.database, exc)


engine_kwargs = {"pool_pre_ping": True}
if settings.DATABASE_URL.startswith("mysql"):
    engine_kwargs["pool_recycle"] = 3600
elif settings.DATABASE_URL.startswith("sqlite"):
    engine_kwargs["connect_args"] = {"check_same_thread": False}

engine = create_engine(settings.DATABASE_URL, **engine_kwargs)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
