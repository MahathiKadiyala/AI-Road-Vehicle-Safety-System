"""Comprehensive test suite for Authentication, User Accounts, Password Hashing, and JWT Tokens."""
from datetime import datetime, timezone, timedelta
from uuid import uuid4
import jwt
import pytest
from app.core.config import settings
from httpx import AsyncClient, ASGITransport

from app.main import app
from app.core.database import get_db
from app.core.security import (
    get_password_hash,
    verify_password,
    create_access_token,
    decode_access_token,
)
from app.models.user import User


# ── In-Memory Database Mock for Auth Tests ─────────────────────────────────

_mock_user_store = {}


class MockUserScalars:
    def __init__(self, records):
        self._records = records

    def all(self):
        return self._records


class MockUserResult:
    def __init__(self, record=None, records=None, count=None):
        self._record = record
        self._records = records if records is not None else ([record] if record else [])
        self._count = count

    def scalar_one_or_none(self):
        return self._record

    def scalar(self):
        if self._count is not None:
            return self._count
        return self._record

    def scalars(self):
        return MockUserScalars(self._records)


class MockUserSession:
    def __init__(self):
        self._added = []

    def add(self, obj):
        if not hasattr(obj, "id") or obj.id is None:
            obj.id = uuid4()
        if not hasattr(obj, "created_at") or obj.created_at is None:
            obj.created_at = datetime.now(timezone.utc)
        if not hasattr(obj, "updated_at") or obj.updated_at is None:
            obj.updated_at = datetime.now(timezone.utc)
        self._added.append(obj)

    async def commit(self):
        for obj in self._added:
            _mock_user_store[str(obj.id)] = obj
            _mock_user_store[obj.email.lower()] = obj
        self._added.clear()

    async def refresh(self, obj):
        pass

    async def rollback(self):
        self._added.clear()

    async def execute(self, statement):
        stmt_str = str(statement).lower()
        where_email = None
        where_id = None
        where_role = None

        try:
            if hasattr(statement, "_where_criteria"):
                for criterion in statement._where_criteria:
                    crit_str = str(criterion).lower()
                    if hasattr(criterion, "right") and hasattr(criterion.right, "value"):
                        val = str(criterion.right.value)
                        if "email" in crit_str:
                            where_email = val.lower()
                        elif "id" in crit_str:
                            where_id = val
                        elif "role" in crit_str:
                            where_role = val.lower()
        except Exception:
            pass

        if where_email:
            record = _mock_user_store.get(where_email)
            return MockUserResult(record=record)
        if where_id:
            record = _mock_user_store.get(where_id)
            return MockUserResult(record=record)

        unique_users = list({str(u.id): u for u in _mock_user_store.values() if isinstance(u, User)}.values())
        if where_role:
            unique_users = [u for u in unique_users if getattr(u, "role", "") == where_role]

        if "count" in stmt_str:
            return MockUserResult(count=len(unique_users))

        return MockUserResult(records=unique_users)


async def _mock_auth_get_db():
    yield MockUserSession()


@pytest.fixture(autouse=True)
def _override_auth_db():
    app.dependency_overrides[get_db] = _mock_auth_get_db
    yield
    app.dependency_overrides.pop(get_db, None)
    _mock_user_store.clear()


# ── Unit Tests: Password Hashing & JWT Core ────────────────────────────────

def test_password_hashing_and_verification():
    """Verify that bcrypt hashes passwords securely and rejects invalid plaintext."""
    pwd = "SecurePassword123!"
    hashed = get_password_hash(pwd)

    assert hashed != pwd
    assert hashed.startswith("$2b$") or hashed.startswith("$2a$")
    assert verify_password(pwd, hashed) is True
    assert verify_password("WrongPassword!", hashed) is False
    assert verify_password("", hashed) is False


def test_jwt_token_creation_and_decoding():
    """Verify JWT creation, claim serialization, and valid decoding."""
    user_id = str(uuid4())
    claims = {"sub": user_id, "email": "driver@example.com", "role": "driver"}
    token = create_access_token(claims)

    assert isinstance(token, str)
    decoded = decode_access_token(token)
    assert decoded is not None
    assert decoded["sub"] == user_id
    assert decoded["email"] == "driver@example.com"
    assert decoded["role"] == "driver"
    assert "exp" in decoded


def test_jwt_token_expiration():
    """Verify expired JWT tokens return None."""
    claims = {"sub": "12345"}
    token = create_access_token(claims, expires_delta=timedelta(seconds=-10))
    decoded = decode_access_token(token)
    assert decoded is None


def test_jwt_token_invalid_tampering():
    """Verify tampered or invalid signature tokens return None."""
    assert decode_access_token("invalid.token.payload") is None
    assert decode_access_token("") is None


# ── Integration Tests: Auth API Endpoints ─────────────────────────────────

@pytest.mark.asyncio
async def test_user_registration_success():
    """Verify POST /api/v1/auth/register creates user and returns JWT token."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.post(
            "/api/v1/auth/register",
            json={
                "email": "sarah.driver@example.com",
                "password": "CorrectHorseBattery99!",
                "full_name": "Sarah Connor",
                "role": "driver",
            },
        )
        assert res.status_code == 201
        data = res.json()
        assert "access_token" in data
        assert data["token_type"] == "bearer"
        assert data["user"]["email"] == "sarah.driver@example.com"
        assert data["user"]["role"] == "driver"
        assert data["user"]["full_name"] == "Sarah Connor"
        assert data["user"]["is_active"] is True
        assert "id" in data["user"]


@pytest.mark.asyncio
async def test_user_registration_duplicate_email_conflict():
    """Verify registering an existing email returns HTTP 409 Conflict."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        payload = {
            "email": "duplicate@example.com",
            "password": "Password123!",
            "role": "driver",
        }
        res1 = await client.post("/api/v1/auth/register", json=payload)
        assert res1.status_code == 201

        res2 = await client.post("/api/v1/auth/register", json=payload)
        assert res2.status_code == 409
        assert "already exists" in res2.json()["detail"]


@pytest.mark.asyncio
async def test_user_registration_password_too_short():
    """Verify password < 8 characters triggers 422 Unprocessable Content."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.post(
            "/api/v1/auth/register",
            json={
                "email": "short@example.com",
                "password": "short",
                "role": "driver",
            },
        )
        assert res.status_code == 422


@pytest.mark.asyncio
async def test_user_login_success():
    """Verify POST /api/v1/auth/login with valid credentials returns JWT."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Register user
        reg_res = await client.post(
            "/api/v1/auth/register",
            json={
                "email": "driver.login@safety.gov.in",
                "password": "TopSecretDriverPassword99!",
                "role": "driver",
            },
        )
        assert reg_res.status_code == 201

        # Login
        login_res = await client.post(
            "/api/v1/auth/login",
            json={
                "email": "driver.login@safety.gov.in",
                "password": "TopSecretDriverPassword99!",
            },
        )
        assert login_res.status_code == 200
        data = login_res.json()
        assert "access_token" in data
        assert data["user"]["role"] == "driver"


@pytest.mark.asyncio
async def test_user_login_incorrect_password():
    """Verify invalid password returns HTTP 401 Unauthorized."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        await client.post(
            "/api/v1/auth/register",
            json={"email": "user@test.com", "password": "RealPassword123!", "role": "driver"},
        )
        login_res = await client.post(
            "/api/v1/auth/login",
            json={"email": "user@test.com", "password": "WrongPassword!"},
        )
        assert login_res.status_code == 401
        assert "Incorrect email or password" in login_res.json()["detail"]


@pytest.mark.asyncio
async def test_user_login_nonexistent_email():
    """Verify login with unregistered email returns HTTP 401 Unauthorized."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        login_res = await client.post(
            "/api/v1/auth/login",
            json={"email": "ghost@doesnotexist.com", "password": "SomePassword123!"},
        )
        assert login_res.status_code == 401


@pytest.mark.asyncio
async def test_get_current_user_profile():
    """Verify GET /api/v1/auth/me returns profile for valid Bearer token and 401 without."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Without token -> 401
        unauth_res = await client.get("/api/v1/auth/me")
        assert unauth_res.status_code == 401

        # 2. Register & get token
        reg_res = await client.post(
            "/api/v1/auth/register",
            json={
                "email": "buyer.citizen@safeautonet.org",
                "password": "BuyerAccountPassword123!",
                "role": "buyer",
            },
        )
        assert reg_res.status_code == 201
        token = reg_res.json()["access_token"]

        # 3. Request /me with token -> 200
        headers = {"Authorization": f"Bearer {token}"}
        me_res = await client.get("/api/v1/auth/me", headers=headers)
        assert me_res.status_code == 200
        me_data = me_res.json()
        assert me_data["email"] == "buyer.citizen@safeautonet.org"
        assert me_data["role"] == "buyer"

        # 4. Request /me with forged/invalid token -> 401
        bad_res = await client.get("/api/v1/auth/me", headers={"Authorization": "Bearer forged.invalid.token"})
        assert bad_res.status_code == 401


@pytest.mark.asyncio
async def test_public_registration_rejects_privileged_roles():
    """Verify public registration rejects attempts to self-assign authority or ambulance role."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Attempt to register as authority
        res_auth = await client.post(
            "/api/v1/auth/register",
            json={
                "email": "hacker.admin@attack.com",
                "password": "Password1234!",
                "role": "authority",
            },
        )
        assert res_auth.status_code in (422, 403)

        # Attempt to register as ambulance
        res_amb = await client.post(
            "/api/v1/auth/register",
            json={
                "email": "fake.ambulance@attack.com",
                "password": "Password1234!",
                "role": "ambulance",
            },
        )
        assert res_amb.status_code in (422, 403)


@pytest.mark.asyncio
async def test_authority_role_assignment_and_rbac():
    """Verify only authorized authorities can elevate user roles, and drivers cannot."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Register a regular citizen driver
        reg_driver = await client.post(
            "/api/v1/auth/register",
            json={
                "email": "driver.candidate@example.com",
                "password": "DriverPassword123!",
                "role": "driver",
            },
        )
        assert reg_driver.status_code == 201
        driver_data = reg_driver.json()
        driver_id = driver_data["user"]["id"]
        driver_token = driver_data["access_token"]

        # 2. Register another driver to test unauthorized role escalation
        reg_attacker = await client.post(
            "/api/v1/auth/register",
            json={
                "email": "attacker@example.com",
                "password": "AttackerPassword123!",
                "role": "driver",
            },
        )
        attacker_token = reg_attacker.json()["access_token"]

        # 3. Attacker attempts to promote candidate to authority -> 403 Forbidden
        escalate_res = await client.patch(
            f"/api/v1/auth/users/{driver_id}/role",
            headers={"Authorization": f"Bearer {attacker_token}"},
            json={"role": "authority"},
        )
        assert escalate_res.status_code == 403

        # 4. Unauthenticated attempt -> 401 Unauthorized
        unauth_res = await client.patch(
            f"/api/v1/auth/users/{driver_id}/role",
            json={"role": "authority"},
        )
        assert unauth_res.status_code == 401

        # 5. Inject an authority user into the store to simulate a provisioned admin
        admin_id = uuid4()
        admin_user = User(
            id=admin_id,
            email="admin@transport.gov.in",
            hashed_password=get_password_hash("AdminMasterPass123!"),
            full_name="Admin Director",
            role="authority",
            is_active=True,
            created_at=datetime.now(timezone.utc),
            updated_at=datetime.now(timezone.utc),
        )
        _mock_user_store[str(admin_id)] = admin_user
        _mock_user_store[admin_user.email] = admin_user

        admin_token = create_access_token({
            "sub": str(admin_id),
            "email": admin_user.email,
            "role": "authority",
        })

        # 6. Admin authority promotes candidate to ambulance -> 200 OK
        promote_res = await client.patch(
            f"/api/v1/auth/users/{driver_id}/role",
            headers={"Authorization": f"Bearer {admin_token}"},
            json={"role": "ambulance"},
        )
        assert promote_res.status_code == 200
        assert promote_res.json()["role"] == "ambulance"


@pytest.mark.asyncio
async def test_authority_list_users_success():
    """Verify Road Authority can retrieve paginated list of registered users."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Create an authority user in store
        admin_id = uuid4()
        admin_user = User(
            id=admin_id,
            email=f"admin.lister.{admin_id.hex[:6]}@transport.gov.in",
            hashed_password=get_password_hash("AdminPass123!"),
            full_name="Chief Administrator",
            role="authority",
            is_active=True,
            created_at=datetime.now(timezone.utc),
            updated_at=datetime.now(timezone.utc),
        )
        _mock_user_store[str(admin_id)] = admin_user
        _mock_user_store[admin_user.email] = admin_user

        admin_token = create_access_token({
            "sub": str(admin_id),
            "email": admin_user.email,
            "role": "authority",
        })

        # Authority queries user list
        res = await client.get(
            "/api/v1/auth/users?skip=0&limit=50",
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        assert res.status_code == 200
        data = res.json()
        assert "items" in data
        assert "total" in data
        assert data["total"] >= 1
        assert any(item["email"] == admin_user.email for item in data["items"])


@pytest.mark.asyncio
async def test_non_authority_cannot_list_users():
    """Verify ordinary users (driver, buyer) cannot query the user list (HTTP 403 Forbidden)."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Register a driver
        reg = await client.post(
            "/api/v1/auth/register",
            json={
                "email": f"driver.peek.{uuid4().hex[:6]}@example.com",
                "password": "DriverPassword123!",
                "role": "driver",
            },
        )
        driver_token = reg.json()["access_token"]

        # Driver attempts to list users -> 403 Forbidden
        res = await client.get(
            "/api/v1/auth/users",
            headers={"Authorization": f"Bearer {driver_token}"},
        )
        assert res.status_code == 403


@pytest.mark.asyncio
async def test_unauthenticated_cannot_list_users():
    """Verify unauthenticated requests to list users receive HTTP 401 Unauthorized."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.get("/api/v1/auth/users")
        assert res.status_code == 401


@pytest.mark.asyncio
async def test_user_list_excludes_password_hashes():
    """Verify user list response schema never leaks hashed_password or secrets."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        admin_id = uuid4()
        admin_user = User(
            id=admin_id,
            email=f"admin.leakcheck.{admin_id.hex[:6]}@transport.gov.in",
            hashed_password=get_password_hash("AdminPass123!"),
            full_name="Audit Administrator",
            role="authority",
            is_active=True,
            created_at=datetime.now(timezone.utc),
            updated_at=datetime.now(timezone.utc),
        )
        _mock_user_store[str(admin_id)] = admin_user
        _mock_user_store[admin_user.email] = admin_user

        admin_token = create_access_token({
            "sub": str(admin_id),
            "email": admin_user.email,
            "role": "authority",
        })

        res = await client.get(
            "/api/v1/auth/users",
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        assert res.status_code == 200
        data = res.json()
        for item in data["items"]:
            assert "hashed_password" not in item
            assert "password" not in item
            assert "id" in item
            assert "email" in item
            assert "role" in item
            assert "is_active" in item


@pytest.mark.asyncio
async def test_invalid_role_assignment_rejected():
    """Verify PATCH /api/v1/auth/users/{id}/role rejects unsupported role values with HTTP 422."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        admin_id = uuid4()
        admin_user = User(
            id=admin_id,
            email=f"admin.invrole.{admin_id.hex[:6]}@transport.gov.in",
            hashed_password=get_password_hash("AdminPass123!"),
            full_name="Admin Director",
            role="authority",
            is_active=True,
            created_at=datetime.now(timezone.utc),
            updated_at=datetime.now(timezone.utc),
        )
        _mock_user_store[str(admin_id)] = admin_user
        _mock_user_store[admin_user.email] = admin_user

        admin_token = create_access_token({
            "sub": str(admin_id),
            "email": admin_user.email,
            "role": "authority",
        })

        target_id = uuid4()
        target_user = User(
            id=target_id,
            email=f"target.{target_id.hex[:6]}@example.com",
            hashed_password=get_password_hash("TargetPass123!"),
            role="driver",
            is_active=True,
            created_at=datetime.now(timezone.utc),
            updated_at=datetime.now(timezone.utc),
        )
        _mock_user_store[str(target_id)] = target_user
        _mock_user_store[target_user.email] = target_user

        # Attempt to assign an invalid role
        bad_role_res = await client.patch(
            f"/api/v1/auth/users/{target_id}/role",
            headers={"Authorization": f"Bearer {admin_token}"},
            json={"role": "superadmin_invalid"},
        )
        assert bad_role_res.status_code == 422


@pytest.mark.asyncio
async def test_authority_cannot_demote_own_account():
    """Verify authorities cannot demote their own account to prevent administrative lockout."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        admin_id = uuid4()
        admin_user = User(
            id=admin_id,
            email=f"admin.selfdemote.{admin_id.hex[:6]}@transport.gov.in",
            hashed_password=get_password_hash("AdminPass123!"),
            full_name="Admin Self",
            role="authority",
            is_active=True,
            created_at=datetime.now(timezone.utc),
            updated_at=datetime.now(timezone.utc),
        )
        _mock_user_store[str(admin_id)] = admin_user
        _mock_user_store[admin_user.email] = admin_user

        admin_token = create_access_token({
            "sub": str(admin_id),
            "email": admin_user.email,
            "role": "authority",
        })

        demote_res = await client.patch(
            f"/api/v1/auth/users/{admin_id}/role",
            headers={"Authorization": f"Bearer {admin_token}"},
            json={"role": "driver"},
        )
        assert demote_res.status_code == 400
        assert "lockout" in demote_res.json()["detail"].lower()


@pytest.mark.parametrize("endpoint", ["register", "login"])
@pytest.mark.parametrize("password", ["a" * 73, "é" * 37])
async def test_oversized_password_rejected_without_echo(endpoint, password):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.post(f"/api/v1/auth/{endpoint}", json={
            "email": "boundary@example.org", "password": password,
        })
    assert response.status_code == 422
    assert "72 UTF-8 bytes" in response.text
    assert password not in response.text
    assert "input" not in response.json()["detail"][0]


async def test_72_byte_password_round_trip():
    payload = {"email": "boundary@example.org", "password": "é" * 36}
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        assert (await client.post("/api/v1/auth/register", json=payload)).status_code == 201
        assert (await client.post("/api/v1/auth/login", json=payload)).status_code == 200


@pytest.mark.parametrize("missing", ["exp", "iat", "sub"])
def test_required_claims(missing):
    now = datetime.now(timezone.utc)
    claims = {"sub": str(uuid4()), "iat": now, "exp": now + timedelta(minutes=1)}
    del claims[missing]
    token = jwt.encode(claims, settings.SECRET_KEY, algorithm=settings.ALGORITHM)
    assert decode_access_token(token) is None


@pytest.mark.parametrize("authorization", ["Bearer invalid", "Bearer ", "Basic invalid"])
async def test_invalid_credentials_never_become_guest(authorization):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.get("/api/v1/hazards", headers={"Authorization": authorization})
    assert response.status_code == 401
