"""Generate up to 50 PDF notes per Beijing day, newest first."""
import json
import os
import time
from concurrent.futures import ThreadPoolExecutor, wait, FIRST_COMPLETED
from datetime import datetime, timedelta, timezone
from urllib.error import HTTPError

from enrich_papers import (MODEL, TOKEN, condense_full_text, download_pdf,
                           extract_pdf_pages, request_note)
from update_llm import DATA, write

REQUIRED = ("article_theme", "research_question", "main_contribution",
            "key_ideas", "analysis_summary", "personal_view")


def read_paper(paper):
    pages = extract_pdf_pages(download_pdf("https://arxiv.org/pdf/" + paper["id"]))
    evidence = condense_full_text(paper, pages)
    for _ in range(2):
        note = request_note(paper, evidence, "大语言模型与智能体")
        if str(note.get("id", "")).strip() == paper["id"] and all(
                isinstance(note.get(k), str) and note[k].strip() for k in REQUIRED):
            break
    else:
        raise ValueError("Incomplete note or mismatched paper id")
    return {**{k: note[k].strip() for k in REQUIRED},
            "focus_label": str(note.get("focus_label", "")).strip(),
            "note_basis": "full_text_pdf", "note_model": MODEL,
            "full_text_pages": len(pages), "has_full_text_note": True}


def main():
    if not TOKEN:
        raise RuntimeError("Missing API token")
    today = datetime.now(timezone(timedelta(hours=8))).date().isoformat()
    budget = min(50, max(0, int(os.getenv("LLM_NOTE_LIMIT", "50"))))
    days = json.loads((DATA / "index.json").read_text(encoding="utf-8"))["days"]
    batches = {}
    pending = []
    for day in sorted(days, reverse=True):
        papers = json.loads((DATA / f"{day}.json").read_text(encoding="utf-8"))
        batches[day] = papers
        for paper in papers:
            if paper.get("llm_attempt") == today:
                budget -= 1
            elif not paper.get("has_full_text_note"):
                pending.append(paper)
    pending = pending[:max(0, budget)]
    print(f"Processing {len(pending)} PDFs with {MODEL}", flush=True)
    if not pending:
        return
    completed = 0
    attempted = 0
    with ThreadPoolExecutor(max_workers=3) as pool:
        tasks = {}
        while pending or tasks:
            while pending and len(tasks) < 3:
                paper = pending.pop(0)
                paper["llm_attempt"] = today
                write(DATA / (paper["published"] + ".json"), batches[paper["published"]])
                tasks[pool.submit(read_paper, paper)] = paper
                attempted += 1
                time.sleep(3.2)
            task = next(iter(wait(tasks, return_when=FIRST_COMPLETED).done))
            paper = tasks.pop(task)
            try:
                paper.update(task.result())
                completed += 1
                print("Generated", paper["id"], paper["full_text_pages"], flush=True)
            except Exception as error:
                print("Failed", paper["id"], str(error)[:150], flush=True)
                if isinstance(error, HTTPError) and error.code in (401, 402, 403, 429):
                    pending.clear()
            write(DATA / (paper["published"] + ".json"), batches[paper["published"]])
    print(f"Completed {completed}/{attempted}", flush=True)
    if not completed:
        raise RuntimeError("No new notes generated")


if __name__ == "__main__":
    main()
