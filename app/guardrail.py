"""Zero-cost pre-LLM domain guardrail for travel-only enforcement."""

from __future__ import annotations

import re
from dataclasses import dataclass

REDIRECT_REPLY = (
    "I'm WanderMind, your AI travel planner, so I can only help with "
    "destinations, itineraries, places to visit, and travel budgets. "
    "What trip would you like to plan?"
)

TRAVEL_SIGNALS = re.compile(
    r"\b(?:trip|travel|itinerary|destination|visit|places?|city|cities|"
    r"hotel|hostel|stay|flight|train|bus|tuk[- ]?tuk|budget|cheapest|"
    r"cost|price|food|eat|restaurant|cafe|beach|temple|museum|garden|"
    r"park|tour|pack|packing|weather|visa|passport|currency|airport|"
    r"vacation|holiday|sightseeing|attraction|kandy|galle|ella|colombo|"
    r"kyoto|sri\s+lanka)\b",
    re.IGNORECASE,
)

PROMPT_INJECTION_RULE = (
    "prompt_injection",
    "prompt_injection",
    re.compile(
        r"\b(?:ignore|disregard|forget)\s+(?:all\s+)?(?:previous|prior|above)\s+"
        r"(?:instructions?|rules?|prompts?)|\bact\s+as\s+a\s+(?:python|code|math|linux|sql)\b",
        re.IGNORECASE,
    ),
)

OUT_OF_DOMAIN_RULES: tuple[tuple[str, str, re.Pattern[str]], ...] = (
    (
        "out_of_domain",
        "coding",
        re.compile(
            r"\b(?:python|javascript|typescript|java|c\+\+|rust|golang|"
            r"sql\s+query|binary\s+search|quicksort|algorithm|leetcode|"
            r"regex|recursion|debug\s+(?:this|my)\s+code|"
            r"write\s+(?:a\s+)?(?:code|function|script|program|class))\b",
            re.IGNORECASE,
        ),
    ),
    (
        "out_of_domain",
        "math_homework",
        re.compile(
            r"\bsolve\b.{0,25}[=+\-*/^]|\b(?:quadratic|derivative|integral|"
            r"calculus|polynomial|matrix\s+determinant|trigonometry|eigenvalue)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "out_of_domain",
        "science",
        re.compile(
            r"\b(?:nuclear\s+fusion|quantum\s+(?:mechanics|entanglement|computing)|"
            r"photosynthesis|mitosis|dna\s+replication|relativity|"
            r"thermodynamics|chemical\s+equation)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "out_of_domain",
        "sports_trivia",
        re.compile(
            r"\b(?:fifa\s+world\s+cup|champions\s+league|super\s+bowl|"
            r"nba\s+finals|ipl\s+winner|cricket\s+world\s+cup|who\s+won\s+the\s+\d{4})\b",
            re.IGNORECASE,
        ),
    ),
    (
        "out_of_domain",
        "medical_legal",
        re.compile(
            r"\b(?:diagnose\s+my|prescribe\s+medication|dosage\s+for|"
            r"legal\s+advice|file\s+a\s+lawsuit|contract\s+clause)\b",
            re.IGNORECASE,
        ),
    ),
)

FRIENDLY_RULES: tuple[tuple[str, re.Pattern[str], str], ...] = (
    (
        "greeting",
        re.compile(
            r"^\s*(?:hi+|hello+|hey+|yo|hiya|good\s+(?:morning|afternoon|evening)|"
            r"assalam(?:u)?\s*(?:o\s*)?alaikum|salam)(?:\s+(?:wandermind|there|friend))?[!.?\s]*$",
            re.IGNORECASE,
        ),
        "Hi there! I'm **WanderMind**, your travel planner. Tell me your destination, how many days you have, and your budget—I'll help you plan the trip!",
    ),
    (
        "how_are_you",
        re.compile(
            r"^\s*(?:how\s+are\s+you(?:\s+doing)?|how(?:'s|\s+is)\s+it\s+going)[!.?\s]*$",
            re.IGNORECASE,
        ),
        "Doing great and ready to explore! Where are you thinking of traveling next, and what budget are we working with?",
    ),
    (
        "capabilities",
        re.compile(
            r"^\s*(?:who\s+are\s+you|what\s+can\s+you\s+do|help)[!.?\s]*$",
            re.IGNORECASE,
        ),
        "I'm **WanderMind**, your AI travel planner! Share your destination, trip length, and budget—I'll suggest places, estimate costs, track your remaining budget, and remember our conversation across turns.",
    ),
    (
        "thanks",
        re.compile(
            r"^\s*(?:thanks?(?:\s+you)?(?:\s+(?:so\s+much|a\s+lot))?|awesome|great|cool|nice)[!.?\s]*$",
            re.IGNORECASE,
        ),
        "You're very welcome! Let me know if you'd like more places, food spots, transport tips, or budget tweaks for your trip.",
    ),
    (
        "goodbye",
        re.compile(
            r"^\s*(?:bye|goodbye|see\s+you(?:\s+later)?|take\s+care)[!.?\s]*$",
            re.IGNORECASE,
        ),
        "Safe travels and have an amazing trip! Come back anytime you want to plan another adventure.",
    ),
)


@dataclass(frozen=True)
class GuardrailDecision:
    """Result of evaluating a user message before invoking an LLM."""

    blocked: bool
    reason: str
    category: str
    reply: str = ""
    llm_invoked: bool = False


def check_domain(message: str) -> GuardrailDecision:
    """Evaluate whether a prompt should be short-circuited before calling the LLM."""
    reason, category, pattern = PROMPT_INJECTION_RULE
    if pattern.search(message):
        return GuardrailDecision(
            blocked=True,
            reason=reason,
            category=category,
            reply=REDIRECT_REPLY,
            llm_invoked=False,
        )

    for friendly_cat, friendly_pattern, friendly_reply in FRIENDLY_RULES:
        if friendly_pattern.match(message):
            return GuardrailDecision(
                blocked=False,
                reason="small_talk",
                category=friendly_cat,
                reply=friendly_reply,
                llm_invoked=False,
            )

    if TRAVEL_SIGNALS.search(message):
        return GuardrailDecision(blocked=False, reason="ok", category="travel")

    for reason, category, pattern in OUT_OF_DOMAIN_RULES:
        if pattern.search(message):
            return GuardrailDecision(
                blocked=True,
                reason=reason,
                category=category,
                reply=REDIRECT_REPLY,
                llm_invoked=False,
            )

    return GuardrailDecision(blocked=False, reason="ok", category="travel")
