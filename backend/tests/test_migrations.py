import sqlite3

from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import create_engine

from app import db
from app.db import Base


def _use(monkeypatch, tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path}/m.db")
    monkeypatch.setattr(db, "engine", engine)
    return engine


def test_migrations_match_the_models(monkeypatch, tmp_path):
    engine = _use(monkeypatch, tmp_path)
    db.init_db()
    with engine.connect() as c:
        assert compare_metadata(MigrationContext.configure(c), Base.metadata) == []


def test_upgrade_of_a_first_release_database_keeps_data(monkeypatch, tmp_path):
    _use(monkeypatch, tmp_path)
    real_upgrade = command.upgrade
    monkeypatch.setattr(command, "upgrade", lambda cfg, _: real_upgrade(cfg, "0001"))
    db.init_db()
    raw = sqlite3.connect(tmp_path / "m.db")
    raw.execute("DROP TABLE alembic_version")  # the first release had no migrations
    raw.execute("INSERT INTO organizations VALUES ('o', 'Org', '2026-12-20')")
    raw.execute(
        "INSERT INTO targets (id, org_id, name, description, kind, url, request_format, model, version, canaries,"
        " is_demo, created_at) VALUES ('t', 'o', 'T', '', 'chat', 'demo://bank', 'aegis', '', 'v1', '[]', 1, '2026')"
    )
    raw.commit()
    monkeypatch.setattr(command, "upgrade", real_upgrade)
    db.init_db()
    assert raw.execute("SELECT name, sensitive_tools FROM targets").fetchall() == [("T", "[]")]
