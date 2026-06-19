#!/usr/bin/env python3
"""
server.py — tiny HTTP wrapper that exposes the Companies House KYB checker to the
Forter-KYB dashboard's search bar.

Why this exists
---------------
The dashboard is a static site. It cannot hold the Companies House API key or call
CH directly from the browser (key exposure + no CORS). This backend holds the key,
runs the same discovery the CLI does (warrington_ring.py), and returns JSON.

Run it
------
    export CH_API_KEY=your_live_rest_key
    ./.venv/bin/pip install fastapi "uvicorn[standard]"
    ./.venv/bin/uvicorn server:app --port 8787 --reload

Then point the dashboard at it (defaults to http://localhost:8787):
    https://rks001.github.io/forter-KYB/?api=http://localhost:8787
or set  window.KYB_API_BASE  in the page.

Endpoints
---------
    GET /api/health                      -> {ok, key_present}
    GET /api/search?q=acme               -> [{number,title,status}]   (seed picker)
    GET /api/discover?q=acme             -> full signal report JSON
    GET /api/discover?number=14705893    -> same, by company number
Each /api/discover is hard-capped at REQUEST_BUDGET (40) CH calls (spec: don't
bombard the API). When the cap is hit the partial result is returned with
budget_hit=true.
"""
from __future__ import annotations

import os
from typing import Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

from warrington_ring import (
    CHClient, walk, resolve_people, compute_signals,
    display_name, dob_key, short,
)

REQUEST_BUDGET = 40          # max CH HTTP calls per /api/discover (the "limit to 40")
WEB_THROTTLE = 0.15          # snappier than the CLI's 0.4s; still polite
ALLOWED_ORIGINS = [
    "https://rks001.github.io",
    "http://localhost",
    "http://localhost:8000",
    "http://127.0.0.1:8000",
]

app = FastAPI(title="Forter-KYB checker API", version="1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_origin_regex=r"http://localhost(:\d+)?",
    allow_methods=["GET"],
    allow_headers=["*"],
)


def _client(budget: int | None = REQUEST_BUDGET) -> CHClient:
    key = os.environ.get("CH_API_KEY")
    if not key:
        raise HTTPException(503, "CH_API_KEY not set on the server")
    return CHClient(key, throttle=WEB_THROTTLE, max_requests=budget)


def _serialise(companies, people, sig, seed_num, client):
    """Shape the discovery into JSON the dashboard's Prism panel can format."""
    def cname(num):
        c = companies.get(num)
        return c["company_name"] if c else num

    op = sig["operator"]
    seed = companies.get(seed_num, {})
    return {
        "seed": {"number": seed_num, "name": seed.get("company_name", seed_num),
                 "status": seed.get("company_status", "")},
        "mode": "LIVE",
        "requests_used": client.requests,
        "budget": client.max_requests,
        "budget_hit": bool(getattr(client, "over_budget", False)),
        "score": sig["score"],
        "ring_size": sig["ring_size"],
        "operator": op and {
            "display": op["display"], "dob": dob_key(op["dob"]),
            "companies": len(op["companies"]), "officer_ids": len(op["officer_ids"]),
            "aliases": op["aliases"],
        },
        "ring": [
            {"number": num, "name": c["company_name"],
             "status": c.get("company_status", ""), "created": c.get("date_of_creation")}
            for num, c in sorted(companies.items(),
                                 key=lambda kv: kv[1].get("date_of_creation") or "")
        ],
        "entity_resolution": [
            {"display": p["display"], "officer_ids": len(p["officer_ids"]),
             "companies": len(p["companies"])}
            for p in sig["unlinked_merges"]
        ],
        "secondary_operators": [
            {"display": p["display"], "dob": dob_key(p["dob"]),
             "companies": len(p["companies"])}
            for p in sig["multi_company_people"] if p is not op
        ],
        "shared_address_groups": len(sig["shared_address_groups"]),
        "address_saturation": [
            {"postcode": pc, "hits": hits, "classification": cls,
             "members": [cname(n) for n in members]}
            for pc, hits, cls, members in sig["address_saturation"]
        ],
        "address_flags": [
            {"name": name, "flags": flags} for _, name, flags in sig["address_flags"]
        ],
        "directorless": [cname(n) for n in sig["directorless"]],
        "handovers": [
            {"company": cname(num), "out": out_p, "in": in_p, "gap": gap}
            for num, out_p, in_p, gap in sig["handovers"]
        ],
        "unverified_identity": [
            {"name": name, "company": cname(num)} for num, name in sig["unverified_identity"]
        ],
        "disqualified": sig["disqualified"],
        "psc_concentration": [
            {"name": name, "companies": len(cos)} for name, cos in sig["psc_concentration"]
        ],
        "phoenix_pairs": [
            {"from": cname(a), "to": cname(b), "gap": gap} for a, b, gap in sig["phoenix_pairs"]
        ],
        "window_max": sig["window_max"],
        "filing_flags": [
            {"name": name, "flags": flags} for _, name, flags in sig["filing_flags"]
        ],
    }


@app.get("/api/health")
def health():
    return {"ok": True, "key_present": bool(os.environ.get("CH_API_KEY")),
            "request_budget": REQUEST_BUDGET}


@app.get("/api/search")
def search(q: str = Query(..., min_length=1, max_length=120)):
    client = _client(budget=8)
    return [{"number": h.get("company_number"), "title": h.get("title"),
             "status": h.get("company_status", "")}
            for h in client.search_companies(q)]


@app.get("/api/discover")
def discover(q: Optional[str] = Query(None, max_length=120),
             number: Optional[str] = Query(None, max_length=20)):
    if not q and not number:
        raise HTTPException(400, "provide ?q= or ?number=")
    client = _client()
    seed_num = number
    if not seed_num:
        hits = client.search_companies(q)
        if not hits:
            return {"empty": True, "query": q, "message": f"No UK company matched '{q}'."}
        seed_num = hits[0]["company_number"]
    companies, appearances, addresses, pscs, high_fanout, addr_sat = walk(
        client, [seed_num], max_depth=2, max_appts_expand=60, max_nodes=REQUEST_BUDGET)
    if not companies:
        return {"empty": True, "query": q or number,
                "message": f"Could not resolve company {seed_num}."}
    people = resolve_people(appearances)
    sig = compute_signals(companies, people, appearances, addresses, pscs,
                          high_fanout, addr_sat, client)
    return _serialise(companies, people, sig, seed_num, client)
