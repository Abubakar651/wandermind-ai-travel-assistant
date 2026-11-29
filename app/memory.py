"""In-memory multi-turn conversation store keyed by session_id."""

from __future__ import annotations

import asyncio


class ConversationStore:
    """Stores explicit alternating user/assistant messages per session."""

    def __init__(self, max_messages: int = 40) -> None:
        if max_messages < 2:
            raise ValueError("max_messages must be at least 2")
        self.max_messages = max_messages if max_messages % 2 == 0 else max_messages + 1
        self._sessions: dict[str, list[dict[str, str]]] = {}
        self._locks: dict[str, asyncio.Lock] = {}

    def get_lock(self, session_id: str) -> asyncio.Lock:
        """Return a per-session asyncio lock to serialize concurrent turns."""
        if session_id not in self._locks:
            self._locks[session_id] = asyncio.Lock()
        return self._locks[session_id]

    def get_history(self, session_id: str) -> list[dict[str, str]]:
        """Return a defensive copy of the session's message history."""
        history = self._sessions.get(session_id, [])
        return [{"role": item["role"], "content": item["content"]} for item in history]

    def append_turn(
        self,
        session_id: str,
        user_message: str,
        assistant_reply: str,
    ) -> list[dict[str, str]]:
        """Atomically append a completed user+assistant turn and enforce window size."""
        history = self._sessions.setdefault(session_id, [])
        history.append({"role": "user", "content": user_message})
        history.append({"role": "assistant", "content": assistant_reply})

        if len(history) > self.max_messages:
            excess = len(history) - self.max_messages
            # Always drop an even number of messages so history starts with a user turn.
            trim_count = excess if excess % 2 == 0 else excess + 1
            del history[:trim_count]

        return self.get_history(session_id)

    def clear(self, session_id: str) -> None:
        """Delete all stored conversation history for the given session."""
        self._sessions.pop(session_id, None)
