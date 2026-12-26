"""Initial baseline schema with PostGIS spatial geometry and indexes.

Revision ID: 0001_initial_baseline
Revises:
Create Date: 2026-11-02 09:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql
import geoalchemy2

# revision identifiers, used by Alembic.
revision: str = '0001_initial_baseline'
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Enable PostGIS extension if PostgreSQL
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("CREATE EXTENSION IF NOT EXISTS postgis;")

    # 2. Table: hazards
    op.create_table(
        'hazards',
        sa.Column('id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('title', sa.String(length=150), nullable=False),
        sa.Column('description', sa.Text(), nullable=True),
        sa.Column('hazard_type', sa.String(length=50), nullable=False, server_default='pothole'),
        sa.Column('severity', sa.String(length=20), nullable=False, server_default='medium'),
        sa.Column('latitude', sa.Float(), nullable=False),
        sa.Column('longitude', sa.Float(), nullable=False),
        sa.Column('geom', geoalchemy2.types.Geometry(geometry_type='POINT', srid=4326, spatial_index=False, from_text='ST_GeomFromEWKT', name='geometry'), nullable=True),
        sa.Column('image_path', sa.String(length=255), nullable=True),
        sa.Column('source', sa.String(length=50), nullable=False, server_default='citizen_report'),
        sa.Column('status', sa.String(length=30), nullable=False, server_default='reported'),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index('idx_hazards_lat_lon', 'hazards', ['latitude', 'longitude'], unique=False)
    op.create_index('idx_hazards_severity', 'hazards', ['severity'], unique=False)
    op.create_index('idx_hazards_status', 'hazards', ['status'], unique=False)
    if bind.dialect.name == "postgresql":
        op.create_index('idx_hazards_geom', 'hazards', ['geom'], unique=False, postgresql_using='gist')

    # 3. Table: vehicle_assessments
    op.create_table(
        'vehicle_assessments',
        sa.Column('id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('make', sa.String(length=80), nullable=False),
        sa.Column('model', sa.String(length=80), nullable=False),
        sa.Column('year', sa.Integer(), nullable=False),
        sa.Column('odometer_km', sa.Float(), nullable=False),
        sa.Column('brake_pad_thickness_mm', sa.Float(), nullable=True),
        sa.Column('tyre_tread_depth_mm', sa.Float(), nullable=True),
        sa.Column('service_records_count', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('past_accidents_count', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('preliminary_score', sa.Float(), nullable=False),
        sa.Column('risk_tier', sa.String(length=30), nullable=False),
        sa.Column('critical_warnings', sa.JSON(), nullable=False),
        sa.Column('assessment_details', sa.JSON(), nullable=True),
        sa.Column('legal_disclaimer_version', sa.String(length=50), nullable=False, server_default='CMVR-AIS-Advisory-v2.0'),
        sa.Column('disclaimer_acknowledged', sa.Boolean(), nullable=False, server_default='true'),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index('idx_vehicle_risk_tier', 'vehicle_assessments', ['risk_tier'], unique=False)
    op.create_index('idx_vehicle_score', 'vehicle_assessments', ['preliminary_score'], unique=False)

    # 4. Table: hospitals
    op.create_table(
        'hospitals',
        sa.Column('id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('name', sa.String(length=180), nullable=False),
        sa.Column('facility_type', sa.String(length=80), nullable=False, server_default='General Hospital'),
        sa.Column('latitude', sa.Float(), nullable=False),
        sa.Column('longitude', sa.Float(), nullable=False),
        sa.Column('geom', geoalchemy2.types.Geometry(geometry_type='POINT', srid=4326, spatial_index=False, from_text='ST_GeomFromEWKT', name='geometry'), nullable=True),
        sa.Column('address', sa.String(length=255), nullable=True),
        sa.Column('contact_phone', sa.String(length=50), nullable=True),
        sa.Column('has_emergency_service', sa.Boolean(), nullable=False, server_default='true'),
        sa.Column('total_beds_reference', sa.Integer(), nullable=True),
        sa.Column('is_verified_facility', sa.Boolean(), nullable=False, server_default='true'),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index('idx_hospitals_lat_lon', 'hospitals', ['latitude', 'longitude'], unique=False)
    op.create_index('idx_hospitals_emergency', 'hospitals', ['has_emergency_service'], unique=False)
    if bind.dialect.name == "postgresql":
        op.create_index('idx_hospitals_geom', 'hospitals', ['geom'], unique=False, postgresql_using='gist')


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.drop_index('idx_hospitals_geom', table_name='hospitals', postgresql_using='gist')
        op.drop_index('idx_hazards_geom', table_name='hazards', postgresql_using='gist')

    op.drop_index('idx_hospitals_emergency', table_name='hospitals')
    op.drop_index('idx_hospitals_lat_lon', table_name='hospitals')
    op.drop_table('hospitals')

    op.drop_index('idx_vehicle_score', table_name='vehicle_assessments')
    op.drop_index('idx_vehicle_risk_tier', table_name='vehicle_assessments')
    op.drop_table('vehicle_assessments')

    op.drop_index('idx_hazards_status', table_name='hazards')
    op.drop_index('idx_hazards_severity', table_name='hazards')
    op.drop_index('idx_hazards_lat_lon', table_name='hazards')
    op.drop_table('hazards')
