"""Fetch LLM/agent papers by initial submission date, preserving older records."""
import argparse
import json
import re
import subprocess
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlencode
from xml.etree import ElementTree as ET

from update_papers import API, USER_AGENT, clean

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "dist/data/llm"
START = date(2026, 9, 1)
QUERY = '(ti:LLM OR ti:LLMs OR ti:"language model" OR ti:"language models" OR ti:agent OR ti:agents OR ti:agentic OR ti:"retrieval augmented generation" OR ti:"large reasoning model" OR ti:"large reasoning models" OR ti:MLLM OR ti:MLLMs)'
ATOM = "{http://www.w3.org/2005/Atom}"
SEARCH = "{http://a9.com/-/spec/opensearch/1.1/}"


def fetch(first, last, cache=None):
    query = f"{QUERY} AND submittedDate:[{first:%Y%m%d}0000 TO {last:%Y%m%d}2359]"
    start = 0
    while True:
        url = API + "?" + urlencode(dict(search_query=query, sortBy="submittedDate",
                                         sortOrder="descending", start=start, max_results=1000))
        path = cache / f"{first}-{last}-{start}.xml" if cache else None
        if path and path.exists():
            root = ET.fromstring(path.read_bytes())
        else:
            for attempt in range(4):
                time.sleep(3.2 * 2**attempt)
                try:
                    raw = subprocess.check_output(["curl", "-fsSL", "--max-time", "90",
                                                   "-A", USER_AGENT, url])
                    root = ET.fromstring(raw)
                    if root.find(SEARCH + "totalResults") is None:
                        raise ValueError("missing arXiv result count")
                    break
                except (subprocess.CalledProcessError, ET.ParseError, ValueError):
                    if attempt == 3:
                        raise
            if path:
                path.parent.mkdir(exist_ok=True, parents=True)
                path.write_bytes(raw)
        total = int(root.findtext(SEARCH + "totalResults"))
        entries = root.findall(ATOM + "entry")
        if (int(root.findtext(SEARCH + "startIndex")) != start or
                (not entries and start < total) or any(e.findtext(ATOM + "id", "").endswith("/error") for e in entries)):
            raise ValueError("incomplete arXiv page")
        start += len(entries)
        print(first, last, start, "/", total, flush=True)
        yield from entries
        if start >= total:
            break


def periods(first, last):
    while first <= last:
        month_end = (first.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)
        yield first, min(last, month_end)
        first = month_end + timedelta(days=1)


# Prefer technique-specific titles over incidental mentions in the abstract.
RULES = {
    "编程与软件工程": r"\b(code generation|coding|software engineering|software agents?|code agents?|program repair|debugging|swe[- ]?bench|repository[- ]level|code llms?)\b",
    "多智能体协作": r"\b(multi[- ]?agent|agent teams?|agent societies|agent collaboration|agent communication|collaborative agents?|agent swarms?)\b",
    "工具调用与任务执行": r"\b(tool[s]?|function calling|mcp|computer use|gui|browser|web agents?|web navigation|workflow[s]?|harness(es)?|agent skills?)\b",
    "记忆与长上下文": r"\b(memory|memories|memorization|long[- ]context|context (engineering|management|compression|window)|contextual memory)\b",
    "检索增强与知识": r"\b(rag|graphrag|retriev\w*|knowledge graphs?|knowledge editing|grounding|open[- ]book)\b",
    "安全与可信": r"\b(safety|safe|security|secure|jailbreak\w*|prompt injection|attack\w*|defen[cs]\w*|robust\w*|hallucinat\w*|bias(es)?|fairness|privacy|trustworth\w*|unlearning|deception|backdoors?)\b",
    "推理加速与部署": r"\b(inference (speed|efficiency|optimization|acceleration|serving)|efficient inference|serving|kv[- ]?cache|speculative decoding|quantiz\w*|pruning|latency|throughput|compression|on[- ]device)\b",
    "多模态与具身智能": r"\b(multimodal|multi-modal|vision[- ]language|visual|video|audio|speech|robot\w*|embodied|mllms?|vlms?|vla|navigation)\b",
    "训练与对齐": r"\b(pre[- ]?train\w*|post[- ]?train\w*|fine[- ]?tun\w*|rlhf|rlvr|grpo|dpo|distill\w*|preference\w*|align\w*|reinforcement learning|continual learning|instruction tuning|lora|synthetic data)\b",
    "推理与规划": r"\b(reasoning|reasoners?|planning|chain[- ]of[- ]thought|problem solving|test[- ]time|math\w*|theorem\w*|deliberation|self[- ]reflection)\b",
    "评测与可解释性": r"\b(\w*bench(mark)?s?|evaluat\w*|assess\w*|interpret\w*|explain\w*|mechanistic|probing|judge\w*|metric[s]?|surveys?|datasets?|measuring)\b",
    "模型架构与预训练基础": r"\b(transformer\w*|attention|architectur\w*|mixture of experts|moe|tokeniz\w*|scaling laws?|state space|diffusion|sparse autoencoders?)\b",
}
MODEL = r"\b(?:[mv]?llms?|vlms?|(?:language|large reasoning) models?|retrieval[- ]augmented generation|gpt[- ]?\d\w*|chatgpt|claude|qwen\w*|gemini|llama|deepseek\w*)\b"
AGENT = r"\b(?:agents?|agentic)\b"


def classify(title, abstract, categories):
    title = title.lower().replace("–", "-").replace("‑", "-")
    body = abstract.lower()
    agent = re.search(AGENT, title)
    if not (re.search(MODEL, title) or agent):
        return None
    if not re.search(MODEL, title + " " + body):
        # Avoid e.g. chemical agents and unrelated multi-agent traffic simulations.
        if not (any(c in {"cs.AI", "cs.CL", "cs.LG", "cs.MA", "cs.RO", "cs.SE", "cs.CV", "cs.IR", "cs.HC"} for c in categories)
                and re.search(r"\b(agentic|ai agents?|autonomous agents?|web agents?|coding agents?|gui agents?|embodied agents?|tool use|tool calling|agent (memory|harness\w*|skills?))\b", title)):
            return None
    for topic, pattern in RULES.items():
        if re.search(pattern, title):
            return topic
    if agent:
        return "智能体框架与应用"
    for topic, pattern in RULES.items():
        if re.search(pattern, body[:350]):
            return topic
    return "语言模型与应用"


def parse(entry):
    def field(name):
        return clean(entry.findtext(ATOM + name))
    paper_id = re.sub(r"v\d+$", "", field("id").split("/")[-1])
    day = date.fromisoformat(field("published")[:10])
    if not re.fullmatch(r"\d{4}\.\d{4,5}", paper_id):
        raise ValueError("Unexpected arXiv identifier")
    title, abstract = field("title"), field("summary")
    categories = [node.get("term") for node in entry.findall(ATOM + "category")]
    topic = classify(title, abstract, categories)
    if not topic:
        return None
    authors = [clean(node.findtext(ATOM + "name")) for node in entry.findall(ATOM + "author")]
    return dict(id=paper_id, title=title, abstract=abstract, topic=topic, categories=categories,
                published=day.isoformat(), authors=authors)


def write(path, payload):
    content = json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n"
    if not path.exists() or path.read_text(encoding="utf-8") != content:
        tmp = path.with_suffix(".tmp")
        tmp.write_text(content, encoding="utf-8")
        tmp.replace(path)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--from-date", type=date.fromisoformat)
    parser.add_argument("--cache", type=Path, help="Local backfill only, never used by scheduled runs")
    args = parser.parse_args()
    now = datetime.now(timezone.utc)
    index = DATA / "index.json"
    previous = json.loads(index.read_text(encoding="utf-8")) if index.exists() else {}
    last = date.fromisoformat(previous.get("generated_at", START.isoformat())[:10])
    first = max(START, args.from_date or last - timedelta(days=7))
    days = previous.get("days", {})
    records = {}
    for day in days:
        if day >= first.isoformat():
            for p in json.loads((DATA / f"{day}.json").read_text(encoding="utf-8")):
                records[p["id"]] = p
    fetched = 0
    for low, high in periods(first, now.date()):
        for entry in fetch(low, high, args.cache):
            paper = parse(entry)
            if paper and low.isoformat() <= paper["published"] <= high.isoformat():
                records.setdefault(paper["id"], {}).update(paper)
                fetched += 1
    if not fetched:
        raise RuntimeError("No matching arXiv records, retaining previous archive")
    recs = json.loads((DATA.parent / "recommendations.json").read_text(encoding="utf-8"))
    shared = {p["id"]: p for p in recs["papers"]}
    grouped = {}
    for paper in records.values():
        rec = shared.get(paper["id"], {})
        if rec.get("institutions"):
            for key in ("institutions", "primary_institution", "primary_institution_zh", "organization_sector"):
                if rec.get(key):
                    paper[key] = rec[key]
        if rec.get("note_basis") == "full_text_pdf" and all(rec.get(k) for k in
                ("article_theme", "research_question", "main_contribution", "key_ideas", "analysis_summary", "personal_view")):
            for key in ("article_theme", "research_question", "main_contribution", "focus_label",
                        "note_model", "note_basis", "full_text_pages", "key_ideas", "analysis_summary", "personal_view"):
                paper[key] = rec.get(key, "")
            paper["has_full_text_note"] = True
        grouped.setdefault(paper["published"], []).append(paper)
    DATA.mkdir(parents=True, exist_ok=True)
    for day, papers in sorted(grouped.items()):
        write(DATA / f"{day}.json", sorted(papers, key=lambda p: p["id"], reverse=True))
        days[day] = len(papers)
    write(index, dict(previous, generated_at=now.isoformat(), days=days,
                      topics=[*RULES, "智能体框架与应用", "语言模型与应用"]))
    print("LLM archive:", len(days), "days,", sum(days.values()), "papers")


if __name__ == "__main__":
    main()
