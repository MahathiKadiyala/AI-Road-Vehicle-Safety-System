"""Exercise real auth endpoints in a PostgreSQL temporary table, never public.users."""
import asyncio
import secrets

from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import engine, get_db
from app.main import app


async def check():
    async with engine.connect() as conn:
        transaction = await conn.begin()
        try:
            await conn.execute(text("CREATE TEMP TABLE users (LIKE public.users INCLUDING INDEXES) ON COMMIT DROP"))
            await conn.execute(text("SET LOCAL search_path TO pg_temp"))
            isolated = await conn.scalar(text("SELECT 'users'::regclass = 'pg_temp.users'::regclass"))
            if not isolated:
                raise RuntimeError("Temporary table unavailable")

            async def session():
                async with AsyncSession(bind=conn, expire_on_commit=False,
                                        join_transaction_mode="create_savepoint") as db:
                    yield db

            app.dependency_overrides[get_db] = session
            async with AsyncClient(transport=ASGITransport(app=app),
                                   base_url="http://test/api/v1/auth/") as client:
                async def request(method, path, expected, credentials=None, body=None):
                    headers = {"Authorization": "Bearer " + credentials} if credentials else {}
                    response = await client.request(method, path, headers=headers, json=body)
                    if response.status_code != expected:
                        raise AssertionError(f"{method} {path}: expected {expected}, got {response.status_code}")
                    return response.json()

                driver = dict(email="driver@example.org", password=secrets.token_urlsafe(24))
                reviewer = dict(email="reviewer@example.org", password=secrets.token_urlsafe(24))
                member = await request("POST", "register", 201, body=driver)
                await request("POST", "register", 409, body=driver)
                await request("POST", "register", 422, body=dict(reviewer, role="authority"))
                await request("POST", "register", 201, body=dict(reviewer, role="buyer"))
                await request("POST", "login", 401, body=dict(driver, password="incorrect"))
                token = (await request("POST", "login", 200, body=driver))["access_token"]
                profile = await request("GET", "me", 200, token)
                assert profile["id"] == member["user"]["id"] and profile["role"] == "driver"
                await request("GET", "me", 401, "invalid-token")
                await request("GET", "users", 403, token)
                path = f"users/{profile['id']}/role"
                await request("PATCH", path, 403, token, {"role": "authority"})
                await conn.execute(text("UPDATE pg_temp.users SET role='authority' WHERE email=:email"),
                                   {"email": reviewer["email"]})
                admin = (await request("POST", "login", 200, body=reviewer))["access_token"]
                assert (await request("GET", "users", 200, admin))["total"] == 2
                await request("PATCH", path, 200, admin, {"role": "buyer"})
                assert (await request("GET", "me", 200, token))["role"] == "buyer"
        finally:
            app.dependency_overrides.pop(get_db, None)
            await transaction.rollback()
    print("Authentication and role checks passed. Temporary accounts rolled back.")


if __name__ == "__main__":
    asyncio.run(check())
