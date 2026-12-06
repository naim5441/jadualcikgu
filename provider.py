from html import unescape
import os
from pathlib import Path
import re
from urllib.parse import urlsplit

from fastapi import HTTPException
import httpx

MODEL = os.getenv("DEEPSEEK_DEFAULT_MODEL", "deepseek-flash")
BASE_URL = os.getenv("DEEPSEEK_BASE_URL", "https://api.deepseek.com").rstrip("/")
TITLE_MARKUP = re.compile(r"</?[a-zA-Z]|\\[a-zA-Z]+|^\||\*\*|```")


def key():
    secret_file = os.getenv("DEEPSEEK_KEY_FILE")
    return Path(secret_file).read_text(encoding="utf-8").strip() if secret_file else os.getenv("DEEPSEEK_API_KEY", "").strip()


def configured():
    return bool(key())


def call(path, body):
    token = key()
    if not token:
        raise HTTPException(503, "Pembantu AI belum dikonfigurasi. Anda masih boleh menyediakan dan menjana jadual.")
    try:
        response = httpx.post(
            BASE_URL + path, json=body, headers={"Authorization": f"Bearer {token}"},
            timeout=httpx.Timeout(26, connect=5), follow_redirects=False, trust_env=False,
        )
        response.raise_for_status()
        return response.json()
    except httpx.TimeoutException:
        raise HTTPException(504, "AI mengambil masa terlalu lama. Cuba sebentar lagi.")
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code == 429:
            raise HTTPException(429, "Perkhidmatan AI sedang mengehadkan permintaan.")
        if exc.response.status_code in (401, 402, 403):
            raise HTTPException(503, "Perkhidmatan AI tidak dapat diakses buat masa ini.")
        raise HTTPException(502, "AI gagal memproses permintaan.")
    except (httpx.HTTPError, ValueError):
        raise HTTPException(502, "Sambungan AI terganggu. Cuba sebentar lagi.")


def ask(question, stats=None):
    system = (
        "You are a timetable assistant for Malaysian school administrators. Reply in the user's language. "
        "Be concise, say when you cannot verify a claim and distinguish suggestions from official policy. "
        "You cannot access names, student data, the timetable grid or official curricula. You cannot make changes. "
        "Do not infer personal details or pretend to access school records. In the interface refer to yourself as Pembantu AI."
    )
    if stats is not None:
        system += f" Administrator-approved anonymous workspace totals: {stats}."
    response = call("/chat/completions", {
        "model": MODEL, "thinking": {"type": "disabled"}, "max_tokens": 550, "temperature": 0.3,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": question}],
    })
    try:
        answer = response["choices"][0]["message"]["content"]
        if not isinstance(answer, str) or not answer.strip():
            raise ValueError
        return {"answer": answer}
    except (KeyError, IndexError, TypeError, ValueError):
        raise HTTPException(502, "AI tidak mengembalikan jawapan.")


def readable_title(title, fallback):
    title = " ".join(unescape(title).split())
    return (fallback if not title or TITLE_MARKUP.search(title) else title)[:200]


def public_source(source):
    domain = source["domain"]
    description = " ".join(re.sub(r"</?[a-zA-Z][^<>]*>", " ", unescape(source.get("description", ""))).split())
    return {"url":source["url"], "title":readable_title(source["title"], f"Sumber carian ({domain})"),
            "description":description[:400], "domain":domain}


def search(school, location):
    query = " ".join(f"{school} {location}".split())
    return {"sources":[public_source(page) for page in search_sources(f"{query[:100]} sekolah Malaysia", count=6)]}


def search_sources(query, *, count, evidence=False):
    response = call("/v1/tools/search", {"query": query[:128], "count": count, "need_content": evidence})
    if not isinstance(response, dict) or not isinstance(response.get("results"), list):
        raise HTTPException(502, "Format keputusan carian tidak dapat dibaca.")
    sources = []
    for item in response["results"]:
        if not isinstance(item, dict):
            continue
        raw_url = str(item.get("url") or "")[:1000]
        try:
            url = urlsplit(raw_url)
            if url.scheme not in ("https", "http") or not url.hostname or url.username or url.password:
                continue
        except ValueError:
            continue
        source = {"url": raw_url, "title": str(item.get("title") or url.hostname)[:200],
                  "description": str(item.get("snippet") or item.get("summary") or "")[:400],
                  "domain": url.hostname}
        if evidence:
            excerpts = (item.get("snippet"), item.get("summary"), item.get("content"))
            source["evidence"] = "\n\n".join(str(part or "")[:limit]
                                                for part, limit in zip(excerpts, (650, 1100, 5000)))
        sources.append(source)
    return sources
