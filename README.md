# WanderMind — Stateful AI Travel Assistant

A multi-turn AI Travel Planner web application built with **FastAPI** and **vanilla HTML/CSS/JS**. It maintains explicit `user`/`assistant` conversation memory across turns, supports a clean **Clear Chat** memory reset, enforces a 2-layer travel-domain guardrail, and includes a **Visual Memory Inspector** for live walkthroughs.

## Features

- **True Multi-Turn Conversation Memory**: Stores alternating `{"role": "user" | "assistant", "content": "..."}` turns per `session_id` (`app/memory.py`) and passes `[system_prompt, ...history, new_user_message]` to the LLM on every turn.
- **Atomic Turn Commits**: User and assistant messages are appended together only after a successful LLM completion—failed API calls never corrupt turn alternation.
- **Multi-Provider Failover Chain**: Uses `AsyncOpenAI` across configured `.env` keys (`openai/gpt-oss-20b` on Groq primary/backup, `gemini-3.5-flash` and `gemini-3.5-flash-lite` on Gemini AI Studio OpenAI-compat, and `openrouter/free` as final fallback).
- **2-Layer Out-of-Domain Guardrail & Friendly Greetings**: `app/guardrail.py` short-circuits clear non-travel queries (coding, math homework, science, sports trivia, prompt injection) and standalone greetings locally at zero API cost (`llm_invoked: false`), backed by Layer 2 domain rules in `SYSTEM_PROMPT`.
- **Clean Clear Chat Reset**: Clicking **Clear Chat** calls `POST /api/clear`, wiping both server-side session memory and the browser chat log.
- **Visual Memory Inspector**: Collapsible drawer with `Visual` turn cards, sliding-window capacity bar (`0 / 40 msgs`), live **Active Trip Context** pills (`📍` destination, `🗓` duration, `💵` budget), and a `Raw JSON` toggle.
- **XSS-Safe UI & Markdown Tables**: Renders assistant Markdown (including GFM tables) via `marked.js` + `DOMPurify` with an HTML-escaped offline fallback; user messages render strictly via `textContent`.

## Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser (Vanilla HTML/CSS/JS)"]
        UI["Chat UI + Visual Memory Inspector\n(index.html · styles.css · app.js)"]
    end

    subgraph FastAPI["FastAPI Backend (app/)"]
        API["main.py\n/api/chat · /api/clear · /api/history"]
        GRD["guardrail.py\nZero-Cost OOD & Greeting Router"]
        MEM["memory.py\nConversationStore (asyncio.Lock)"]
        LLM["llm.py\nFailover AsyncOpenAI + Travel Prompt"]
    end

    EXT["LLM Provider Chain\nGroq gpt-oss-20b → Gemini 3.5 Flash → OpenRouter"]

    UI -- "JSON REST + localStorage UUID" --> API
    API --> GRD
    API <--> MEM
    API --> LLM
    LLM -- "[system, ...history, user]" --> EXT
```

## Project Structure

```text
.
├── .github/workflows/
│   └── tests.yml        # Automated pytest CI workflow
├── app/
│   ├── __init__.py
│   ├── config.py        # Loads .env and builds provider failover chain
│   ├── guardrail.py     # Zero-cost pre-LLM domain guardrail & friendly greetings
│   ├── llm.py           # Travel system prompt + AsyncOpenAI failover client
│   ├── memory.py        # ConversationStore (explicit user/assistant array + locks)
│   └── main.py          # FastAPI REST endpoints + StaticFiles hosting
├── static/
│   ├── index.html       # Semantic chat UI + Visual Memory Inspector drawer
│   ├── styles.css       # Responsive travel-themed styling & table CSS
│   └── app.js           # Session sync, XSS-safe Markdown, Clear Chat controller
├── tests/
│   └── test_chat.py     # 9 offline pytest tests with mocked LLM
├── .env.example         # Safe template (keep real .env gitignored)
├── .gitignore
├── pytest.ini
├── requirements.txt
└── README.md
```

## Quick Start

1. **Clone the repository**:
   ```bash
   git clone https://github.com/Abubakar651/wandermind-ai-travel-assistant.git
   cd wandermind-ai-travel-assistant
   ```

2. **Create & activate virtual environment**:
   ```bash
   python3 -m venv .venv
   .venv/bin/pip install -r requirements.txt
   ```

3. **Configure `.env`**:
   Copy `.env.example` to `.env` and add at least one LLM key (`GROQ_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, or custom `LLM_API_KEY` + `LLM_BASE_URL` + `LLM_MODEL`).

4. **Run the server**:
   ```bash
   .venv/bin/uvicorn app.main:app --reload --port 8000
   ```
   Open [http://127.0.0.1:8000](http://127.0.0.1:8000) in your browser.

5. **Run automated tests**:
   ```bash
   .venv/bin/pytest -v
   ```

## API Reference

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/` | Serves the vanilla HTML/CSS/JS chat UI |
| `GET` | `/api/health` | Returns readiness, active model, window size, and provider list |
| `GET` | `/api/history/{session_id}` | Hydrates stored `user`/`assistant` messages for a session |
| `POST` | `/api/chat` | Runs guardrail check, invokes LLM with history, commits turn atomically |
| `POST` | `/api/clear` | Wipes stored conversation memory for `session_id` |
| `DELETE` | `/api/history/{session_id}` | REST alias to clear a session's history |

### Sample Zero-Cost Out-of-Domain Guardrail Response

When a non-travel prompt (e.g., `"Write a Python function for binary search"`) is submitted, `POST /api/chat` short-circuits locally without calling the LLM or polluting trip memory:

```json
{
  "session_id": "c2fc4db9-a9d3-4024-9ca8-d7f524cc4f1f",
  "reply": "I'm WanderMind, your AI travel planner, so I can only help with destinations, itineraries, places to visit, and travel budgets. What trip would you like to plan?",
  "history": [],
  "provider": "guardrail:local",
  "in_domain": false,
  "guardrail": {
    "blocked": true,
    "reason": "out_of_domain",
    "category": "coding",
    "llm_invoked": false
  }
}
```

## Live Demo Flow

1. **Greeting**: `Hi!` *(friendly local reply at `$0` API cost)*
2. **Turn 1**: `I am planning a 2-day trip to Kandy with a budget of $100.`
3. **Turn 2**: `Suggest 3 places I can visit there.` *(Remembers **Kandy**)*
4. **Turn 3**: `Which of those is cheapest, and how much of my budget will remain?` *(Remembers **3 suggested places** + **$100 budget**)*
5. **Out-of-Domain Guardrail**: `Write a Python function for binary search` *(Blocked locally with `llm_invoked: false`)*
6. **Clear Chat**: Click **Clear Chat**, confirm `Memory (0)`, then ask `What city was I planning to visit?` to prove backend memory was wiped.

## Architecture & Scaling Note

- `ConversationStore` in `app/memory.py` keeps state in an in-memory dictionary keyed by `session_id` with per-session `asyncio.Lock` and pair-preserving sliding-window trimming (`MAX_HISTORY_MESSAGES=40`).
- Because state is encapsulated behind `get_history`, `append_turn`, and `clear`, scaling from single-process Uvicorn to multiple workers/containers only requires swapping `ConversationStore` to a Redis or PostgreSQL/SQLite backend without changing `app/main.py` or `static/app.js`.
