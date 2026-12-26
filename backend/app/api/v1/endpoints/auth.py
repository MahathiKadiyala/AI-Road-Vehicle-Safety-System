"""User authentication and authorization API endpoints (Registration, Login, Profile)."""
import logging
from typing import Optional
from uuid import UUID
from starlette.concurrency import run_in_threadpool
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func

from app.core.database import get_db
from app.core.security import get_password_hash, verify_password, create_access_token
from app.core.auth_deps import get_current_active_user, require_roles
from app.models.user import User
from app.schemas.user import (
    UserCreate,
    UserLogin,
    UserRead,
    Token,
    UserRoleUpdate,
    UserListResponse,
    UserRoleType,
)

logger = logging.getLogger("roadsafety.api.auth")

router = APIRouter(prefix="/auth", tags=["Authentication & Accounts"])

ALLOWED_PUBLIC_ROLES = {"driver", "buyer"}


@router.post(
    "/register",
    response_model=Token,
    status_code=status.HTTP_201_CREATED,
    summary="Register a new user account (public registration for drivers and buyers)",
)
async def register_user(
    payload: UserCreate,
    db: AsyncSession = Depends(get_db),
):
    """Register a new user account with role assignment and issue an immediate JWT bearer token.

    Security Rule: Public registration is strictly limited to ordinary roles ('driver', 'buyer').
    Privileged operational roles ('authority', 'ambulance') cannot be self-assigned.
    """
    if payload.role not in ALLOWED_PUBLIC_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                f"Role escalation prohibited: Public self-registration only permits 'driver' or 'buyer' roles. "
                f"Privileged roles ('authority', 'ambulance') require administrative assignment."
            ),
        )

    clean_email = payload.email.strip().lower()

    # Check for existing account
    try:
        existing = await db.execute(select(User).where(User.email == clean_email))
        if existing.scalar_one_or_none():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"An account with email '{clean_email}' already exists.",
            )
    except HTTPException:
        raise
    except Exception as exc:
        logger.error(f"Database error during user registration query: {exc}")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database unavailable for registration check.",
        )

    # Hash password and create record
    hashed = await run_in_threadpool(get_password_hash, payload.password)
    user = User(
        email=clean_email,
        hashed_password=hashed,
        full_name=payload.full_name.strip() if payload.full_name else None,
        role=payload.role,
        is_active=True,
    )

    try:
        db.add(user)
        await db.commit()
        await db.refresh(user)
    except Exception as exc:
        await db.rollback()
        logger.error(f"Failed to persist new user '{clean_email}': {exc}")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Failed to register user account.",
        )

    # Generate JWT
    access_token = create_access_token({
        "sub": str(user.id),
        "email": user.email,
        "role": user.role,
    })

    return Token(
        access_token=access_token,
        token_type="bearer",
        user=UserRead.model_validate(user),
    )


@router.post(
    "/login",
    response_model=Token,
    summary="Authenticate with email and password",
)
async def login_user(
    payload: UserLogin,
    db: AsyncSession = Depends(get_db),
):
    """Authenticate registered user credentials and return a signed JWT access token."""
    clean_email = payload.email.strip().lower()

    try:
        result = await db.execute(select(User).where(User.email == clean_email))
        user = result.scalar_one_or_none()
    except Exception as exc:
        logger.error(f"Database error during login query: {exc}")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database unavailable for authentication.",
        )

    if not user or not await run_in_threadpool(verify_password, payload.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This user account has been deactivated.",
        )

    access_token = create_access_token({
        "sub": str(user.id),
        "email": user.email,
        "role": user.role,
    })

    return Token(
        access_token=access_token,
        token_type="bearer",
        user=UserRead.model_validate(user),
    )


@router.get(
    "/me",
    response_model=UserRead,
    summary="Retrieve current authenticated user profile",
)
async def get_current_user_profile(
    current_user: User = Depends(get_current_active_user),
):
    """Return the profile and role details of the current authenticated user."""
    return UserRead.model_validate(current_user)


@router.get(
    "/users",
    response_model=UserListResponse,
    summary="List registered users with pagination (Authority only)",
)
async def list_users(
    skip: int = Query(0, ge=0, description="Number of user records to skip"),
    limit: int = Query(50, ge=1, le=100, description="Max user records to return"),
    role: Optional[UserRoleType] = Query(None, description="Filter users by assigned role"),
    current_user: User = Depends(require_roles("authority")),
    db: AsyncSession = Depends(get_db),
):
    """Retrieve registered users list with pagination. Restricted strictly to Road Authorities.

    Security Rule: Password hashes, credentials, and internal session secrets are never returned.
    """
    try:
        count_query = select(func.count(User.id))
        query = select(User).order_by(User.created_at.desc())

        if role:
            count_query = count_query.where(User.role == role)
            query = query.where(User.role == role)

        total_res = await db.execute(count_query)
        total = total_res.scalar() or 0

        query = query.offset(skip).limit(limit)
        items_res = await db.execute(query)
        users = items_res.scalars().all()

        return UserListResponse(
            items=[UserRead.model_validate(u) for u in users],
            total=total,
            skip=skip,
            limit=limit,
        )
    except HTTPException:
        raise
    except Exception as exc:
        logger.error(f"Error querying users list: {exc}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Failed to retrieve users. Database may be unavailable.",
        )


@router.patch(
    "/users/{user_id}/role",
    response_model=UserRead,
    summary="Assign privileged or updated role to a user (Admin/Authority only)",
)
async def update_user_role(
    user_id: UUID,
    payload: UserRoleUpdate,
    current_user: User = Depends(require_roles("authority")),
    db: AsyncSession = Depends(get_db),
):
    """Assign a privileged role (authority, ambulance) or update role. Restricted to road authorities."""
    try:
        result = await db.execute(select(User).where(User.id == user_id))
        target_user = result.scalar_one_or_none()
        if not target_user:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"User with ID '{user_id}' not found.",
            )

        if current_user.id == target_user.id and payload.role != "authority":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Authorities cannot demote their own account to avoid administrative lockout.",
            )

        old_role = target_user.role
        target_user.role = payload.role
        await db.commit()
        await db.refresh(target_user)
        logger.warning(
            f"[AUDIT] PRIVILEGED_ROLE_CHANGE: authority='{current_user.email}' (id={current_user.id}) "
            f"changed role of target_user='{target_user.email}' (id={target_user.id}) "
            f"from '{old_role}' to '{payload.role}'"
        )
        return UserRead.model_validate(target_user)
    except HTTPException:
        raise
    except Exception as exc:
        await db.rollback()
        logger.error(f"Error updating user role for {user_id}: {exc}")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database error updating user role.",
        )
