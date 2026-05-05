"""
Synchronous career-coaching endpoint.

Accepts a job description + member profile/resume text and returns:
  - headlineSuggestion  : rewritten LinkedIn headline targeting the role
  - bulletSuggestions   : list of {text, rationale} resume bullets
  - aboutSuggestion     : rewritten "About" summary paragraph
  - rationale           : brief explanation of the changes
"""
from __future__ import annotations

import json
import logging

from openai import AsyncOpenAI

from app.config import settings

logger = logging.getLogger(__name__)


def _llm_client() -> tuple[AsyncOpenAI, str]:
    if settings.openrouter_api_key and settings.openrouter_model:
        return (
            AsyncOpenAI(
                api_key=settings.openrouter_api_key,
                base_url=settings.openrouter_base_url,
            ),
            settings.openrouter_model,
        )
    return (
        AsyncOpenAI(api_key=settings.groq_api_key, base_url=settings.groq_base_url),
        settings.groq_model,
    )


SYSTEM_PROMPT = """You are an expert career coach and LinkedIn profile writer.
Given a target job posting and a member's current profile/resume, you rewrite their
LinkedIn headline, "About" section, and produce 4-6 strong resume bullet points
tailored specifically to the job requirements.

Rules:
- Ground every suggestion in facts from the resume — never invent experience.
- Each bullet must start with a strong action verb and include a measurable result
  where possible (quantify with numbers or outcomes from the resume).
- The headline must be ≤ 220 characters.
- Return ONLY valid JSON in the schema below. No markdown fences, no extra text.

Response schema:
{
  "headlineSuggestion": "<string>",
  "aboutSuggestion": "<string, 3-5 sentences>",
  "bulletSuggestions": [
    {"text": "<bullet>", "rationale": "<why this bullet fits the job>"},
    ...
  ],
  "rationale": "<2-3 sentences explaining the overall strategy>"
}"""


def _build_prompt(job: dict, member: dict) -> str:
    job_str = (
        f"Title: {job.get('title', '')}\n"
        f"Company: {job.get('company', '')}\n"
        f"Location: {job.get('location', '')}\n"
        f"Industry: {job.get('industry', '')}\n"
        f"Type: {job.get('type', '')}\n"
        f"Description:\n{job.get('description', '')}"
    )
    member_str = (
        f"Current headline: {member.get('headline', '')}\n"
        f"About: {member.get('about', '')}\n"
        f"Skills: {member.get('skills', '')}\n"
        f"Resume text:\n{member.get('resume_text', '')}"
    )
    return (
        f"TARGET JOB:\n{job_str}\n\n"
        f"MEMBER PROFILE / RESUME:\n{member_str}"
    )


async def run_career_coach(job: dict, member: dict) -> dict:
    """Call the LLM synchronously and return the career coaching payload."""
    client, model = _llm_client()
    prompt = _build_prompt(job, member)

    try:
        resp = await client.chat.completions.create(
            model=model,
            messages=[
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": prompt},
            ],
            temperature=0.4,
            max_tokens=1200,
        )
        raw = (resp.choices[0].message.content or "").strip()
        # Strip any accidental markdown fences
        if raw.startswith("```"):
            raw = raw.split("```")[1]
            if raw.startswith("json"):
                raw = raw[4:]
        result = json.loads(raw)
        return result
    except json.JSONDecodeError as e:
        logger.warning("Career coach LLM returned non-JSON: %s", e)
        # Return a structured fallback so the frontend always gets valid shape
        return {
            "headlineSuggestion": member.get("headline", ""),
            "aboutSuggestion": member.get("about", ""),
            "bulletSuggestions": [],
            "rationale": "Could not parse LLM response. Try again or check your API key.",
        }
    except Exception as e:
        logger.error("Career coach LLM call failed: %s", e)
        raise
