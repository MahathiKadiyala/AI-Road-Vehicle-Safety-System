"""Pydantic schemas for user accounts, credentials, and JWT authentication tokens."""
import re
from datetime import datetime
from typing import Optional, Literal
from uuid import UUID
from pydantic import BaseModel, Field, ConfigDict, field_validator


UserRoleType = Literal["driver", "buyer", "ambulance", "authority"]
PublicUserRole = Literal["driver", "buyer"]
EMAIL_REGEX = re.compile(r"^[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+$")


class UserBase(BaseModel):
    """Base user properties shared across request and response schemas."""
    email: str = Field(..., max_length=255, description="Unique email address for user login")
    full_name: Optional[str] = Field(None, max_length=120, description="Optional full name or moniker")
    role: UserRoleType = Field("driver", description="Role: 'driver', 'buyer', 'ambulance', or 'authority'")

    @field_validator("email")
    @classmethod
    def validate_email_format(cls, v: str) -> str:
        clean = v.strip().lower()
        if not EMAIL_REGEX.match(clean):
            raise ValueError("Invalid email address format.")
        return clean


class PasswordInput(BaseModel):
    password: str = Field(repr=False)

    @field_validator("password")
    @classmethod
    def validate_password_bytes(cls, value: str) -> str:
        if len(value.encode("utf-8")) > 72:
            raise ValueError("Password must not exceed 72 UTF-8 bytes.")
        return value


class UserCreate(PasswordInput):
    """Input payload for public user registration. Restricted to ordinary non-privileged roles."""
    email: str = Field(..., max_length=255, description="Unique email address for user login")
    password: str = Field(..., min_length=8, repr=False, description="User password (min 8 characters)")
    full_name: Optional[str] = Field(None, max_length=120, description="Optional full name or moniker")
    role: PublicUserRole = Field("driver", description="Publicly permitted roles: 'driver' or 'buyer'")

    @field_validator("email")
    @classmethod
    def validate_email_format(cls, v: str) -> str:
        clean = v.strip().lower()
        if not EMAIL_REGEX.match(clean):
            raise ValueError("Invalid email address format.")
        return clean


class UserRoleUpdate(BaseModel):
    """Payload for administrator-controlled role assignment."""
    role: UserRoleType = Field(..., description="Target role: driver, buyer, ambulance, or authority")


class UserLogin(PasswordInput):
    """Input payload for user authentication."""
    email: str

    @field_validator("email")
    @classmethod
    def validate_email_format(cls, v: str) -> str:
        clean = v.strip().lower()
        if not EMAIL_REGEX.match(clean):
            raise ValueError("Invalid email address format.")
        return clean


class UserRead(UserBase):
    """Public representation of an authenticated user account."""
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    is_active: bool
    created_at: datetime


class UserListResponse(BaseModel):
    """Paginated list of user records returned to authorized administrators."""
    items: list[UserRead]
    total: int = Field(..., ge=0, description="Total count of users matching query")
    skip: int = Field(default=0, ge=0, description="Number of skipped records")
    limit: int = Field(default=50, ge=1, description="Maximum records returned")


class Token(BaseModel):
    """JWT Bearer token and authenticated user payload."""
    access_token: str
    token_type: str = "bearer"
    user: UserRead


class TokenPayload(BaseModel):
    """Decoded JWT claims payload."""
    sub: Optional[str] = None
    role: Optional[str] = None
    exp: Optional[int] = None
