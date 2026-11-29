"""FastAPI application and REST endpoints for the Stateful AI Travel Assistant."""

from __future__ import annotations

from pathlib import Path
from typing import Literal
from uuid import UUID, uuid4

from fastapi import FastAPI, HTTPException, status
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

from app.config import BASE_DIR, load_settings
from app.guardrail import check_domain
from app.llm import (
    LLMAuthError,
    LLMRateLimitError,
    LLMServiceError,
    LLMTimeoutError,
    MissingAPIKeyError,
    TravelLLMClient,
)
from app.memory import ConversationStore

STATIC_DIR = BASE_DIR / "static"


class MessageItem(BaseModel):
    """Single message entry in the multi-turn conversation array."""

    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    """Incoming user chat turn."""

    session_id: UUID = Field(default_factory=uuid4)
    message: str

    @field_validator("message")
    @classmethod
    def validate_message(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Message cannot be empty.")
        if len(cleaned) > 4000:
            raise ValueError("Message must be 4000 characters or fewer.")
        return cleaned


class GuardrailInfo(BaseModel):
    """Structured guardrail metadata returned when a prompt is short-circuited."""

    blocked: bool
    reason: str
    category: str
    llm_invoked: bool


class ChatResponse(BaseModel):
    """Assistant response along with full updated session history."""

    session_id: UUID
    reply: str
    history: list[MessageItem]
    provider: str
    in_domain: bool = True
    guardrail: GuardrailInfo | None = None


class HistoryResponse(BaseModel):
    """Stored message array for a session."""

    session_id: UUID
    history: list[MessageItem]


class ClearRequest(BaseModel):
    """Request to reset a session's conversation memory."""

    session_id: UUID


class ClearResponse(BaseModel):
    """Confirmation that session memory has been cleared."""

    session_id: UUID
    cleared: bool
    history: list[MessageItem]


class HealthResponse(BaseModel):
    """Service readiness and non-sensitive active model metadata."""

    status: Literal["ok"]
    configured: bool
    providers: list[str]
    active_model: str
    max_history_messages: int


def create_app(
    llm_client: TravelLLMClient | None = None,
    store: ConversationStore | None = None,
) -> FastAPI:
    """Application factory supporting dependency injection for tests."""
    settings = load_settings()
    active_llm = llm_client or TravelLLMClient(settings)
    active_store = store or ConversationStore(max_messages=settings.max_history_messages)

    application = FastAPI(
        title="WanderMind — Stateful AI Travel Assistant",
        description="Multi-turn AI Travel Assistant with explicit conversation memory.",
        version="1.0.0",
    )

    STATIC_DIR.mkdir(parents=True, exist_ok=True)
    application.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

    @application.get("/", include_in_schema=False)
    async def serve_index() -> FileResponse:
        return FileResponse(STATIC_DIR / "index.html")

    @application.get("/api/health", response_model=HealthResponse)
    async def health_check() -> HealthResponse:
        return HealthResponse(
            status="ok",
            configured=active_llm.is_configured,
            providers=active_llm.provider_names,
            active_model=active_llm.active_model,
            max_history_messages=active_store.max_messages,
        )

    @application.get("/api/history/{session_id}", response_model=HistoryResponse)
    async def get_history(session_id: UUID) -> HistoryResponse:
        history = active_store.get_history(str(session_id))
        return HistoryResponse(
            session_id=session_id,
            history=[MessageItem(**item) for item in history],
        )

    @application.post("/api/chat", response_model=ChatResponse)
    async def chat_endpoint(payload: ChatRequest) -> ChatResponse:
        sid = str(payload.session_id)
        async with active_store.get_lock(sid):
            history = active_store.get_history(sid)
            decision = check_domain(payload.message)
            if decision.reply:
                return ChatResponse(
                    session_id=payload.session_id,
                    reply=decision.reply,
                    history=[MessageItem(**item) for item in history],
                    provider="guardrail:local" if decision.blocked else "wandermind:local",
                    in_domain=not decision.blocked,
                    guardrail=(
                        GuardrailInfo(
                            blocked=True,
                            reason=decision.reason,
                            category=decision.category,
                            llm_invoked=False,
                        )
                        if decision.blocked
                        else None
                    ),
                )

            try:
                reply, provider_label = await active_llm.generate_reply(
                    history=history,
                    user_message=payload.message,
                )
            except MissingAPIKeyError as exc:
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail=str(exc),
                ) from exc
            except LLMAuthError as exc:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail=str(exc),
                ) from exc
            except LLMRateLimitError as exc:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=str(exc),
                ) from exc
            except LLMTimeoutError as exc:
                raise HTTPException(
                    status_code=status.HTTP_504_GATEWAY_TIMEOUT,
                    detail=str(exc),
                ) from exc
            except LLMServiceError as exc:
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail=str(exc),
                ) from exc

            updated_history = active_store.append_turn(
                session_id=sid,
                user_message=payload.message,
                assistant_reply=reply,
            )

        return ChatResponse(
            session_id=payload.session_id,
            reply=reply,
            history=[MessageItem(**item) for item in updated_history],
            provider=provider_label,
        )

    @application.post("/api/clear", response_model=ClearResponse)
    async def clear_chat(payload: ClearRequest) -> ClearResponse:
        sid = str(payload.session_id)
        async with active_store.get_lock(sid):
            active_store.clear(sid)
        return ClearResponse(session_id=payload.session_id, cleared=True, history=[])

    @application.delete("/api/history/{session_id}", response_model=ClearResponse)
    async def delete_history(session_id: UUID) -> ClearResponse:
        sid = str(session_id)
        async with active_store.get_lock(sid):
            active_store.clear(sid)
        return ClearResponse(session_id=session_id, cleared=True, history=[])

    return application


app = create_app()
