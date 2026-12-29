import secrets
from datetime import UTC, datetime, timedelta
from urllib.parse import urlencode

import httpx
import jwt
from fastapi import APIRouter, Cookie, Depends, HTTPException, Response, status
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import current_user
from app.config import get_settings
from app.db import get_db
from app.models import User
from app.schemas import LoginIn, MembershipOut, RegisterIn, TokenOut, UserOut
from app.security import ALGORITHM, create_access_token, hash_password, hash_token, verify_password
from app.services import ratelimit
from app.services.orgs import create_org

router = APIRouter(prefix="/api/auth", tags=["auth"])


def user_out(user: User) -> UserOut:
    return UserOut(
        id=user.id,
        email=user.email,
        name=user.name,
        created_at=user.created_at,
        github_linked=bool(user.github_id),
        memberships=[MembershipOut(org_id=m.org_id, org_name=m.org.name, role=m.role) for m in user.memberships],
    )


limit_auth = Depends(ratelimit.by_ip("auth", "auth_per_minute"))


@router.post("/register", response_model=TokenOut, status_code=201, dependencies=[limit_auth])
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


@router.post("/login", response_model=TokenOut, dependencies=[limit_auth])
def login(body: LoginIn, db: Session = Depends(get_db)) -> TokenOut:
    ratelimit.check(f"login:{hash_token(body.email.lower())}", get_settings().auth_per_minute)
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


STATE_COOKIE = "aegis_oauth"


def _start(response: Response, link: str | None = None) -> str:
    """GitHub address to open. The cookie ties the answer to the browser that asked, not only to a valid signature."""
    s = get_settings()
    if not (s.github_client_id and s.github_client_secret):
        raise HTTPException(status.HTTP_501_NOT_IMPLEMENTED, "GitHub sign-in is not configured")
    nonce = secrets.token_urlsafe(24)
    payload = {"n": nonce, "exp": datetime.now(UTC) + timedelta(minutes=10), "p": "gh", "link": link}
    response.set_cookie(
        STATE_COOKIE,
        nonce,
        max_age=600,
        httponly=True,
        samesite="lax",
        secure=s.public_api_url.startswith("https://"),
        path="/api/auth/github",
    )
    params = {
        "client_id": s.github_client_id,
        "redirect_uri": f"{s.public_api_url}/api/auth/github/callback",
        "scope": "read:user user:email",
        "state": jwt.encode(payload, s.secret_key, algorithm=ALGORITHM),
    }
    return f"https://github.com/login/oauth/authorize?{urlencode(params)}"


@router.get("/github/login")
def github_login() -> RedirectResponse:
    r = RedirectResponse("")
    r.headers["location"] = _start(r)
    return r


@router.post("/github/link")
def github_link(response: Response, user: User = Depends(current_user)) -> dict:
    """Start linking GitHub to the signed-in account."""
    return {"url": _start(response, link=user.id)}


def _github_identity(code: str) -> tuple[str, str | None, str]:
    """(GitHub id, verified primary email, name)"""
    s = get_settings()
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
        email = next((e["email"].lower() for e in emails if e.get("primary") and e.get("verified")), None)
        return str(profile["id"]), email, profile.get("name") or profile.get("login", "")
    except (httpx.HTTPError, KeyError, ValueError, TypeError, AttributeError) as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "GitHub OAuth exchange failed") from exc


@router.get("/github/callback")
def github_callback(
    state: str,
    code: str = "",
    nonce: str | None = Cookie(default=None, alias=STATE_COOKIE),
    db: Session = Depends(get_db),
) -> RedirectResponse:
    s = get_settings()
    try:
        asked = jwt.decode(state, s.secret_key, algorithms=[ALGORITHM])
    except jwt.PyJWTError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "invalid OAuth state") from exc
    if not nonce or not secrets.compare_digest(nonce, str(asked.get("n", ""))):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "this sign-in was not started in this browser")

    def back(path: str) -> RedirectResponse:
        r = RedirectResponse(f"{s.frontend_url}{path}")
        r.delete_cookie(STATE_COOKIE, path="/api/auth/github")
        return r

    link = asked.get("link")
    if not code:  # cancelled on GitHub
        return back("/settings" if link else "/login")
    gh_id, email, name = _github_identity(code)
    known = db.scalar(select(User).where(User.github_id == gh_id))
    if link:
        user = db.get(User, link)
        if not user or (known and known.id != user.id):
            return back("/settings?github=taken")
        user.github_id = gh_id
        db.commit()
        return back("/settings?github=linked")
    if not known:
        if not email:
            return back("/login?error=github_email")
        # Aegis does not verify the email of password accounts. Signing in to an existing one because GitHub shows the
        # same email would let somebody register your address first and share the account with you.
        if db.scalar(select(User).where(User.email == email)):
            return back("/login?error=github_not_linked")
        known = User(email=email, name=name, github_id=gh_id)
        db.add(known)
        db.flush()
        create_org(db, known, f"{known.name}'s workspace")
        db.commit()
    return back(f"/auth/callback#token={create_access_token(known.id)}")
