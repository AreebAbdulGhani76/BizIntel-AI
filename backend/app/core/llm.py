"""LLM provider integration. All model construction goes through get_llm() so a
different provider can be added here without touching agents."""
import logging
import re
import threading
import time
from typing import TypeVar

from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import HumanMessage, SystemMessage
from pydantic import BaseModel

from app.core.config import get_settings

T = TypeVar("T", bound=BaseModel)
log = logging.getLogger(__name__)

# Free-tier providers enforce tokens-per-minute limits. Cap concurrent LLM calls and
# retry 429s after the wait the provider asks for.
_llm_slots = threading.Semaphore(2)
MAX_RATE_LIMIT_RETRIES = 6

# Models whose daily quota is used up, mapped to the time (epoch seconds) it frees up again.
_exhausted_until: dict[str, float] = {}
_exhausted_lock = threading.Lock()


class LLMConfigurationError(RuntimeError):
    pass


def get_llm(reasoning_effort: str | None = None, model: str | None = None) -> BaseChatModel:
    s = get_settings()
    if s.llm_provider == "groq":
        if not s.groq_api_key:
            raise LLMConfigurationError("GROQ_API_KEY is not set. Add it to backend/.env.")
        from langchain_groq import ChatGroq

        return ChatGroq(
            api_key=s.groq_api_key,
            model=model or s.groq_model,
            temperature=s.llm_temperature,
            max_retries=0,  # rate-limit retries are handled in structured_call
            **({"reasoning_effort": reasoning_effort} if reasoning_effort else {}),
        )
    raise LLMConfigurationError(f"Unsupported LLM_PROVIDER: {s.llm_provider}")


def structured_call(schema: type[T], system: str, user: str) -> T:
    """Call the LLM and parse the response into a Pydantic model."""
    messages = [SystemMessage(content=system), HumanMessage(content=user)]
    reasoning_effort: str | None = None
    result = None
    for attempt in range(MAX_RATE_LIMIT_RETRIES + 1):
        model = _active_model()
        # Strict JSON-schema mode uses constrained decoding, far more reliable than tool calling.
        llm = get_llm(reasoning_effort, model).with_structured_output(schema, method="json_schema", strict=True)
        try:
            with _llm_slots:
                result = llm.invoke(messages)
            break
        except Exception as exc:
            text = str(exc)
            wait = _rate_limit_wait(exc)
            if wait is not None and _is_daily_quota(text) and _mark_exhausted(model, text):
                wait = 0.0  # this model's daily quota is used up; switch to the fallback model now
            elif wait is None and attempt < 2 and any(c in text for c in ("tool_use_failed", "json_validate_failed")):
                wait = 1.0  # model output failed schema validation; retry
                if "max completion tokens" in text and _supports_reasoning_effort(model):
                    # Reasoning models spend output tokens thinking; when the answer got cut off,
                    # think less so the full JSON fits.
                    reasoning_effort = "low"
            if wait is None or attempt == MAX_RATE_LIMIT_RETRIES:
                raise
            log.warning("LLM call failed for %s on %s (%s); retrying in %.1fs", schema.__name__, model, text[:120], wait)
            time.sleep(wait)
    if result is None:
        raise RuntimeError(f"LLM returned no structured output for {schema.__name__}")
    return result


def _active_model() -> str:
    """The primary model, or the fallback while the primary's daily quota is used up."""
    s = get_settings()
    now = time.time()
    with _exhausted_lock:
        for m in (s.groq_model, s.groq_fallback_model):
            if m and _exhausted_until.get(m, 0) <= now:
                return m
    return s.groq_model  # both exhausted: keep the primary and wait out its limit


def _is_daily_quota(text: str) -> bool:
    return "per day" in text or "(TPD)" in text or "(RPD)" in text


def _mark_exhausted(model: str, text: str) -> bool:
    """Record that `model` hit its daily quota. True if another model is available to switch to."""
    s = get_settings()
    until = time.time() + (_retry_after_seconds(text) or 3600.0)
    with _exhausted_lock:
        _exhausted_until[model] = until
    switched = _active_model() != model
    if switched:
        log.warning("Daily LLM quota reached for %s; using %s until it frees up", model, _active_model())
    return switched


def _supports_reasoning_effort(model: str) -> bool:
    return get_settings().llm_provider == "groq" and "gpt-oss" in model


def _retry_after_seconds(text: str) -> float | None:
    """Parse Groq's 'try again in 1h2m3.4s' hint."""
    m = re.search(r"try again in (?:(\d+)h)?(?:(\d+)m)?(?:([\d.]+)s)?", text)
    if not m or not any(m.groups()):
        return None
    h, mi, sec = m.groups()
    return int(h or 0) * 3600 + int(mi or 0) * 60 + float(sec or 0)


def _rate_limit_wait(exc: Exception) -> float | None:
    """Seconds to wait if exc is a rate-limit (HTTP 429) error, else None."""
    status = getattr(exc, "status_code", None) or getattr(getattr(exc, "response", None), "status_code", None)
    text = str(exc)
    if status != 429 and "rate_limit" not in text and "429" not in text:
        return None
    seconds = _retry_after_seconds(text)
    return min((seconds if seconds is not None else 15.0) + 1.0, 90.0)
