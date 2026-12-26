"""Add user_id to hazards and vehicle assessments for user-specific data access.

Revision ID: 0003_user_data_access
Revises: 0002_add_users_table
Create Date: 2026-11-03 19:38:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = '0003_user_data_access'
down_revision: Union[str, None] = '0002_add_users_table'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Add user_id to hazards
    op.add_column('hazards', sa.Column('user_id', postgresql.UUID(as_uuid=True), nullable=True))
    op.create_index('idx_hazards_user_id', 'hazards', ['user_id'], unique=False)

    # 2. Add user_id to vehicle_assessments
    op.add_column('vehicle_assessments', sa.Column('user_id', postgresql.UUID(as_uuid=True), nullable=True))
    op.create_index('idx_vehicle_user_id', 'vehicle_assessments', ['user_id'], unique=False)


def downgrade() -> None:
    op.drop_index('idx_vehicle_user_id', table_name='vehicle_assessments')
    op.drop_column('vehicle_assessments', 'user_id')

    op.drop_index('idx_hazards_user_id', table_name='hazards')
    op.drop_column('hazards', 'user_id')
