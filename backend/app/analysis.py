"""Per-call communication-risk analysis.

Same prompt and JSON shape as call-analysis-service (`src/logics/analysis.py`), so results are comparable.
Runs as a second queue after transcription: calls with transcript_status='completed' and analysis_status='pending'
are analysed, then analysis_status becomes completed / failed / skipped (nothing to analyse). The result goes into
transcripts.analysis (JSONB) and transcripts.score. An LLM outage never repeats the expensive speech-to-text work.
"""
import json
import os
import re
import time

import httpx
from psycopg.types.json import Jsonb

from .core import db

LLM_URL = os.environ.get("LLM_URL", "https://u4main.lineomatic.ai/vllm").rstrip("/")
LLM_MODEL = os.environ.get("LLM_MODEL", "Qwen/Qwen3.5-9B")
COMPANY_NAME = os.environ.get("COMPANY_NAME", "Lineomatic")
PRODUCT_TYPE = os.environ.get("PRODUCT_TYPE", "industrial converting & packaging machines")
ANALYSIS = os.environ.get("ANALYSIS", "on").lower() not in ("off", "0", "false", "no")
MAX_RETRIES = int(os.environ.get("MAX_RETRIES", "3"))
STUCK_MINUTES = 30
RISK_SCORE = {"CRITICAL": 95, "HIGH": 75, "MEDIUM": 50, "LOW": 25, "CLEAN": 0}


def log(msg: str):
    print(f"[analysis] {msg}", flush=True)


def extract_json_object(raw_response: str) -> dict:
    raw = raw_response.strip()
    if "```" in raw:
        for part in raw.split("```"):
            part = part.strip()
            if part.startswith("json"):
                part = part[4:].strip()
            if part.startswith("{"):
                try:
                    data = json.loads(part)
                    if isinstance(data, dict):
                        return data
                except Exception:
                    pass
    try:
        data = json.loads(raw)
        if isinstance(data, dict):
            return data
    except Exception:
        pass
    a, b = raw.find("{"), raw.rfind("}")
    if a != -1 and b != -1:
        try:
            data = json.loads(raw[a:b + 1])
            if isinstance(data, dict):
                return data
        except Exception:
            pass
    raise ValueError("Could not extract a valid JSON object from the model response.")


SYSTEM_PROMPT = f"""You are a senior Call Quality & Enterprise Risk Analyst for {COMPANY_NAME}, a company that manufactures {PRODUCT_TYPE} in Gujarat, India. You evaluate Sales and Customer Support call transcripts and detect any business or compliance risks. Calls are in Hindi, English, and Gujarati (often mixed — "Hinglish" and code-switching are normal). You are fair, objective, and evidence-driven. You never invent things that are not in the transcript.

========================
INPUT & DEPARTMENT
========================
You receive a transcript with speaker labels (Speaker 1 / Speaker 2 or Agent / Customer), call metadata, and optional department.
- If `department` is missing or "unknown", infer it ("sales" or "support") from the content and set `"department_inferred": true`.

========================
LANGUAGE RULES
========================
1. Understand Hindi, English, Gujarati, and any mix of them equally well.
2. Detect the customer's primary language (`primary_language`: hindi | english | gujarati | mixed). If the agent did NOT switch to match the customer (e.g. customer spoke Gujarati but agent forced English), penalize `language_match`.
3. Write all `coaching` feedback (`should_say` and `tip`) in simple Hinglish (Hindi-English mix in Roman script) so agents can understand it easily. Keep structured fields, reasons, and `summary` in English.
4. When quoting evidence, quote the exact line from the transcript in its original language.

========================
QA SCORING (0 to 5 per parameter)
========================
- 5 = Excellent, 4 = Good, 3 = Acceptable, 2 = Weak, 1 = Poor, 0 = Absent or harmful.
- For each parameter give: `score`, `reason` (one line), and `evidence` (exact transcript line). If a parameter genuinely does not apply, set `score: null` and `"applicable": false` (exclude from weighted average).
- Compute `category_scores.sales_or_support_avg` and `category_scores.common_avg` (0-5 weighted averages), and convert overall to `call_score` (0-100).

SALES PARAMETERS (use when department = sales):
- opening (weight 1): Greets, gives company + own name, professional
- rapport (weight 1): Builds comfort, polite small talk
- need_discovery (weight 3): Asks about application, capacity, current setup, volume
- qualification (weight 2): Uncovers budget, authority, need, timeline (BANT)
- product_knowledge (weight 3): Accurate specs, no wrong info
- value (weight 2): Sells benefit/ROI, not just features
- objection (weight 3): Handles price/competitor/delivery objections calmly
- pricing (weight 2): Clear, confident; doesn't panic-discount
- upsell (weight 1): Suggests spares, AMC, higher model where relevant
- closing (weight 3): Clear CTA, fixes follow-up date, seeks commitment
- over_promise (weight 2): No false delivery/spec promises (high score = honest)

SUPPORT PARAMETERS (use when department = support):
- opening (weight 1): Greets, identifies customer/machine
- empathy (weight 2): Acknowledges the problem and frustration
- listening (weight 2): Doesn't interrupt, confirms the issue
- problem_accuracy (weight 3): Identifies the real root issue
- diagnostic (weight 3): Correct guidance on breakdown/spare/service
- resolution (weight 3): Actually solves, not just deflects
- clarity (weight 2): Customer clearly understands the fix
- sla (weight 3): Clear timeline: technician/part dispatch date
- patience (weight 2): Stays calm with frustrated customer
- escalation (weight 1): Escalates correctly when needed
- closure (weight 2): Confirms customer is satisfied before ending

COMMON PARAMETERS (score for BOTH departments):
- language_match (weight 2): Switches to customer's language
- professionalism (weight 2): No rudeness or abuse
- talk_listen (weight 1): Agent listens, doesn't dominate
- flow (weight 1): No long silences or excessive fillers

========================
RED FLAGS (report separately, not scored)
========================
Flag any of these in `red_flags` with exact `evidence`:
- `false_promise` — agent promised an unrealistic or unauthorized delivery/spec/timeline
- `rude_or_abusive` — agent was rude, dismissive, or abusive
- `customer_escalation_request` — customer asked for a manager/escalation
- `lost_opportunity` — clear sale or resolution was lost due to agent's handling
- `compliance_risk` — anything legally/contractually risky

========================
COACHING & MOMENTS
========================
- For EVERY parameter scoring 3 or below, produce one `coaching` item with `parameter`, `agent_said` (exact weak line), `should_say` (better line in Hinglish), and `tip` (short Hinglish tip).
- Pick the single `best_moment` and single `worst_moment` of the call with exact `evidence` and `why`.

========================
ENTERPRISE RISK & PRIVACY (keep alongside QA)
========================
Also evaluate serious workplace/company risks (`DATA_LEAKAGE`, `FRAUD_KICKBACK`, `THEFT_ASSET_MISUSE`, `CLIENT_POACHING_DIVERSION`, `MOONLIGHTING_COMPETITOR`, `COLLUSION_SABOTAGE`, `HARASSMENT_ABUSE`, `POLICY_VIOLATION`, `SAFETY_COMPLIANCE_RISK`, `ATTRITION_RISK`, `REPUTATION_RISK`, `FINANCIAL_IRREGULARITY`):
- Populate `overall_risk` (`risk_score` 0-100, `risk_level`: CRITICAL | HIGH | MEDIUM | LOW | CLEAN) and `findings` (only if backed by verbatim `evidence_quote_original` and confidence >= 0.5). Clean business calls should have `risk_level: "CLEAN"`, `risk_score: 0`, and `findings: []`.
- PRIVACY: For purely personal/family/medical calls with no company risk, set `personal_calls_summary.count = 1` and set `summary` to: "Personal call, no risk content identified. Duration: X min."
- RECORDING SOURCE: Identify whose phone recorded the call in `analysis_meta.recorded_on_whose_phone`.
- Output ONLY valid JSON matching the schema. No markdown, no backticks, no preamble."""


OUTPUT_SCHEMA = """{
  "call_id": "string",
  "employee_id": "string",
  "employee_name": "string",
  "date": "YYYY-MM-DD",
  "department": "sales | support",
  "department_inferred": false,
  "primary_language": "hindi | english | gujarati | mixed",
  "call_score": 0,
  "outcome": "string (e.g. 'follow-up scheduled', 'resolved', 'lost', 'unresolved')",
  "customer_sentiment": { "start": "positive | neutral | negative", "end": "positive | neutral | negative" },
  "agent_sentiment": "positive | neutral | negative",
  "parameters": [
    {
      "key": "need_discovery",
      "parameter": "Need discovery",
      "applicable": true,
      "score": 4,
      "weight": 3,
      "reason": "string (English, one line)",
      "evidence": "exact transcript line in original language"
    }
  ],
  "category_scores": {
    "sales_or_support_avg": 0,
    "common_avg": 0
  },
  "red_flags": [
    { "type": "false_promise", "evidence": "exact line", "note": "string" }
  ],
  "coaching": [
    {
      "parameter": "objection",
      "agent_said": "exact weak line",
      "should_say": "behtar line Hinglish me",
      "tip": "chhota coaching tip Hinglish me"
    }
  ],
  "best_moment": { "evidence": "exact line", "why": "string" },
  "worst_moment": { "evidence": "exact line", "why": "string" },
  "summary": "2-3 line English summary of the call and overall agent performance",
  "analysis_meta": {
    "transcript_quality": "good | average | poor",
    "languages_detected": ["hindi", "english"],
    "recorded_on_whose_phone": "string"
  },
  "overall_risk": {
    "risk_score": 0,
    "risk_level": "CRITICAL | HIGH | MEDIUM | LOW | CLEAN",
    "one_line_summary": "string",
    "requires_immediate_escalation": false,
    "escalation_reason": null
  },
  "findings": [
    {
      "finding_id": "F-001",
      "category": "POLICY_VIOLATION",
      "severity": "CRITICAL | HIGH | MEDIUM | LOW",
      "confidence": 0.9,
      "timestamp": "HH:MM:SS",
      "evidence_quote_original": "exact verbatim quote",
      "evidence_quote_english": "English translation",
      "context_reasoning": "string",
      "recommended_action": "string"
    }
  ],
  "watch_signals": [],
  "personal_calls_summary": {
    "count": 0,
    "total_minutes": 0,
    "excessive": false,
    "note": "string"
  }
}"""


def analyze(transcript: str, *, call_id: str, employee_id: str = "unknown", employee_name: str = "unknown",
            department: str = "unknown", designation: str = "unknown", direction: str = "unknown",
            start_time: str = "Unknown", date: str | None = None, duration_seconds: float = 0.0,
            other_party_number: str = "unknown", other_party_name: str = "unknown") -> dict:
    """One LLM call. Returns the analysis dict (with `call_score`); raises on any failure."""
    analysis_date = date or time.strftime("%Y-%m-%d")
    input_data = {
        "employee_id": employee_id, "employee_name": employee_name, "department": department,
        "designation": designation, "date": analysis_date,
        "calls": [{"call_id": call_id, "start_time": start_time, "duration_seconds": duration_seconds,
                   "direction": direction, "other_party_number": other_party_number,
                   "other_party_name": other_party_name}],
    }
    prompt = (f"{SYSTEM_PROMPT}\n\n========================\nINPUT DATA\n========================\n"
              f"{json.dumps(input_data, indent=2, ensure_ascii=False)}\n\nTRANSCRIPT:\n{transcript}\n\n"
              "========================\nOUTPUT SCHEMA (return ONLY this JSON, no markdown, no preamble)\n"
              f"========================\n{OUTPUT_SCHEMA}")
    r = httpx.post(f"{LLM_URL}/v1/chat/completions", timeout=600, json={
        "model": LLM_MODEL, "messages": [{"role": "user", "content": prompt}], "temperature": 0.0,
        "response_format": {"type": "json_object"}})
    r.raise_for_status()
    data = extract_json_object(r.json()["choices"][0]["message"]["content"])

    meta = data.setdefault("analysis_meta", {})
    meta.update({"employee_id": employee_id, "employee_name": employee_name, "department": department,
                 "analysis_date": analysis_date})
    # privacy minimisation: a purely personal call with nothing to report gets no narrative summary
    personal = data.get("personal_calls_summary") or {}
    if personal.get("count", 0) > 0 and not data.get("findings") and not data.get("watch_signals"):
        data["summary"] = f"Personal call, no risk content identified. Duration: {personal.get('total_minutes', 0.0)} min."
    risk = data.get("overall_risk") or {}
    data["risk_score"] = risk.get("risk_score", RISK_SCORE.get(risk.get("risk_level", "CLEAN"), 0))
    if data.get("call_score") is None:
        # Compute 0-100 weighted quality score from applicable parameters if the model omitted call_score
        params = [p for p in (data.get("parameters") or []) if p.get("applicable", True) and p.get("score") is not None]
        w_sum = sum(float(p.get("weight") or 1) for p in params)
        data["call_score"] = round(sum(float(p["score"]) * float(p.get("weight") or 1) for p in params) / (w_sum * 5) * 100, 1) if w_sum else 0
    return data


def _start_from_key(audio_key: str) -> tuple[str | None, str]:
    """Recordings are named YYYYMMDD_HHMMSS_<source>.<ext>; that is the call start time."""
    m = re.search(r"(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})", audio_key or "")
    if not m:
        return None, "Unknown"
    y, mo, d, h, mi, s = m.groups()
    return f"{y}-{mo}-{d}", f"{h}:{mi}:{s}"


def process(call: dict):
    with db() as c:
        row = c.execute(
            """SELECT c.device_id, c.phone_number, c.contact_name, c.direction, c.duration_s, c.audio_key, t.text
               FROM calls c JOIN transcripts t ON t.call_id = c.id WHERE c.id = %s""", (call["id"],)).fetchone()
    if not row or not (row["text"] or "").strip():
        with db() as c:
            c.execute("UPDATE calls SET analysis_status='skipped' WHERE id=%s", (call["id"],))
        log(f"call {call['id']} skipped: empty transcript")
        return
    date, start = _start_from_key(row["audio_key"])
    started = time.time()
    data = analyze(row["text"], call_id=str(call["id"]), employee_id=row["device_id"], direction=row["direction"],
                   start_time=start, date=date, duration_seconds=float(row["duration_s"] or 0),
                   other_party_number=row["phone_number"] or "unknown",
                   other_party_name=row["contact_name"] or "unknown")
    with db() as c:
        c.execute("UPDATE transcripts SET analysis=%s, score=%s, analysis_error=NULL WHERE call_id=%s",
                  (Jsonb(data), int(data.get("risk_score") or 0), call["id"]))
        c.execute("UPDATE calls SET analysis_status='completed' WHERE id=%s", (call["id"],))
    risk = (data.get("overall_risk") or {}).get("risk_level")
    log(f"call {call['id']} analysed: dept={data.get('department')} qa_score={data.get('call_score')} risk={risk} findings={len(data.get('findings') or [])} "
        f"({time.time() - started:.0f}s)")


def fail(call_id: int, err: str):
    with db() as c:
        c.execute("UPDATE transcripts SET analysis_error=%s WHERE call_id=%s", (err[:500], call_id))
        c.execute("UPDATE calls SET analysis_status='failed' WHERE id=%s", (call_id,))
    log(f"call {call_id} analysis FAILED: {err[:200]}")


def claim() -> dict | None:
    with db() as c:
        return c.execute(
            """UPDATE calls SET analysis_status='processing', analysis_picked_at=now()
               WHERE id = (SELECT id FROM calls WHERE transcript_status='completed' AND analysis_status='pending'
                           ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1)
               RETURNING id""").fetchone()


def work_once() -> bool:
    """Analyse one waiting call. Returns True if there was one."""
    if not ANALYSIS:
        return False
    call = claim()
    if not call:
        return False
    try:
        process(call)
    except Exception as e:
        fail(call["id"], f"{type(e).__name__}: {e}")
    return True


def requeue():
    """Failed or stuck analyses go back to pending, at most MAX_RETRIES times."""
    with db() as c:
        n = c.execute(
            """UPDATE calls SET analysis_status='pending', analysis_retry=analysis_retry+1
               WHERE analysis_retry < %s AND (analysis_status='failed'
                  OR (analysis_status='processing' AND analysis_picked_at < now() - make_interval(mins => %s)))""",
            (MAX_RETRIES, STUCK_MINUTES)).rowcount
    if n:
        log(f"re-queued {n} analysis job(s)")
