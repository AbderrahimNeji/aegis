"""Shield policies and events"""

import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "shield_policies",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("target_id", sa.String(32), sa.ForeignKey("targets.id", ondelete="CASCADE"), nullable=False),
        sa.Column("key_hash", sa.String(64), nullable=True),
        sa.Column("key_prefix", sa.String(20), nullable=False),
        sa.Column("mode", sa.String(10), nullable=False),
        sa.Column("threshold", sa.Float(), nullable=True),
        sa.Column("mask_pii", sa.Boolean(), nullable=False),
        sa.Column("protect_secrets", sa.Boolean(), nullable=False),
        sa.Column("approve_tools", sa.Boolean(), nullable=False),
        sa.Column("clean_output", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("target_id"),
        sa.UniqueConstraint("key_hash"),
    )
    op.create_table(
        "shield_events",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("target_id", sa.String(32), sa.ForeignKey("targets.id", ondelete="CASCADE"), nullable=False),
        sa.Column("action", sa.String(10), nullable=False),
        sa.Column("stage", sa.String(10), nullable=False),
        sa.Column("detections", sa.JSON(), nullable=False),
        sa.Column("score", sa.Float(), nullable=True),
        sa.Column("excerpt", sa.Text(), nullable=False),
        sa.Column("shield_ms", sa.Float(), nullable=False),
        sa.Column("upstream_ms", sa.Float(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_shield_events_target_id", "shield_events", ["target_id"])
    op.create_index("ix_shield_events_created_at", "shield_events", ["created_at"])


def downgrade() -> None:
    op.drop_table("shield_events")
    op.drop_table("shield_policies")
