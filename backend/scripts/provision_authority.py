"""Secure Command-Line Provisioning Script for Initial Road Authority Accounts.

This script allows server administrators with direct database access to bootstrap
or elevate an initial Road Authority account without exposing administrative creation
to the public API.

Safety:
    - Default is dry-run mode. Changes are committed ONLY when --execute is passed.
    - Validates email format and enforces strong passwords (min 8 characters).
    - Can prompt for passwords interactively via getpass to avoid shell history exposure.
    - Idempotent: safe to run multiple times without corrupting records.
    - Emits structured audit log entries upon role creation or promotion.

Usage:
    # 1. Dry run inspection:
    python backend/scripts/provision_authority.py --email admin@roadsafety.gov.in --full-name "Chief Safety Officer"

    # 2. Execute with explicit confirmation:
    python backend/scripts/provision_authority.py --email admin@roadsafety.gov.in --full-name "Chief Safety Officer" --execute
"""
import argparse
import asyncio
import getpass
import logging
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

# Add backend directory to sys.path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sqlalchemy import select
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from app.core.config import settings
from app.core.security import get_password_hash
from app.models.user import User

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("authority_provisioner")

EMAIL_REGEX = re.compile(r"^[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+$")


def validate_email(email: str) -> str:
    clean = email.strip().lower()
    if not EMAIL_REGEX.match(clean):
        raise ValueError(f"Invalid email format: '{email}'")
    return clean


async def provision_authority(email: str, password: str, full_name: str | None, execute: bool):
    clean_email = validate_email(email)
    if len(password) < 8:
        logger.error("Password must be at least 8 characters long.")
        sys.exit(1)

    db_url = settings.DATABASE_URL
    # Ensure async driver
    if db_url.startswith("postgresql://"):
        db_url = db_url.replace("postgresql://", "postgresql+asyncpg://", 1)

    logger.info(f"Connecting to database target: {settings.POSTGRES_SERVER}:{settings.POSTGRES_PORT}/{settings.POSTGRES_DB}")
    engine = create_async_engine(db_url, echo=False)
    session_factory = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)

    async with session_factory() as session:
        result = await session.execute(select(User).where(User.email == clean_email))
        existing_user = result.scalar_one_or_none()

        if existing_user:
            logger.info(f"User '{clean_email}' already exists with role '{existing_user.role}'.")
            if existing_user.role == "authority":
                logger.info(f"User is already provisioned with 'authority' role. No changes required.")
                await engine.dispose()
                return

            if not execute:
                logger.info(f"[DRY RUN] Would elevate existing user '{clean_email}' (id={existing_user.id}) from '{existing_user.role}' to 'authority'.")
                logger.info("Pass --execute to commit this change.")
                await engine.dispose()
                return

            old_role = existing_user.role
            existing_user.role = "authority"
            existing_user.is_active = True
            if full_name:
                existing_user.full_name = full_name
            existing_user.hashed_password = get_password_hash(password)
            existing_user.updated_at = datetime.now(timezone.utc)
            await session.commit()
            logger.warning(
                f"[AUDIT] PRIVILEGED_CLI_ROLE_ELEVATION: User '{clean_email}' (id={existing_user.id}) "
                f"elevated from '{old_role}' to 'authority' via administrative CLI."
            )
        else:
            if not execute:
                logger.info(f"[DRY RUN] Would create new Authority account for '{clean_email}'.")
                logger.info("Pass --execute to commit this change.")
                await engine.dispose()
                return

            new_user = User(
                id=uuid4(),
                email=clean_email,
                hashed_password=get_password_hash(password),
                full_name=full_name,
                role="authority",
                is_active=True,
                created_at=datetime.now(timezone.utc),
                updated_at=datetime.now(timezone.utc),
            )
            session.add(new_user)
            await session.commit()
            logger.warning(
                f"[AUDIT] INITIAL_AUTHORITY_PROVISIONED: New authority account '{clean_email}' "
                f"(id={new_user.id}) created via administrative CLI."
            )

    await engine.dispose()
    logger.info("Authority account provisioning completed successfully.")


def main():
    parser = argparse.ArgumentParser(description="Secure Authority Account Provisioning CLI")
    parser.add_argument("--email", required=True, help="Authority login email address")
    parser.add_argument("--password", help="Account password (min 8 characters). If omitted, prompts securely.")
    parser.add_argument("--full-name", help="Full name or administrative designation")
    parser.add_argument("--execute", action="store_true", help="Commit changes to database (default is dry-run)")

    args = parser.parse_args()

    password = args.password
    if not password:
        password = getpass.getpass("Enter password for Authority account (min 8 chars): ")
        confirm_password = getpass.getpass("Confirm password: ")
        if password != confirm_password:
            logger.error("Passwords do not match.")
            sys.exit(1)

    asyncio.run(provision_authority(
        email=args.email,
        password=password,
        full_name=args.full_name,
        execute=args.execute,
    ))


if __name__ == "__main__":
    main()
