import os
import tempfile

_tmp = tempfile.mkdtemp()
os.environ["AEGIS_DATABASE_URL"] = f"sqlite:///{_tmp}/test.db"
os.environ["AEGIS_LLM_PROVIDER"] = "mock"
os.environ["AEGIS_EXECUTOR"] = "inline"
os.environ["AEGIS_SECRET_KEY"] = "test-secret"
os.environ["AEGIS_SHIELD_MODEL_DIR"] = f"{_tmp}/no-model"  # rules only: CI has no trained model

os.environ["AEGIS_AUTH_PER_MINUTE"] = "0"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db import Base, engine, init_db  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture(autouse=True)
def fresh_db():
    Base.metadata.drop_all(engine)
    with engine.begin() as c:
        c.exec_driver_sql("DROP TABLE IF EXISTS alembic_version")
    init_db()
    yield


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


def signup(client, email="alice@example.com", password="correct-horse-1"):
    r = client.post("/api/auth/register", json={"email": email, "password": password, "name": email.split("@")[0]})
    assert r.status_code == 201, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture
def auth(client):
    return signup(client)
