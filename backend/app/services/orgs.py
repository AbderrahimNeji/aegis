from sqlalchemy.orm import Session

from app.demo_bots.bots import BOTS
from app.models import Membership, Organization, Role, Target, User


def create_org(db: Session, owner: User, name: str) -> Organization:
    """Create an organization with its owner as admin and the three demo targets ready to attack."""
    org = Organization(name=name)
    db.add(org)
    db.flush()
    db.add(Membership(user_id=owner.id, org_id=org.id, role=Role.ADMIN))
    for bot in BOTS.values():
        db.add(
            Target(
                org_id=org.id,
                name=f"[Demo] {bot.name}",
                description=bot.description,
                kind=bot.kind,
                url=f"demo://{bot.slug}",
                canaries=list(bot.canaries),
                sensitive_tools=list(bot.sensitive_tools),
                is_demo=True,
            )
        )
    return org
