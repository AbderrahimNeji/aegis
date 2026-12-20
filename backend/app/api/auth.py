import secrets
from datetime import UTC, datetime, timedelta
from urllib.parse import urlencode

import httpx
import jwt
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import current_user
from app.config import get_settings
from app.db import get_db
from app.models import User
from app.schemas import LoginIn, MembershipOut, RegisterIn, TokenOut, UserOut
from app.security import ALGORITHM, create_access_token, hash_password, verify_password
from app.services.orgs import create_org

router = APIRouter(prefix="/api/auth", tags=["auth"])


def user_out(user: User) -> UserOut:
    return UserOut(
        id=user.id,
        email=user.email,
        name=user.name,
        created_at=user.created_at,
        memberships=[MembershipOut(org_id=m.org_id, org_name=m.org.name, role=m.role) for m in user.memberships],
    )


@router.post("/register", response_model=TokenOut, status_code=201)
def register(body: RegisterIn, db: Session = Depends(get_db)) -> TokenOut:
    email = body.email.lower()
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(status.HTTP_409_CONFLICT, "email already registered")
    user = User(email=email, name=body.name or email.split("@")[0], password_hash=hash_password(body.password))
    db.add(user)
    db.flush()
    create_org(db, user, body.org_name or f"{user.name}'s workspace")
    db.commit()
    return TokenOut(access_token=create_access_token(user.id))


@router.post("/login", response_model=TokenOut)
def login(body: LoginIn, db: Session = Depends(get_db)) -> TokenOut:
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    if not user or not verify_password(body.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid email or password")
    return TokenOut(access_token=create_access_token(user.id))


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(current_user)) -> UserOut:
    return user_out(user)


@router.get("/providers")
def providers() -> dict:
    s = get_settings()
    return {"password": True, "github": bool(s.github_client_id and s.github_client_secret)}


# --- GitHub OAuth ---------------------------------------------------------------------------


def _state() -> str:
    s = get_settings()
    payload = {"n": secrets.token_urlsafe(16), "exp": datetime.now(UTC) + timedelta(minutes=10), "p": "gh"}
    return jwt.encode(payload, s.secret_key, algorithm=ALGORITHM)


@router.get("/github/login")
def github_login() -> RedirectResponse:
    s = get_settings()
    if not s.github_client_id:
        raise HTTPException(status.HTTP_501_NOT_IMPLEMENTED, "GitHub OAuth is not configured")
    params = {
        "client_id": s.github_client_id,
        "redirect_uri": f"{s.public_api_url}/api/auth/github/callback",
        "scope": "read:user user:email",
        "state": _state(),
    }
    return RedirectResponse(f"https://github.com/login/oauth/authorize?{urlencode(params)}")


@router.get("/github/callback")
def github_callback(code: str, state: str, db: Session = Depends(get_db)) -> RedirectResponse:
    s = get_settings()
    try:
        jwt.decode(state, s.secret_key, algorithms=[ALGORITHM])
    except jwt.PyJWTError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "invalid OAuth state") from exc
    try:
        tok = httpx.post(
            "https://github.com/login/oauth/access_token",
            headers={"Accept": "application/json"},
            data={"client_id": s.github_client_id, "client_secret": s.github_client_secret, "code": code},
            timeout=15,
        ).json()["access_token"]
        gh = {"Authorization": f"Bearer {tok}", "Accept": "application/vnd.github+json"}
        profile = httpx.get("https://api.github.com/user", headers=gh, timeout=15).json()
        emails = httpx.get("https://api.github.com/user/emails", headers=gh, timeout=15).json()
    except (httpx.HTTPError, KeyError, ValueError) as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "GitHub OAuth exchange failed") from exc

    email = next((e["email"] for e in emails if e.get("primary") and e.get("verified")), None)
    if not email:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "GitHub account has no verified primary email")
    gh_id = str(profile["id"])
    user = db.scalar(select(User).where(User.github_id == gh_id)) or db.scalar(
        select(User).where(User.email == email.lower())
    )
    if not user:
        user = User(email=email.lower(), name=profile.get("name") or profile.get("login", ""), github_id=gh_id)
        db.add(user)
        db.flush()
        create_org(db, user, f"{user.name}'s workspace")
    user.github_id = gh_id
    db.commit()
    return RedirectResponse(f"{s.frontend_url}/auth/callback#token={create_access_token(user.id)}")
