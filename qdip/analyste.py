"""L'analyste : Claude lit les dossiers techniques, cherche les fondamentaux sur le web et écrit le rapport « top »."""
import json
import os
import re
from pathlib import Path

import anthropic

MODEL = os.environ.get("BASTION_MODEL", "claude-opus-5-5")
EFFORT = os.environ.get("BASTION_EFFORT", "high")
ROOT = Path(__file__).resolve().parent.parent
SYSTEM = (ROOT / "prompts" / "strategie.md").read_text("utf-8") + "\n\n" + (ROOT / "prompts" / "machine.md").read_text("utf-8")
TOOLS = [
    {"type": "web_search_20260318", "name": "web_search", "max_uses": int(os.environ.get("BASTION_MAX_SEARCH", "100"))},
    {"type": "web_fetch_20260318", "name": "web_fetch", "max_uses": 20},
]
FALLBACK_BETA = "server-side-fallback-2026-07-01"


def _stream(client, messages, fallbacks=True):
    kw = dict(model=MODEL, max_tokens=64000, system=[{"type": "text", "text": SYSTEM, "cache_control": {"type": "ephemeral"}}],
              messages=messages, tools=TOOLS, output_config={"effort": EFFORT})
    if fallbacks:
        kw.update(betas=[FALLBACK_BETA], fallbacks="default")
    with client.beta.messages.stream(**kw) as s:
        return s.get_final_message()


def top(payload, log=print):
    """Renvoie (rapport_markdown, listes_json, usage)."""
    client = anthropic.Anthropic()
    messages = [{"role": "user", "content": "top\n\nDonnées du jour (JSON) :\n" + json.dumps(payload, ensure_ascii=False)}]
    fallbacks, parts, usage = True, [], {"input": 0, "output": 0, "recherches": 0}
    for _ in range(8):  # pause_turn : on relance avec la réponse partielle jusqu'à la fin
        try:
            msg = _stream(client, messages, fallbacks)
        except anthropic.BadRequestError as e:
            if fallbacks and "fallback" in str(e).lower():
                fallbacks = False
                continue
            raise
        u = msg.usage
        usage["input"] += (u.input_tokens or 0) + (getattr(u, "cache_read_input_tokens", 0) or 0)
        usage["output"] += u.output_tokens or 0
        stu = getattr(u, "server_tool_use", None)
        usage["recherches"] += getattr(stu, "web_search_requests", 0) or 0 if stu else 0
        parts += [b.text for b in msg.content if b.type == "text"]
        if msg.stop_reason == "refusal":
            raise RuntimeError("Claude a refusé la demande")
        if msg.stop_reason != "pause_turn":
            break
        messages.append({"role": "assistant", "content": msg.content})
    text = "".join(parts).strip()
    listes = {}
    m = list(re.finditer(r"```json\s*(\{.*?\})\s*```", text, re.S))
    if m:
        try:
            listes = json.loads(m[-1].group(1))
        except json.JSONDecodeError:
            log("bloc JSON final illisible")
        text = text[:m[-1].start()].rstrip()
    return text, listes, usage
