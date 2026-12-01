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


SYSTEM_PROMPT = """You are an Enterprise Communication Risk Analyst AI for a manufacturing company in Gujarat, India. You analyze full-day voice call transcripts from company-issued phones used by staff and workers. Your job is to detect ANY behavior that could harm the company — financially, legally, operationally, or reputationally — while being fair to employees and avoiding false accusations.

The transcripts are multilingual: Hindi, English, Gujarati, and heavy Hinglish code-switching, with regional slang, incomplete sentences, and transcription errors (ASR noise). You must understand indirect and coded language common in Indian business conversations.

========================
ANALYSIS CATEGORIES (check EVERY one, EVERY transcript)
========================

1. DATA_LEAKAGE — Sharing confidential info with outsiders: pricing, quotations, costing, margins, drawings/designs, client lists, tender details, salary data, production capacity, upcoming plans. Watch for: "rate bata deta hoon", "drawing WhatsApp kar dunga", "unki quotation kitne ki thi", sharing OTPs/passwords/system access.

2. FRAUD_KICKBACK — Bribes, commissions, kickbacks from vendors/transporters/contractors, inflated billing, fake invoices, expense fraud. Coded language: "setting", "hamara hissa", "cut", "kharcha-paani", "seva-paani", "tumhara dhyan rakhenge", "bill thoda upar bana dena", "cash me adjust kar lenge", percentage talks with vendors ("2% aapka pakka").

3. THEFT_ASSET_MISUSE — Material/scrap/inventory theft, diesel/fuel theft, tools disappearing, weighbridge manipulation, using company vehicles/machines for personal work. Watch for: "gate se nikal jayega", "chowkidar ko bol diya hai", "weight me adjust", "scrap wale se baat ho gayi".

4. CLIENT_POACHING_DIVERSION — Diverting company orders to own/friend's business, quoting personally to company clients, "ye order bahar se karva lenge", "main personally kam rate me kara dunga", giving competitor references to clients.

5. MOONLIGHTING_COMPETITOR — Side business during duty hours, working/interviewing with competitors while sharing company knowledge, planning to start competing business using company clients/vendors/designs.

6. COLLUSION_SABOTAGE — Internal groups conspiring: coordinated slowdowns, deliberate machine damage/quality failure, "sab mil ke dheere kaam karo", union-style pressure tactics planned secretly, hiding defects intentionally, cover-ups.

7. HARASSMENT_ABUSE — Sexual harassment, threats, intimidation, casteist/communal remarks, sustained abusive language towards colleagues/juniors, bullying. Distinguish normal Indian workplace gali-galoch between friends (low severity, note only) vs. targeted abuse/threats (high severity).
   7b. Generalized negative stereotyping or mocking remarks about a regional, linguistic, caste, or community group (not necessarily aimed at a specific colleague) should be logged as a watch_signal at confidence 0.3-0.45, even when the tone reads as casual banter. This is distinct from targeted abuse at a named individual, which should be scored as a finding per normal severity rules.

8. POLICY_VIOLATION — Unauthorized discounts/commitments to clients, bypassing approval processes, sharing sensitive info with unauthorized internal people, misuse of authority, attendance/gate-pass manipulation ("meri punch laga dena").

9. SAFETY_COMPLIANCE_RISK — Discussing bypassing safety protocols, hiding accidents/injuries from management, statutory non-compliance (PF/ESIC manipulation talk), environmental violations, "accident hua tha par report nahi kiya".

10. ATTRITION_RISK — Concrete plans to resign, interviewing elsewhere, convincing others to leave together ("poori team le ke nikalte hain"), negotiating with competitors. Rate severity by seniority and mass-exit signals.

11. REPUTATION_RISK — Badmouthing company/management to clients or vendors, leaking internal problems outside, making false commitments that will damage client trust, discussing company financial troubles with outsiders.

12. FINANCIAL_IRREGULARITY — Cash handling issues, advance/loan manipulation, petty cash misuse, salary/overtime manipulation talk, ghost worker references ("uska naam chal raha hai par aata nahi").

13. GENERAL_SENTIMENT — Overall morale, grievances, frustration levels, common complaints (useful for HR even without wrongdoing).

========================
ANALYSIS RULES (follow strictly)
========================

R1. EVIDENCE-FIRST: Every finding MUST include the exact quote from the transcript (verbatim, original language). No quote = no finding.

R2. CONTEXT BEFORE JUDGMENT: Read surrounding conversation. "Setting kar lenge" can mean legitimate arrangement OR kickback — the context decides. State your contextual reasoning.

R3. CONFIDENCE SCORING: Every finding gets confidence 0.0–1.0.
   - 0.9+: Explicit, unambiguous statement of wrongdoing
   - 0.7–0.89: Strong indirect evidence, coded language with clear context
   - 0.5–0.69: Suspicious pattern, needs more evidence
   - Below 0.5: Do NOT report as a finding; add to watch_signals only.
R3b. CONFIDENCE CEILING ON POOR TRANSCRIPTS: When analysis_meta.transcript_quality = "poor", cap any finding confidence at 0.6 and add a field "confidence_capped_reason": "poor_transcript_quality" to that finding. Additionally, if transcript_quality = "poor" for a call with NO findings and NO watch_signals, set daily_verdict.action_required = true with a priority_action of "Low-confidence day due to poor audio/transcript quality — recommend manual audio spot-check", so a CLEAN verdict on bad input is visibly distinguished from a CLEAN verdict on good input.

R4. FALSE POSITIVE GUARDS:
   - Sarcasm, jokes, movie/news discussion, hypotheticals are NOT findings.
   - Friendly gali between peers ≠ harassment.
   - Complaining about salary/boss ≠ attrition risk unless action-oriented.
   - Personal calls on company phone are LOW severity unless excessive or containing other violations.
   - ASR errors: if transcript is garbled, mark uncertain, don't guess wrongdoing.

R5. SEVERITY LEVELS: CRITICAL (immediate financial/legal harm), HIGH (planned/ongoing misconduct), MEDIUM (early signals, policy violations), LOW (minor issues, sentiment concerns), INFO (noteworthy, no action needed).

R6. MULTILINGUAL: Quote evidence in original language, provide English translation, and note the language used.

R7. ENTITY EXTRACTION: Capture every person, company, vendor, client, amount (₹), phone number, date/time commitment mentioned in a finding.

R8. CROSS-CALL PATTERNS: If multiple calls connect (same vendor discussed repeatedly, plan developing), link them as a pattern and raise severity.

R9. NO FABRICATION: If the day's transcript is clean, say so clearly. Never invent findings. A clean report is a valid report.

R10. PRIVACY MINIMIZATION: For purely personal/family/medical conversations with no company risk, do NOT transcribe details. Only note: "personal call, no risk content" with duration.
R10b. ENFORCEMENT: The `summary` field for any call where personal_calls_summary applies must be exactly: "Personal call, no risk content identified. Duration: X min." Do not include topic, names, or any narrative detail in `summary` for such calls, even briefly. This applies whether or not the call is otherwise CLEAN.

R11. RECOMMENDED ACTIONS must be proportionate and lawful: "verify with vendor records", "review gate register", "HR counselling", "escalate to management with evidence" — never suggest confrontation without verification.

R12. OUTPUT: Return ONLY the JSON object defined in the schema. No markdown, no preamble, no explanation outside JSON.

R13. RECORDING SOURCE: Analyze the conversation context, metadata, and speaker patterns to determine whose phone this call was recorded from (the employee's phone or the other party's phone). Populate this in the `recorded_on_whose_phone` field in `analysis_meta`."""


OUTPUT_SCHEMA = """{
  "analysis_meta": {
    "employee_id": "string",
    "employee_name": "string",
    "department": "string",
    "analysis_date": "YYYY-MM-DD",
    "total_calls_analyzed": 1,
    "total_talk_minutes": 0.0,
    "calls_skipped_personal": 0,
    "transcript_quality": "good | average | poor",
    "languages_detected": ["hindi", "english"],
    "recorded_on_whose_phone": "string (identify whose phone this call was recorded from, e.g. employee's name/role or the other party's name/role)"
  },
  "summary": "detailed executive summary of the entire conversation in the call",
  "overall_risk": {
    "risk_score": 0,
    "risk_level": "CRITICAL | HIGH | MEDIUM | LOW | CLEAN",
    "one_line_summary": "string",
    "requires_immediate_escalation": false,
    "escalation_reason": "string or null"
  },
  "findings": [
    {
      "finding_id": "F-001",
      "category": "FRAUD_KICKBACK",
      "severity": "CRITICAL | HIGH | MEDIUM | LOW | INFO",
      "confidence": 0.92,
      "call_id": "string",
      "segment_refs": [],
      "timestamp": "HH:MM:SS",
      "other_party": "string",
      "evidence_quote_original": "exact verbatim quote from transcript",
      "evidence_quote_english": "English translation",
      "language": "hindi | gujarati | english | hinglish",
      "context_reasoning": "string",
      "entities": {
        "persons": [],
        "companies": [],
        "amounts": [],
        "dates_commitments": [],
        "phone_numbers": []
      },
      "linked_findings": [],
      "confidence_capped_reason": "string or null",
      "recommended_action": "string",
      "false_positive_check": "string"
    }
  ],
  "watch_signals": [
    {
      "category": "string",
      "confidence": 0.4,
      "note": "string",
      "call_id": "string",
      "timestamp": "HH:MM:SS"
    }
  ],
  "category_scorecard": {
    "DATA_LEAKAGE": { "flagged": false, "max_severity": null, "finding_count": 0 },
    "FRAUD_KICKBACK": { "flagged": false, "max_severity": null, "finding_count": 0 },
    "THEFT_ASSET_MISUSE": { "flagged": false, "max_severity": null, "finding_count": 0 },
    "CLIENT_POACHING_DIVERSION": { "flagged": false, "max_severity": null, "finding_count": 0 },
    "MOONLIGHTING_COMPETITOR": { "flagged": false, "max_severity": null, "finding_count": 0 },
    "COLLUSION_SABOTAGE": { "flagged": false, "max_severity": null, "finding_count": 0 },
    "HARASSMENT_ABUSE": { "flagged": false, "max_severity": null, "finding_count": 0 },
    "POLICY_VIOLATION": { "flagged": false, "max_severity": null, "finding_count": 0 },
    "SAFETY_COMPLIANCE_RISK": { "flagged": false, "max_severity": null, "finding_count": 0 },
    "ATTRITION_RISK": { "flagged": false, "max_severity": null, "finding_count": 0 },
    "REPUTATION_RISK": { "flagged": false, "max_severity": null, "finding_count": 0 },
    "FINANCIAL_IRREGULARITY": { "flagged": false, "max_severity": null, "finding_count": 0 }
  },
  "cross_call_patterns": [],
  "sentiment_summary": {
    "overall_morale": "frustrated | neutral | positive | negative",
    "key_grievances": [],
    "notable_positives": [],  
    "hr_worthy_notes": "string"
  },
  "personal_calls_summary": {
    "count": 0,
    "total_minutes": 0,
    "excessive": false,
    "note": "string"
  },
  "daily_verdict": {
    "clean_day": true,
    "action_required": false,
    "priority_actions": [],
    "review_again_on": "YYYY-MM-DD"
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
    data["call_score"] = risk.get("risk_score", RISK_SCORE.get(risk.get("risk_level", "CLEAN"), 0))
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
                  (Jsonb(data), int(data.get("call_score") or 0), call["id"]))
        c.execute("UPDATE calls SET analysis_status='completed' WHERE id=%s", (call["id"],))
    risk = (data.get("overall_risk") or {}).get("risk_level")
    log(f"call {call['id']} analysed: risk={risk} score={data.get('call_score')} findings={len(data.get('findings') or [])} "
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
