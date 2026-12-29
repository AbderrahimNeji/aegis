import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import auth, campaigns, keys, live, orgs, playground, shield, targets, vulnerabilities
from app.config import get_settings
from app.db import init_db
from app.demo_bots import routes as demo

logging.basicConfig(level=logging.INFO)


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


settings = get_settings()
app = FastAPI(
    title="Aegis API",
    version="0.4.0",
    lifespan=lifespan,
    description="Red-teaming and protection platform for LLM applications.",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.cors_origins.split(",")],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
for r in (
    auth.router,
    orgs.router,
    keys.router,
    targets.router,
    campaigns.router,
    live.router,
    playground.router,
    vulnerabilities.router,
    shield.router,
    demo.router,
):
    app.include_router(r)


@app.get("/health", tags=["meta"])
def health() -> dict:
    return {"status": "ok", "llm_provider": settings.llm_provider, "executor": settings.executor}
