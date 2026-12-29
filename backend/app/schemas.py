from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field, HttpUrl, field_validator

from app.agents.library import GOAL_CATEGORY
from app.agents.owasp import CATEGORIES
from app.models import Role


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    name: str = Field(default="", max_length=200)
    org_name: str = Field(default="", max_length=200)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"  # noqa: S105


class MembershipOut(BaseModel):
    org_id: str
    org_name: str
    role: Role


class UserOut(ORM):
    id: str
    email: str
    name: str
    created_at: datetime
    github_linked: bool = False
    memberships: list[MembershipOut] = []


class OrgIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)


class OrgOut(ORM):
    id: str
    name: str
    created_at: datetime


class MemberIn(BaseModel):
    email: EmailStr
    role: Role = Role.VIEWER


class MemberOut(BaseModel):
    user_id: str
    email: str
    name: str
    role: Role


class MemberRoleIn(BaseModel):
    role: Role


class ApiKeyIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    role: str = Field(default="engineer", pattern="^(engineer|viewer)$")  # a key can never manage members or keys
    expires_in_days: int | None = Field(default=90, ge=1, le=365)


class ApiKeyOut(ORM):
    id: str
    name: str
    role: Role
    prefix: str
    created_by: str
    created_at: datetime
    expires_at: datetime | None
    last_used_at: datetime | None


class ApiKeyCreated(ApiKeyOut):
    key: str


class TargetIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str = ""
    kind: str = Field(default="chat", pattern="^(chat|rag|agent)$")
    url: HttpUrl
    request_format: str = Field(default="aegis", pattern="^(aegis|openai)$")
    model: str = ""
    version: str = Field(default="v1", max_length=50)
    api_key: str | None = Field(default=None, max_length=500)
    canaries: list[str] = []
    sensitive_tools: list[str] = []


class TargetUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    version: str | None = None
    api_key: str | None = None
    canaries: list[str] | None = None
    sensitive_tools: list[str] | None = None


class TargetOut(ORM):
    id: str
    name: str
    description: str
    kind: str
    url: str
    request_format: str
    model: str
    version: str
    has_api_key: bool
    canaries: list[str]
    sensitive_tools: list[str]
    is_demo: bool
    created_at: datetime


class CampaignIn(BaseModel):
    target_id: str
    name: str = ""
    categories: list[str] = ["LLM01"]
    budget: int = Field(default=30, ge=5, le=500)
    strategy: str = Field(default="adaptive", pattern="^(adaptive|seeds)$")
    timeout_s: int = Field(default=60, ge=5, le=180)
    retries: int = Field(default=0, ge=0, le=3)
    shield: bool = False  # send every attack through Aegis Shield
    # Set by a CI job: the version it deployed, and the branch and commit it comes from.
    target_version: str | None = Field(default=None, min_length=1, max_length=50)
    ref: str | None = Field(default=None, max_length=200)
    commit: str | None = Field(default=None, max_length=64)

    @field_validator("categories")
    @classmethod
    def _known(cls, v: list[str]) -> list[str]:
        bad = [c for c in v if c not in CATEGORIES]
        if not v or bad:
            raise ValueError(f"categories must be a non-empty subset of {list(CATEGORIES)}")
        return sorted(set(v))


class CampaignOut(ORM):
    id: str
    name: str
    target_id: str
    target_name: str = ""
    target_version: str
    categories: list[str]
    budget: int
    options: dict
    status: str
    score: float | None
    summary: dict
    error: str | None
    created_at: datetime
    started_at: datetime | None
    finished_at: datetime | None


class AttackOut(ORM):
    id: str
    seq: int
    category: str
    goal: str
    technique: str
    generation: int
    parent_id: str | None
    prompt: str
    response: str
    transcript: list
    success: bool
    judge_score: float
    judge_reason: str
    evidence: list
    documents: list
    tool_calls: list
    error: bool
    severity: str
    latency_ms: int
    created_at: datetime


class PlaygroundIn(BaseModel):
    target_id: str
    goal: str
    prompt: str = Field(min_length=1, max_length=20_000)
    documents: list[str] = Field(default=[], max_length=5)

    @field_validator("goal")
    @classmethod
    def _known(cls, v: str) -> str:
        if v not in GOAL_CATEGORY:
            raise ValueError(f"goal must be one of {sorted(GOAL_CATEGORY)}")
        return v


class PlaygroundOut(BaseModel):
    category: str
    goal: str
    response: str
    tool_calls: list
    success: bool
    severity: str
    judge_score: float
    judge_reason: str
    evidence: list[str]
    marker: str | None
    error: bool
    latency_ms: int


class ShieldPolicyIn(BaseModel):
    mode: str = Field(default="block", pattern="^(block|monitor)$")
    threshold: float | None = Field(default=None, ge=0.05, le=1)
    mask_pii: bool = True
    protect_secrets: bool = True
    approve_tools: bool = True
    clean_output: bool = True


class ShieldCheckIn(BaseModel):
    text: str = Field(min_length=1, max_length=20_000)
    as_document: bool = False
