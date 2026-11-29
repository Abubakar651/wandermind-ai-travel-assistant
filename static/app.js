const SESSION_STORAGE_KEY = "wandermind_session_id";

const STARTER_PROMPTS = [
  "I am planning a 2-day trip to Kandy with a budget of $100.",
  "Plan a 1-day food and heritage walk in Galle on a $50 budget.",
  "I want a 3-day solo trip to Ella under $120. Where should I start?"
];

const chatMessagesEl = document.getElementById("chat-messages");
const chatFormEl = document.getElementById("chat-form");
const chatInputEl = document.getElementById("chat-input");
const sendBtnEl = document.getElementById("send-btn");
const clearBtnEl = document.getElementById("clear-btn");
const errorBannerEl = document.getElementById("error-banner");
const errorTextEl = document.getElementById("error-text");
const errorDismissBtnEl = document.getElementById("error-dismiss-btn");
const memoryToggleBtnEl = document.getElementById("memory-toggle-btn");
const memoryCloseBtnEl = document.getElementById("memory-close-btn");
const memoryPanelEl = document.getElementById("memory-panel");
const memoryCountEl = document.getElementById("memory-count");
const memoryTabVisualEl = document.getElementById("memory-tab-visual");
const memoryTabJsonEl = document.getElementById("memory-tab-json");
const memoryCopyBtnEl = document.getElementById("memory-copy-btn");
const memoryTurnsEl = document.getElementById("memory-turns");
const memoryCapacityEl = document.getElementById("memory-capacity");
const memoryTokensEl = document.getElementById("memory-tokens");
const memorySessionEl = document.getElementById("memory-session");
const memoryProgressFillEl = document.getElementById("memory-progress-fill");
const memoryFactsEl = document.getElementById("memory-facts");
const memoryFactsListEl = document.getElementById("memory-facts-list");
const memoryVisualViewEl = document.getElementById("memory-visual-view");
const memoryEmptyStateEl = document.getElementById("memory-empty-state");
const memoryCardsEl = document.getElementById("memory-cards");
const memoryJsonEl = document.getElementById("memory-json");

let sessionId = getOrCreateSessionId();
let isSending = false;
let userScrolledUp = false;
let maxHistoryMessages = 40;
let latestHistory = [];

function generateUuidFallback() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function getOrCreateSessionId() {
  const existing = localStorage.getItem(SESSION_STORAGE_KEY);
  if (existing) {
    return existing;
  }
  const created = generateUuidFallback();
  localStorage.setItem(SESSION_STORAGE_KEY, created);
  return created;
}

function escapeHtml(text) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatInlineMarkdown(escapedText) {
  return escapedText
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>");
}

function splitTableCells(rowLine) {
  return rowLine
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => formatInlineMarkdown(cell.trim()));
}

function isTableSeparator(line) {
  return /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(line);
}

function renderFallbackMarkdown(rawText) {
  const escaped = escapeHtml(rawText || "");
  const lines = escaped.split(/\r?\n/);
  const html = [];
  let listType = null;

  const closeList = () => {
    if (listType) {
      html.push(listType === "ul" ? "</ul>" : "</ol>");
      listType = null;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      closeList();
      continue;
    }

    if (trimmed.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1].trim())) {
      closeList();
      const headers = splitTableCells(trimmed);
      html.push("<table><thead><tr>");
      for (const cell of headers) {
        html.push(`<th>${cell}</th>`);
      }
      html.push("</tr></thead><tbody>");
      i += 2;
      while (i < lines.length && lines[i].trim().includes("|") && !isTableSeparator(lines[i].trim())) {
        const cols = splitTableCells(lines[i].trim());
        html.push("<tr>");
        for (const col of cols) {
          html.push(`<td>${col}</td>`);
        }
        html.push("</tr>");
        i++;
      }
      i--;
      html.push("</tbody></table>");
      continue;
    }

    const headingMatch = trimmed.match(/^#{1,6}\s+(.+)$/);
    if (headingMatch) {
      closeList();
      html.push(`<h4>${formatInlineMarkdown(headingMatch[1])}</h4>`);
      continue;
    }

    const ulMatch = trimmed.match(/^[-*]\s+(.+)$/);
    if (ulMatch) {
      if (listType !== "ul") {
        closeList();
        listType = "ul";
        html.push("<ul>");
      }
      html.push(`<li>${formatInlineMarkdown(ulMatch[1])}</li>`);
      continue;
    }

    const olMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    if (olMatch) {
      if (listType !== "ol") {
        closeList();
        listType = "ol";
        html.push("<ol>");
      }
      html.push(`<li>${formatInlineMarkdown(olMatch[1])}</li>`);
      continue;
    }

    closeList();
    html.push(`<p>${formatInlineMarkdown(trimmed)}</p>`);
  }

  closeList();
  return html.join("");
}

function renderSafeMarkdown(rawText) {
  const source = rawText || "";
  if (typeof window.marked !== "undefined" && typeof window.DOMPurify !== "undefined") {
    const parsedHtml = window.marked.parse(source, { gfm: true, breaks: true });
    return window.DOMPurify.sanitize(parsedHtml);
  }
  return renderFallbackMarkdown(source);
}

function scrollToBottom(force = false) {
  if (!userScrolledUp || force) {
    chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
  }
}

function showError(message) {
  errorTextEl.textContent = message;
  errorBannerEl.hidden = false;
}

function hideError() {
  errorBannerEl.hidden = true;
  errorTextEl.textContent = "";
}

function estimateTokens(text) {
  return Math.max(1, Math.round((text || "").length / 4));
}

function extractTripFacts(history) {
  let destination = "";
  let duration = "";
  let budget = "";

  for (const item of history) {
    if (item.role !== "user") continue;
    const text = item.content || "";

    const destMatch =
      text.match(/\b(?:[Tt]rip\s+[Tt]o|[Vv]isiting|[Vv]isit|[Ii]n)\s+([A-Z][A-Za-z]+(?:\s+(?!(?:With|For|On|In|Under|And|Or|To)\b)[A-Z][A-Za-z]+)?)/);
    if (destMatch) {
      const candidate = destMatch[1].trim();
      if (!["There", "Here", "This", "That"].includes(candidate)) {
        destination = candidate;
      }
    }

    const durMatch = text.match(/\b(\d+)\s*[- ]?\s*(day|days|night|nights|week|weeks)\b/i);
    if (durMatch) {
      const num = Number(durMatch[1]);
      const baseUnit = durMatch[2].toLowerCase().replace(/s$/, "");
      duration = `${num} ${num === 1 ? baseUnit : `${baseUnit}s`}`;
    } else if (/\bweekend\b/i.test(text)) {
      duration = "weekend";
    }

    const budgetMatch = text.match(/\$\s*(\d+(?:,\d{3})*(?:\.\d+)?)/);
    if (budgetMatch) {
      budget = `$${budgetMatch[1]}`;
    }
  }

  const facts = [];
  if (destination) facts.push({ icon: "📍", text: destination });
  if (duration) facts.push({ icon: "🗓", text: duration });
  if (budget) facts.push({ icon: "💵", text: `${budget} budget` });
  return facts;
}

function renderMemoryCards(history) {
  const count = history.length;
  const turns = Math.ceil(count / 2);
  const totalTokens = history.reduce((sum, item) => sum + estimateTokens(item.content), 0);
  const pct = Math.min(100, Math.round((count / Math.max(2, maxHistoryMessages)) * 100));

  memoryCountEl.textContent = String(count);
  memoryTurnsEl.textContent = `${turns} ${turns === 1 ? "turn" : "turns"}`;
  memoryCapacityEl.textContent = `${count} / ${maxHistoryMessages} msgs`;
  memoryTokensEl.textContent = `~${totalTokens} tok`;
  memorySessionEl.textContent = sessionId.slice(0, 8);
  memoryProgressFillEl.style.width = `${pct}%`;

  const facts = extractTripFacts(history);
  memoryFactsListEl.innerHTML = "";
  if (facts.length > 0) {
    for (const fact of facts) {
      const pill = document.createElement("span");
      pill.className = "fact-pill";
      pill.textContent = `${fact.icon} ${fact.text}`;
      memoryFactsListEl.appendChild(pill);
    }
    memoryFactsEl.hidden = false;
  } else {
    memoryFactsEl.hidden = true;
  }

  memoryEmptyStateEl.hidden = count > 0;
  memoryCardsEl.innerHTML = "";

  history.forEach((item, idx) => {
    const card = document.createElement("div");
    card.className = "memory-card";

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "memory-card-toggle";
    toggleBtn.setAttribute("aria-expanded", "false");

    const head = document.createElement("div");
    head.className = "memory-card-head";

    const indexEl = document.createElement("span");
    indexEl.className = "memory-index";
    indexEl.textContent = `#${idx + 1}`;

    const badgeEl = document.createElement("span");
    badgeEl.className = `role-badge ${item.role}`;
    badgeEl.textContent = item.role === "user" ? "USER" : "ASSISTANT";

    const tokEl = document.createElement("span");
    tokEl.className = "memory-card-tokens";
    tokEl.textContent = `~${estimateTokens(item.content)} tok`;

    head.append(indexEl, badgeEl, tokEl);

    const bodyEl = document.createElement("div");
    bodyEl.className = "memory-card-body memory-card-preview";
    bodyEl.textContent = item.content;

    toggleBtn.append(head, bodyEl);

    if ((item.content || "").length > 95 || (item.content || "").includes("\n")) {
      const hintEl = document.createElement("div");
      hintEl.className = "memory-card-hint";
      hintEl.textContent = "Show more";
      toggleBtn.appendChild(hintEl);

      toggleBtn.addEventListener("click", () => {
        const expanded = card.classList.toggle("expanded");
        toggleBtn.setAttribute("aria-expanded", String(expanded));
        hintEl.textContent = expanded ? "Show less" : "Show more";
      });
    }

    card.appendChild(toggleBtn);
    memoryCardsEl.appendChild(card);
  });
}

function updateMemoryInspector(history) {
  latestHistory = Array.isArray(history) ? history : [];
  memoryJsonEl.textContent = JSON.stringify(latestHistory, null, 2);
  renderMemoryCards(latestHistory);
}

function renderWelcomeState() {
  chatMessagesEl.innerHTML = "";
  const card = document.createElement("div");
  card.className = "welcome-card";
  card.id = "welcome-card";

  const title = document.createElement("h2");
  title.textContent = "WanderMind";

  const subtitle = document.createElement("div");
  subtitle.className = "welcome-subtitle";
  subtitle.textContent = "Your Trip Planner";

  const chipsWrap = document.createElement("div");
  chipsWrap.className = "starter-chips";

  for (const prompt of STARTER_PROMPTS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip-btn";
    btn.textContent = prompt;
    btn.addEventListener("click", () => {
      chatInputEl.value = prompt;
      autoResizeTextareaFallback();
      chatInputEl.focus();
      chatFormEl.requestSubmit();
    });
    chipsWrap.appendChild(btn);
  }

  card.append(title, subtitle, chipsWrap);
  chatMessagesEl.appendChild(card);
}

function removeWelcomeCard() {
  const card = document.getElementById("welcome-card");
  if (card) {
    card.remove();
  }
}

function appendMessageBubble(role, content, metaLabel = "") {
  removeWelcomeCard();

  const wrapper = document.createElement("div");
  wrapper.className = `message ${role}`;

  const meta = document.createElement("div");
  meta.className = "message-meta";
  meta.textContent =
    role === "user"
      ? "You"
      : metaLabel
        ? `WanderMind · ${metaLabel}`
        : "WanderMind";

  const bubble = document.createElement("div");
  bubble.className = "bubble";

  if (role === "assistant") {
    bubble.innerHTML = renderSafeMarkdown(content);
  } else {
    bubble.textContent = content;
  }

  wrapper.append(meta, bubble);
  chatMessagesEl.appendChild(wrapper);
  scrollToBottom(true);
  return wrapper;
}

function appendTypingIndicator() {
  removeWelcomeCard();
  const wrapper = document.createElement("div");
  wrapper.className = "message assistant";
  wrapper.id = "typing-indicator";

  const meta = document.createElement("div");
  meta.className = "message-meta";
  meta.textContent = "WanderMind";

  const bubble = document.createElement("div");
  bubble.className = "bubble";

  const dots = document.createElement("div");
  dots.className = "typing-dots";
  dots.setAttribute("aria-label", "Assistant is typing");
  dots.innerHTML = "<span></span><span></span><span></span>";

  bubble.appendChild(dots);
  wrapper.append(meta, bubble);
  chatMessagesEl.appendChild(wrapper);
  scrollToBottom(true);
  return wrapper;
}

function setBusyState(busy) {
  isSending = busy;
  sendBtnEl.disabled = busy;
  clearBtnEl.disabled = busy;
}

function autoResizeTextareaFallback() {
  if (typeof CSS !== "undefined" && CSS.supports && CSS.supports("field-sizing", "content")) {
    return;
  }
  chatInputEl.style.height = "auto";
  chatInputEl.style.height = `${Math.min(chatInputEl.scrollHeight, 150)}px`;
}

async function checkHealth() {
  try {
    const res = await fetch("/api/health");
    if (!res.ok) throw new Error("Health check failed");
    const data = await res.json();
    if (typeof data.max_history_messages === "number" && data.max_history_messages > 0) {
      maxHistoryMessages = data.max_history_messages;
    }
    if (!data.configured) {
      showError("No LLM API key detected in .env. Add a key and restart the server.");
    }
  } catch {
    // Health check failure will be surfaced if a chat request is attempted.
  }
}

async function hydrateHistory() {
  try {
    const res = await fetch(`/api/history/${encodeURIComponent(sessionId)}`);
    if (!res.ok) {
      renderWelcomeState();
      updateMemoryInspector([]);
      return;
    }
    const data = await res.json();
    const history = data.history || [];
    updateMemoryInspector(history);

    if (history.length === 0) {
      renderWelcomeState();
      return;
    }

    chatMessagesEl.innerHTML = "";
    for (const msg of history) {
      appendMessageBubble(msg.role, msg.content);
    }
  } catch {
    renderWelcomeState();
    updateMemoryInspector([]);
  }
}

async function handleChatSubmit(event) {
  event.preventDefault();
  if (isSending) return;

  const message = chatInputEl.value.trim();
  if (!message) return;

  hideError();
  setBusyState(true);
  userScrolledUp = false;

  const userBubble = appendMessageBubble("user", message);
  const typingEl = appendTypingIndicator();

  chatInputEl.value = "";
  autoResizeTextareaFallback();

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: sessionId, message }),
    });

    const data = await res.json().catch(() => ({}));
    typingEl.remove();

    if (!res.ok) {
      throw new Error(data.detail || `Request failed with status ${res.status}`);
    }

    const metaLabel =
      data.in_domain === false
        ? "Guardrail · No API Call"
        : data.provider === "wandermind:local"
          ? ""
          : data.provider || "";
    appendMessageBubble("assistant", data.reply, metaLabel);
    updateMemoryInspector(data.history || []);
  } catch (err) {
    typingEl.remove();
    userBubble.remove();
    if (chatMessagesEl.children.length === 0) {
      renderWelcomeState();
    }
    chatInputEl.value = message;
    autoResizeTextareaFallback();
    showError(err.message || "Unable to reach the AI travel assistant.");
  } finally {
    setBusyState(false);
    chatInputEl.focus();
  }
}

async function handleClearChat() {
  if (isSending) return;
  hideError();
  setBusyState(true);

  try {
    const res = await fetch("/api/clear", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: sessionId }),
    });
    if (!res.ok) {
      throw new Error("Failed to clear conversation memory.");
    }
    renderWelcomeState();
    updateMemoryInspector([]);
  } catch (err) {
    showError(err.message || "Could not reset conversation memory.");
  } finally {
    setBusyState(false);
    chatInputEl.focus();
  }
}

function setMemoryView(mode) {
  const isVisual = mode === "visual";
  memoryVisualViewEl.hidden = !isVisual;
  memoryJsonEl.hidden = isVisual;
  memoryTabVisualEl.classList.toggle("active", isVisual);
  memoryTabJsonEl.classList.toggle("active", !isVisual);
  memoryTabVisualEl.setAttribute("aria-selected", String(isVisual));
  memoryTabJsonEl.setAttribute("aria-selected", String(!isVisual));
}

function toggleMemoryPanel(forceOpen) {
  const shouldOpen =
    typeof forceOpen === "boolean" ? forceOpen : memoryPanelEl.hidden;
  memoryPanelEl.hidden = !shouldOpen;
  memoryToggleBtnEl.setAttribute("aria-expanded", String(shouldOpen));
}

async function copyMemoryJson() {
  const payload = JSON.stringify(latestHistory, null, 2);
  try {
    await navigator.clipboard.writeText(payload);
    memoryCopyBtnEl.textContent = "Copied!";
  } catch {
    memoryCopyBtnEl.textContent = "Copy failed";
  }
  setTimeout(() => {
    memoryCopyBtnEl.textContent = "Copy JSON";
  }, 1500);
}

chatMessagesEl.addEventListener("scroll", () => {
  const threshold = 40;
  const atBottom =
    chatMessagesEl.scrollHeight -
      chatMessagesEl.scrollTop -
      chatMessagesEl.clientHeight <=
    threshold;
  userScrolledUp = !atBottom;
});

chatInputEl.addEventListener("input", autoResizeTextareaFallback);

chatInputEl.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    chatFormEl.requestSubmit();
  }
});

chatFormEl.addEventListener("submit", handleChatSubmit);
clearBtnEl.addEventListener("click", handleClearChat);
errorDismissBtnEl.addEventListener("click", hideError);
memoryToggleBtnEl.addEventListener("click", () => toggleMemoryPanel());
memoryCloseBtnEl.addEventListener("click", () => toggleMemoryPanel(false));
memoryTabVisualEl.addEventListener("click", () => setMemoryView("visual"));
memoryTabJsonEl.addEventListener("click", () => setMemoryView("json"));
memoryCopyBtnEl.addEventListener("click", copyMemoryJson);

await checkHealth();
await hydrateHistory();
chatInputEl.focus();
