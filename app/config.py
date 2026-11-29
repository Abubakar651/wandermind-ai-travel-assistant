"""Environment configuration and multi-provider LLM chain loader."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent


@dataclass(frozen=True)
class ProviderConfig:
    """Configuration for a single OpenAI-compatible LLM provider."""

    name: str
    api_key: str
    base_url: str | None
    model: str


@dataclass(frozen=True)
class Settings:
    """Application runtime settings loaded from .env and environment."""

    providers: list[ProviderConfig] = field(default_factory=list)
    max_history_messages: int = 40
    llm_timeout_seconds: float = 30.0


def _clean_env(name: str) -> str:
    return os.getenv(name, "").strip()


def _parse_int(name: str, default: int, minimum: int = 2) -> int:
    raw = _clean_env(name)
    if not raw:
        return default
    try:
        value = max(minimum, int(raw))
    except ValueError:
        return default
    # Keep even message count so user/assistant pairs stay balanced.
    return value if value % 2 == 0 else value + 1


def _parse_float(name: str, default: float, minimum: float = 5.0) -> float:
    raw = _clean_env(name)
    if not raw:
        return default
    try:
        return max(minimum, float(raw))
    except ValueError:
        return default


def load_settings(env_path: Path | None = None) -> Settings:
    """Load .env values and build an ordered multi-provider failover chain."""
    target_env = env_path or (BASE_DIR / ".env")
    if target_env.exists():
        load_dotenv(target_env, override=False)

    providers: list[ProviderConfig] = []

    custom_key = _clean_env("LLM_API_KEY")
    if custom_key:
        providers.append(
            ProviderConfig(
                name="custom",
                api_key=custom_key,
                base_url=_clean_env("LLM_BASE_URL") or None,
                model=_clean_env("LLM_MODEL") or "gpt-4o-mini",
            )
        )

    groq_primary = _clean_env("GROQ_API_KEY")
    if groq_primary:
        providers.append(
            ProviderConfig(
                name="groq-primary",
                api_key=groq_primary,
                base_url="https://api.groq.com/openai/v1",
                model="openai/gpt-oss-20b",
            )
        )

    groq_backup = _clean_env("GROQ_API_KEY_2")
    if groq_backup:
        providers.append(
            ProviderConfig(
                name="groq-backup",
                api_key=groq_backup,
                base_url="https://api.groq.com/openai/v1",
                model="openai/gpt-oss-20b",
            )
        )

    gemini_key = _clean_env("GEMINI_API_KEY")
    if gemini_key:
        providers.append(
            ProviderConfig(
                name="gemini-3.5-flash",
                api_key=gemini_key,
                base_url="https://generativelanguage.googleapis.com/v1beta/openai/",
                model="gemini-3.5-flash",
            )
        )
        providers.append(
            ProviderConfig(
                name="gemini-3.5-flash-lite",
                api_key=gemini_key,
                base_url="https://generativelanguage.googleapis.com/v1beta/openai/",
                model="gemini-3.5-flash-lite",
            )
        )

    openrouter_key = _clean_env("OPENROUTER_API_KEY")
    if openrouter_key:
        providers.append(
            ProviderConfig(
                name="openrouter",
                api_key=openrouter_key,
                base_url="https://openrouter.ai/api/v1",
                model="openrouter/free",
            )
        )

    return Settings(
        providers=providers,
        max_history_messages=_parse_int("MAX_HISTORY_MESSAGES", default=40),
        llm_timeout_seconds=_parse_float("LLM_TIMEOUT_SECONDS", default=30.0),
    )


def public_provider_info(settings: Settings) -> list[dict[str, str]]:
    """Return non-sensitive provider metadata safe for health endpoints and UI."""
    return [{"name": p.name, "model": p.model} for p in settings.providers]
