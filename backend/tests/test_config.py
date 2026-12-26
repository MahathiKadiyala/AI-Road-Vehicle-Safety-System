import secrets

import pytest
from pydantic import ValidationError

from app.core.config import Settings


@pytest.mark.parametrize("key", ["", " ", "x" * 63])
def test_production_rejects_missing_or_short_key(key):
    with pytest.raises(ValidationError, match="SECRET_KEY"):
        Settings(_env_file=None, ENVIRONMENT="Production", SECRET_KEY=key)


def test_production_disables_debug_and_hides_key():
    key = secrets.token_urlsafe(48)
    config = Settings(_env_file=None, ENVIRONMENT="production", SECRET_KEY=key, DEBUG=True)
    assert not config.DEBUG
    assert config.SECRET_KEY == key
    assert key not in repr(config)
    assert "SECRET_KEY" not in config.model_dump()


def test_development_generates_ephemeral_keys():
    def make_settings():
        return Settings(_env_file=None, ENVIRONMENT="development", SECRET_KEY="")

    assert make_settings().SECRET_KEY != make_settings().SECRET_KEY
