# REST endpoints (/agent/request, /agent/status, /agent/career-coach)

import logging
import uuid
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.db.mongo import get_latest_result, get_ranked_candidate_count, upsert_trace
from app.db.redis_client import get_status as get_cached_status, set_status
from app.kafka.producer import publish_event
from fastapi import Query

from app.metrics import approval_rate_summary, match_quality_summary
from app.skill_services.career_coach_service import run_career_coach

logger = logging.getLogger(__name__)

router = APIRouter()

class AgentRequest(BaseModel):
    actor_id: str
    job: dict
    # Backward compatible: old clients send a single resume in `resume_text`.
    resume_text: str | None = None
    # New: batch mode for all applicants for a job.
    # Each item should minimally include `resume_text` and may include identifiers like `candidate_id`.
    candidates: list[dict] | None = None


class ApprovalRequest(BaseModel):
    action: str  # "approve" | "edit" | "reject"
    edited_draft: str | None = None
    candidate_id: str | None = None


@router.post("/request")
async def request_agent(body: AgentRequest) -> dict:
    trace_id = str(uuid.uuid4())
    await upsert_trace(trace_id=trace_id, actor_id=body.actor_id, status="queued", job=body.job)
    await set_status(trace_id, "queued")

    payload: dict = {
        "actor_id": body.actor_id,
        "job": body.job,
    }
    if body.candidates is not None:
        payload["candidates"] = body.candidates
    else:
        payload["resume_text"] = body.resume_text or ""

    await publish_event(
        "ai.requests",
        {
            "event_type": "ai.requested",
            "trace_id": trace_id,
            "actor_id": body.actor_id,
            "entity": {
                "entity_type": "ai_task",
                "entity_id": trace_id,
            },
            "payload": payload,
            "idempotency_key": trace_id,
        },
    )

    logger.info(
        "Agent request published trace_id=%s actor_id=%s", trace_id, body.actor_id
    )

    return {
        "trace_id": trace_id,
        "status": "queued",
        "message": "Connect to /ws/{trace_id} for real-time updates",
    }


@router.post("/approve/{trace_id}")
async def approve_outreach(trace_id: str, body: ApprovalRequest) -> dict:
    if body.action not in ("approve", "edit", "reject"):
        raise HTTPException(
            status_code=400,
            detail="action must be one of: approve, edit, reject",
        )

    expected = await get_ranked_candidate_count(trace_id)
    if expected > 0:
        if not (body.candidate_id or "").strip():
            raise HTTPException(
                status_code=400,
                detail="candidate_id is required for batch traces (multi-candidate workflows)",
            )

    await publish_event(
        "ai.results",
        {
            "event_type": "ai.approval.recorded",
            "trace_id": trace_id,
            "actor_id": "recruiter",
            "entity": {
                "entity_type": "ai_task",
                "entity_id": trace_id,
            },
            "payload": {
                "action": body.action,
                "edited_draft": body.edited_draft,
                "candidate_id": (body.candidate_id or "").strip() or None,
            },
            "idempotency_key": str(uuid.uuid4()),
        },
    )

    logger.info(
        "Approval recorded trace_id=%s action=%s candidate_id=%s",
        trace_id,
        body.action,
        (body.candidate_id or "").strip(),
    )

    return {
        "trace_id": trace_id,
        "action": body.action,
        "candidate_id": (body.candidate_id or "").strip() or None,
        "status": "recorded",
    }


@router.get("/status/{trace_id}")
async def get_status(trace_id: str) -> dict:
    cached = await get_cached_status(trace_id)
    latest = await get_latest_result(trace_id)
    if cached is None and latest is None:
        raise HTTPException(status_code=404, detail="Unknown trace_id")
    return {
        "trace_id": trace_id,
        "status": (cached or {}).get("status") or (latest or {}).get("trace", {}).get("status"),
        "cache": cached,
        "trace": (latest or {}).get("trace"),
    }

@router.get("/result/{trace_id}")
async def get_result(trace_id: str) -> dict:
    latest = await get_latest_result(trace_id)
    if latest is None:
        raise HTTPException(status_code=404, detail="No result found for this trace_id")
    return latest


@router.get("/metrics/approval-rate")
async def get_approval_rate() -> dict:
    return await approval_rate_summary()


@router.get("/metrics/match-quality")
async def get_match_quality(
    window_days: int = Query(default=7, ge=1, le=365),
    sample_limit: int = Query(default=20, ge=0, le=200),
) -> dict:
    return await match_quality_summary(window_days=window_days, sample_limit=sample_limit)


# ---------------------------------------------------------------------------
# Career Coach  –  synchronous LLM call, no Kafka workflow
# ---------------------------------------------------------------------------

class CareerCoachMember(BaseModel):
    headline: Optional[str] = ""
    about: Optional[str] = ""
    skills: Optional[str] = ""
    resume_text: Optional[str] = ""


class CareerCoachRequest(BaseModel):
    job: dict
    member: CareerCoachMember


# ---------------------------------------------------------------------------
# Copilot Chat  –  general-purpose conversational LLM endpoint
# ---------------------------------------------------------------------------

class ChatMessage(BaseModel):
    role: str          # "user" | "agent"
    text: str


class CopilotChatRequest(BaseModel):
    prompt: str
    history: list[ChatMessage] = []
    context: Optional[dict] = None   # optional recruiter/job context


COPILOT_SYSTEM_PROMPT = (
    "You are a LinkedIn Copilot AI assistant embedded in a recruiter/member portal. "
    "You help with: drafting personalised outreach messages, summarising candidate profiles, "
    "writing job descriptions, improving LinkedIn headlines and bullets, suggesting interview "
    "questions, and answering career/recruiting questions. "
    "Be concise, professional, and actionable. "
    "When asked to draft text, output it directly — no meta-commentary."
)


@router.post("/chat")
async def copilot_chat(body: CopilotChatRequest) -> dict:
    """
    General-purpose conversational copilot.
    Accepts prompt + optional message history and returns a reply.
    """
    from app.skill_services.career_coach_service import _llm_client  # reuse same client helper

    client, model = _llm_client()

    messages = [{"role": "system", "content": COPILOT_SYSTEM_PROMPT}]

    # Inject optional context (e.g. job title, recruiter name)
    if body.context:
        ctx_lines = "\n".join(f"{k}: {v}" for k, v in body.context.items() if v)
        if ctx_lines:
            messages.append({
                "role": "system",
                "content": f"Current context:\n{ctx_lines}",
            })

    # Replay conversation history so the LLM has memory
    for msg in body.history[-10:]:   # cap at last 10 turns
        role = "assistant" if msg.role == "agent" else "user"
        messages.append({"role": role, "content": msg.text})

    messages.append({"role": "user", "content": body.prompt})

    try:
        resp = await client.chat.completions.create(
            model=model,
            messages=messages,
            temperature=0.6,
            max_tokens=600,
        )
        reply = (resp.choices[0].message.content or "").strip()
        return {"reply": reply}
    except Exception as exc:
        logger.error("Copilot chat error: %s", exc)
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post("/career-coach")
async def career_coach(body: CareerCoachRequest) -> dict:
    """
    Synchronous career-coaching endpoint for the member Profile page.
    Calls the configured LLM directly (no Kafka) and returns headline,
    bullet, and About suggestions tailored to the target job.
    """
    try:
        result = await run_career_coach(
            job=body.job,
            member=body.member.model_dump(),
        )
        return {"status": "success", "data": result}
    except Exception as exc:
        logger.error("Career coach endpoint error: %s", exc)
        raise HTTPException(status_code=500, detail=str(exc)) from exc