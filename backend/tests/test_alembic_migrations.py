"""Tests for Alembic migration configuration, consistency, and PostGIS spatial schemas."""
from pathlib import Path
from alembic.config import Config
from alembic.script import ScriptDirectory
from alembic import command
import pytest

from app.models import Base
from app.models.hazard import Hazard
from app.models.vehicle import VehicleAssessment
from app.models.hospital import Hospital
from app.models.user import User


@pytest.fixture
def alembic_config() -> Config:
    backend_dir = Path(__file__).resolve().parent.parent
    ini_path = backend_dir / "alembic.ini"
    assert ini_path.is_file(), f"alembic.ini not found at {ini_path}"

    cfg = Config(str(ini_path))
    cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    return cfg


def test_alembic_configuration_and_head(alembic_config: Config):
    """Verify that Alembic configuration resolves script directory and has exactly one head."""
    script = ScriptDirectory.from_config(alembic_config)
    heads = script.get_heads()
    assert len(heads) == 1, f"Expected exactly 1 migration head, found: {heads}"
    assert heads[0] == "0004_owner_foreign_keys"


def test_baseline_revision_metadata(alembic_config: Config):
    """Verify that baseline, users, and user data access revisions exist and define upgrade/downgrade functions."""
    script = ScriptDirectory.from_config(alembic_config)
    rev1 = script.get_revision("0001_initial_baseline")
    assert rev1 is not None
    assert rev1.down_revision is None
    assert hasattr(rev1.module, "upgrade")
    assert hasattr(rev1.module, "downgrade")

    rev2 = script.get_revision("0002_add_users_table")
    assert rev2 is not None
    assert rev2.down_revision == "0001_initial_baseline"
    assert hasattr(rev2.module, "upgrade")
    assert hasattr(rev2.module, "downgrade")

    rev3 = script.get_revision("0003_user_data_access")
    assert rev3 is not None
    assert rev3.down_revision == "0002_add_users_table"
    assert hasattr(rev3.module, "upgrade")
    assert hasattr(rev3.module, "downgrade")


def test_models_metadata_tables_match():
    """Verify ORM models Base.metadata contains the expected tables including users."""
    table_names = set(Base.metadata.tables.keys())
    expected_tables = {"hazards", "vehicle_assessments", "hospitals", "users"}
    assert expected_tables.issubset(table_names), f"Missing tables in metadata: {expected_tables - table_names}"


def test_spatial_column_definitions():
    """Verify PostGIS POINT and SRID 4326 configuration in ORM models."""
    hazard_table = Base.metadata.tables["hazards"]
    assert "geom" in hazard_table.columns
    hazard_geom_type = hazard_table.columns["geom"].type
    assert hasattr(hazard_geom_type, "srid")
    assert hazard_geom_type.srid == 4326
    assert hazard_geom_type.geometry_type.upper() == "POINT"

    hospital_table = Base.metadata.tables["hospitals"]
    assert "geom" in hospital_table.columns
    hospital_geom_type = hospital_table.columns["geom"].type
    assert hasattr(hospital_geom_type, "srid")
    assert hospital_geom_type.srid == 4326
    assert hospital_geom_type.geometry_type.upper() == "POINT"


def test_offline_sql_generation(alembic_config: Config, capsys: pytest.CaptureFixture):
    """Verify that Alembic can generate offline SQL DDL without database connection."""
    command.upgrade(alembic_config, "head", sql=True)
    captured = capsys.readouterr()
    sql_output = captured.out

    assert "CREATE TABLE hazards" in sql_output
    assert "CREATE TABLE vehicle_assessments" in sql_output
    assert "CREATE TABLE hospitals" in sql_output
    assert "CREATE TABLE users" in sql_output
    assert "CREATE EXTENSION IF NOT EXISTS postgis;" in sql_output
    assert "geometry(POINT,4326)" in sql_output
    assert "idx_hazards_geom" in sql_output
    assert "idx_hospitals_geom" in sql_output
    assert "idx_hazards_user_id" in sql_output
    assert "idx_vehicle_user_id" in sql_output
    for table in ("hazards", "vehicle_assessments"):
        assert f"fk_{table}_user_id FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE RESTRICT" in sql_output
        column = Base.metadata.tables[table].c.user_id
        assert column.nullable
        fk, = column.foreign_keys
        assert fk.target_fullname == "users.id"
        assert fk.ondelete == "RESTRICT"
    assert "COMMIT;" in sql_output
