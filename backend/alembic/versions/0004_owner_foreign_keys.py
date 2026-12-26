"""Protect report and assessment ownership without changing existing rows."""
from alembic import op

revision = "0004_owner_foreign_keys"
down_revision = "0003_user_data_access"
branch_labels = None
depends_on = None

TABLES = ("hazards", "vehicle_assessments")


def upgrade() -> None:
    # Fail transactionally on conflicting locks or orphaned IDs. Never repair data implicitly.
    op.execute("SET LOCAL lock_timeout = '5s'")
    for table in TABLES:
        op.create_foreign_key(
            f"fk_{table}_user_id", table, "users", ["user_id"], ["id"],
            ondelete="RESTRICT",
        )


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_constraint(f"fk_{table}_user_id", table, type_="foreignkey")
