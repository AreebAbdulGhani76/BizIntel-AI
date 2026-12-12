"""Business Strategist agent: turns reviewed analyst findings into strategy."""
from app.agents.common import GROUNDING_RULES, compact
from app.core.llm import structured_call
from app.schemas.agents import StrategyOutput

SYSTEM = (
    "You are the Business Strategist agent. Using ONLY the reviewed analyst findings, identify business "
    "opportunities, risks, and practical recommendations. Every recommendation must list the exact titles of "
    "the analyst findings that support it in supporting_findings. " + GROUNDING_RULES
)


def run_strategist(objective: str, brief: str | None, results: dict) -> dict:
    findings = {a: r["findings"] for a, r in results.items()}
    user = (
        f"User objective: {objective}\nSupervisor brief: {brief or 'Provide strategic recommendations.'}\n"
        f"Reviewed analyst findings: {compact(findings, 7000)}\n"
        "Give 2-4 opportunities, 2-4 risks and 3-5 recommendations."
    )
    out = structured_call(StrategyOutput, SYSTEM, user)
    valid_titles = {f["title"] for r in results.values() for f in r["findings"]["findings"]}
    data = out.model_dump()
    for rec in data["recommendations"]:
        rec["linked_findings_verified"] = [t for t in rec["supporting_findings"] if t in valid_titles]
    return data
