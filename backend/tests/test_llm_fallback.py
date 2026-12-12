"""structured_call switches to the fallback model when the primary model's daily quota is used up."""
import pytest
from pydantic import BaseModel

from app.core import llm


class Out(BaseModel):
    answer: str


class RateLimited(Exception):
    status_code = 429


TPD_ERROR = (
    "Error code: 429 - Rate limit reached for model `openai/gpt-oss-120b` on tokens per day (TPD): "
    "Limit 200000, Used 199000, Requested 2400. Please try again in 7m12.5s."
)


class FakeLLM:
    def __init__(self, model: str, calls: list[str]):
        self.model, self.calls = model, calls

    def with_structured_output(self, *a, **k):
        return self

    def invoke(self, _messages):
        self.calls.append(self.model)
        if self.model == "primary":
            raise RateLimited(TPD_ERROR)
        return Out(answer=f"from {self.model}")


@pytest.fixture
def fake(monkeypatch):
    calls: list[str] = []
    settings = llm.get_settings().model_copy(update={"groq_model": "primary", "groq_fallback_model": "backup"})
    monkeypatch.setattr(llm, "get_settings", lambda: settings)
    monkeypatch.setattr(llm, "get_llm", lambda reasoning_effort=None, model=None: FakeLLM(model, calls))
    monkeypatch.setattr(llm.time, "sleep", lambda s: None)
    monkeypatch.setattr(llm, "_exhausted_until", {})
    return calls, settings


def test_switches_to_fallback_and_stays_there(fake):
    calls, _ = fake
    assert llm.structured_call(Out, "s", "u").answer == "from backup"
    assert calls == ["primary", "backup"]
    # The next call goes straight to the fallback while the primary's quota is used up.
    assert llm.structured_call(Out, "s", "u").answer == "from backup"
    assert calls[-1] == "backup" and calls.count("primary") == 1


def test_primary_used_again_after_quota_frees(fake, monkeypatch):
    calls, _ = fake
    llm.structured_call(Out, "s", "u")
    monkeypatch.setattr(llm, "_exhausted_until", {"primary": 0.0})
    assert llm._active_model() == "primary"


def test_no_fallback_configured_raises_after_retries(fake):
    calls, settings = fake
    settings.groq_fallback_model = ""
    with pytest.raises(RateLimited):
        llm.structured_call(Out, "s", "u")
    assert set(calls) == {"primary"}


def test_parses_hours_minutes_seconds():
    assert llm._retry_after_seconds("Please try again in 1h2m3.5s.") == 3723.5
    assert llm._retry_after_seconds("Please try again in 24.6s.") == 24.6
    assert llm._retry_after_seconds("no hint") is None
