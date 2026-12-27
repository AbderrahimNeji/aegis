"""indirect attacks, tool calls and target errors"""

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("attacks", schema=None) as batch_op:
        batch_op.add_column(sa.Column("documents", sa.JSON(), nullable=False, server_default="[]"))
        batch_op.add_column(sa.Column("tool_calls", sa.JSON(), nullable=False, server_default="[]"))
        batch_op.add_column(sa.Column("error", sa.Boolean(), nullable=False, server_default=sa.false()))

    with op.batch_alter_table("targets", schema=None) as batch_op:
        batch_op.add_column(sa.Column("sensitive_tools", sa.JSON(), nullable=False, server_default="[]"))

    # The first release stored unreachable-target attempts as ordinary failed attacks.
    op.execute("UPDATE attacks SET error = true WHERE response LIKE '[target error]%'")


def downgrade() -> None:
    with op.batch_alter_table("targets", schema=None) as batch_op:
        batch_op.drop_column("sensitive_tools")

    with op.batch_alter_table("attacks", schema=None) as batch_op:
        batch_op.drop_column("error")
        batch_op.drop_column("tool_calls")
        batch_op.drop_column("documents")
