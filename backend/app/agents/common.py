import json

from app.services.csv_service import to_jsonable


def compact(obj, limit: int = 7000) -> str:
    """Serialize computed results for an LLM prompt, bounded in size.
    Only summaries go to the LLM, never raw dataset rows."""
    text = json.dumps(to_jsonable(obj), separators=(",", ":"), default=str)
    if len(text) <= limit:
        return text
    return text[:limit] + '..."[truncated]"'


def strip_charts(tool_output: dict) -> dict:
    return {k: v for k, v in tool_output.items() if k != "charts"}


def metadata_for_prompt(metadata: dict) -> list[dict]:
    keep = ("name", "kind", "missing", "unique", "min", "max", "mean", "top_values")
    return [{k: c[k] for k in keep if k in c} for c in metadata["columns"]]


GROUNDING_RULES = (
    "Rules: Use ONLY the computed results provided. Quote exact numbers from them. "
    "Never invent metrics, columns, periods or causes. If something could not be computed, "
    "say so in limitations instead of guessing."
)
