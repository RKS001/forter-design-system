#!/usr/bin/env python3
"""
ch_ring.py — KYB ring discovery + seller-trust signal demo over the Companies House
Public Data API.

What it does
------------
Seed it with ONE company (default: "Smart Choice Kitchens Limited"). It walks the
free Companies House officer graph outward, resolves the same human appearing under
different officer IDs (name + DOB linkage), and surfaces the connected ring. Then it
computes the public-data-reproducible slice of a Forter-style seller-trust signal set
and renders:

  1) out/ring_graph.png      — operator/company graph (the moat slice you CAN reproduce)
  2) out/phoenix_timeline.png — incorporation -> death cadence (the bust-out shape)
  3) out/risk_report.txt      — signal-by-signal report + illustrative composite score

Modes
-----
  --live   real Companies House API. Requires a free key:
             https://developer.company-information.service.gov.uk/
             export CH_API_KEY=xxxxxxxx
  (default) offline MOCK mode. Mirrors the real CH JSON schemas so the graph renders
            with no key and no network. Company *numbers* in mock mode are synthetic
            placeholders (clearly flagged); names + the documented facts are real.

Signal -> Forter-tier mapping (what each computed thing stands in for)
  operator recurrence ......... Tier A: operator / identity reuse
  shared registered office .... Tier A: shared-infrastructure (ring) linkage
  onboarding velocity ......... Tier A: cross-network onboarding velocity (bust-out precursor)
  phoenix cadence ............. cross-cutting: temporal / bust-out shape
  PSC control concentration ... Tier A: probabilistic linking (business -> UBO)
  CH-unlinked identity merge .. Tier A: entity resolution / synthetic-operator detection
  filing / status flags ....... Tier F-adjacent: registry good-standing discrepancy

NOT reproducible from public data (the actual moat, by design): cross-merchant
chargeback/dispute outcomes, device fingerprint, behavioral signals, real payout
instruments. The demo proves the corporate-graph slice; the rest is what Forter sells.
"""
from __future__ import annotations

import argparse
import os
import re
import sys
import time
from collections import defaultdict
from datetime import date, datetime

import requests

# matplotlib / networkx are imported lazily inside the two render_* functions so
# the API server (which never draws graphs) can run without those heavy deps.

CH_BASE = "https://api.company-information.service.gov.uk"
TODAY = date.today()

# ----------------------------------------------------------------------------- #
# Name / identity normalisation
# ----------------------------------------------------------------------------- #
_TITLES = {"mr", "mrs", "ms", "miss", "dr", "sir", "the"}
_NOISE = {"ltd", "limited", "llp", "plc"}


def display_name(raw: str) -> str:
    """CH returns 'SURNAME, Forenames' in some endpoints, 'Forenames SURNAME' in others."""
    raw = (raw or "").strip()
    if "," in raw:
        surname, forename = raw.split(",", 1)
        raw = f"{forename.strip()} {surname.strip()}".strip()
    return re.sub(r"\s+", " ", raw)


def name_tokens(raw: str) -> frozenset:
    toks = re.sub(r"[^a-z ]", " ", display_name(raw).lower()).split()
    return frozenset(t for t in toks if len(t) > 1 and t not in _TITLES and t not in _NOISE)


def dob_key(dob):
    """Normalise a date of birth to (year, month). CH returns a {month, year} dict
    on the officers/PSC resources but a 'YYYY-MM-DD' string on disqualified-officers."""
    if not dob:
        return None
    if isinstance(dob, str):
        m = re.match(r"(\d{4})-(\d{2})", dob)
        return (int(m.group(1)), int(m.group(2))) if m else None
    y, mo = dob.get("year"), dob.get("month")
    return (y, mo) if y and mo else None


def same_person(a_name, a_dob, b_name, b_dob) -> bool:
    """Deterministic-ish linkage: same DOB(y,m) + overlapping/contained name tokens.
    If DOB missing on either side, require exact token-set equality (conservative)."""
    ta, tb = name_tokens(a_name), name_tokens(b_name)
    if not ta or not tb:
        return False
    da, db = dob_key(a_dob), dob_key(b_dob)
    if da and db:
        if da != db:
            return False
        return bool(ta & tb) or ta <= tb or tb <= ta
    return ta == tb


# ----------------------------------------------------------------------------- #
# Companies House client (live + mock share one interface)
# ----------------------------------------------------------------------------- #
class CHClient:
    def __init__(self, api_key: str, throttle: float = 0.4, max_requests: int | None = None):
        self.s = requests.Session()
        self.s.auth = (api_key, "")
        self.throttle = throttle
        self.max_requests = max_requests   # hard cap on CH HTTP calls (None = unlimited)
        self.requests = 0
        self.over_budget = False

    def _get(self, path: str, params: dict | None = None):
        if self.max_requests is not None and self.requests >= self.max_requests:
            self.over_budget = True       # walk() checks this and stops cleanly
            return None
        self.requests += 1
        url = f"{CH_BASE}{path}"
        for attempt in range(5):
            time.sleep(self.throttle)
            r = self.s.get(url, params=params, timeout=30)
            if r.status_code == 200:
                return r.json()
            if r.status_code == 404:
                return None
            if r.status_code == 429:
                wait = int(r.headers.get("Retry-After", 30))
                sys.stderr.write(f"  rate-limited, sleeping {wait}s\n")
                time.sleep(wait)
                continue
            sys.stderr.write(f"  {r.status_code} on {path}\n")
            return None
        return None

    def search_companies(self, q):
        d = self._get("/search/companies", {"q": q, "items_per_page": 5}) or {}
        return d.get("items", [])

    def company(self, num):
        return self._get(f"/company/{num}")

    def officers(self, num):
        items, start = [], 0
        while True:
            d = self._get(f"/company/{num}/officers",
                          {"items_per_page": 50, "start_index": start})
            if not d:
                break
            items.extend(d.get("items", []))
            start += 50
            if start >= d.get("total_results", 0) or start > 200:
                break
        return items

    def psc(self, num):
        d = self._get(f"/company/{num}/persons-with-significant-control",
                      {"items_per_page": 50})
        return (d or {}).get("items", [])

    def appointments(self, officer_id):
        return self._get(f"/officers/{officer_id}/appointments",
                         {"items_per_page": 50}) or {"items": [], "total_results": 0}

    def filing_history(self, num):
        d = self._get(f"/company/{num}/filing-history", {"items_per_page": 100})
        return (d or {}).get("items", [])

    def search_officers(self, q):
        """Find a person's OTHER officer IDs by name (identity-resolution pivot, spec §4)."""
        d = self._get("/search/officers", {"q": q, "items_per_page": 20})
        return (d or {}).get("items", [])

    def advanced_search_location(self, location):
        """Address saturation: companies at a registered-office locality/postcode (spec §5)."""
        d = self._get("/advanced-search/companies", {"location": location, "size": 100})
        return d or {"hits": 0, "items": []}

    def disqualified_officers(self, q):
        """Official true-positive label: disqualification hits for a name (spec §6)."""
        d = self._get("/search/disqualified-officers", {"q": q, "items_per_page": 20})
        return (d or {}).get("items", [])


def officer_id_from(item: dict) -> str | None:
    """Extract the officer id from a CH officers/appointments link path."""
    links = item.get("links", {}) or {}
    path = (links.get("officer", {}) or {}).get("appointments") or links.get("self") or ""
    m = re.search(r"/officers/([^/]+)/appointments", path)
    return m.group(1) if m else None


# ----------------------------------------------------------------------------- #
# MOCK backend — mirrors CH schemas. Synthetic numbers, real names + facts.
# ----------------------------------------------------------------------------- #
def build_mock_client():
    A1 = "Unit 4, 100 Example Road, Manchester, M1 1AA"   # phoenix wave 2 addr — VIRTUAL OFFICE (saturated)
    A2 = "27 Sample Street, Warrington, WA1 2BC"           # phoenix wave 1 addr — low-tenant unit
    DOB_W = {"month": 5, "year": 1990}                     # operator
    DOB_A = {"month": 11, "year": 1988}                    # associate
    DOB_N = {"month": 3, "year": 1985}                     # second director (handover-in)

    # officer ids: CH deliberately fails to link the operator across waves (OW1 vs OW2)
    OW1, OW2, OA, OF, ON = "ofc_war_1", "ofc_war_2", "ofc_assoc", "ofc_form", "ofc_new"

    # ECCTA identity-verification states: due in the past + never verified => unverified
    IDV_OVERDUE = {"appointment_verification_statement_due_on": "2024-09-01",
                   "identity_verified_on": None}
    IDV_OK = {"appointment_verification_statement_due_on": "2024-09-01",
              "identity_verified_on": "2024-08-15"}

    companies = {
        # number       name                                     status        created       end(filing)   addr  accounts_filed
        "MOCK-YSK01": ("Your Style Kitchens Ltd",               "dissolved",  "2021-09-06", "2023-08-15", A2,  False),
        "MOCK-YSK02": ("Your Style Kitchens & Bathrooms Ltd",   "dissolved",  "2022-01-10", "2023-10-03", A2,  False),
        "MOCK-DES03": ("Designer Kitchens and Bathrooms Limited","dissolved", "2022-03-21", "2024-01-09", A2,  False),
        "MOCK-SCK04": ("Smart Choice Kitchens Limited",         "liquidation","2022-11-15", "2025-02-04", A1,  False),
        "MOCK-EMP05": ("Empire Kitchens and Bathrooms Limited", "liquidation","2023-02-20", "2025-02-04", A1,  False),
        "MOCK-CON06": ("Connect Kitchens Limited",              "liquidation","2023-07-10", "2025-02-04", A1,  False),
    }
    # per-company profile flags (spec §5 address invalid/disputed)
    company_flags = {
        "MOCK-EMP05": {"undeliverable_registered_office_address": True},
        "MOCK-CON06": {"registered_office_is_in_dispute": True},
    }
    # officer record: (oid, name, dob, role, appointed_on, resigned_on, idv)
    #   EMP05: operator resigned, sole director => directorless trading (spec §6)
    #   CON06: operator terminated + NEWMAN appointed same day => handover (spec §6)
    R = None
    officer_on = {
        "MOCK-SCK04": [(OW1, "WARRINGTON, Toni Amana", DOB_W, "director",  "2022-11-15", R,            IDV_OVERDUE),
                       (OF,  "QUICK FORMATIONS LTD",    None,  "secretary", "2022-11-15", R,            R)],
        "MOCK-EMP05": [(OW1, "WARRINGTON, Toni Amana", DOB_W, "director",  "2023-02-20", "2024-12-01", IDV_OVERDUE)],
        "MOCK-CON06": [(OW1, "WARRINGTON, Toni Amana", DOB_W, "director",  "2023-07-10", "2024-10-01", IDV_OVERDUE),
                       (ON,  "NEWMAN, Chris (mock)",    DOB_N, "director",  "2024-10-01", R,            IDV_OK)],
        "MOCK-DES03": [(OW1, "WARRINGTON, Toni Amana", DOB_W, "director",  "2022-03-21", R,            IDV_OVERDUE),
                       (OA,  "ASSOCIATE, A (mock)",     DOB_A, "director",  "2022-03-21", R,            IDV_OK)],
        "MOCK-YSK01": [(OW2, "AMANA, Toni",            DOB_W, "director",  "2021-09-06", R,            IDV_OVERDUE),
                       (OA,  "ASSOCIATE, A (mock)",     DOB_A, "director",  "2021-09-06", R,            IDV_OK)],
        "MOCK-YSK02": [(OW2, "AMANA, Toni",            DOB_W, "director",  "2022-01-10", R,            IDV_OVERDUE),
                       (OA,  "ASSOCIATE, A (mock)",     DOB_A, "director",  "2022-01-10", R,            IDV_OK)],
    }
    appts = defaultdict(list)
    officer_index = {}   # oid -> [display_name, dob, appointment_count]  (for /search/officers)
    for num, offs in officer_on.items():
        for (oid, nm, dob, role, app, res, idv) in offs:
            appts[oid].append((num, role, app, res))
            ai = officer_index.setdefault(oid, [display_name(nm), dob, 0])
            ai[2] += 1
    fanout = {OF: 500}  # formations agent looks like a nominee/service -> skip expansion
    # address saturation by normalised postcode (spec §5): hundreds => virtual office
    saturation = {"m11aa": 842, "wa12bc": 3}

    def addr_dict(s):
        parts = [p.strip() for p in s.split(",")]
        return {"address_line_1": parts[0], "locality": parts[-2], "postal_code": parts[-1]}

    def norm_pc(s):
        return re.sub(r"[^a-z0-9]", "", (s or "").lower())

    class Mock(CHClient):
        def __init__(self):
            self.throttle = 0
        def search_companies(self, q):
            ql = q.lower()
            return [{"title": n, "company_number": num, "company_status": st}
                    for num, (n, st, *_ ) in companies.items() if ql in n.lower()][:5]
        def company(self, num):
            if num not in companies:
                return None
            n, st, created, end, addr, acc = companies[num]
            prof = {"company_name": n, "company_number": num, "company_status": st,
                    "type": "ltd", "date_of_creation": created,
                    "date_of_cessation": end if st == "dissolved" else None,
                    "registered_office_address": addr_dict(addr),
                    "sic_codes": ["43320"],
                    "accounts": {"overdue": not acc,
                                 "last_accounts": {"made_up_to": None} if not acc else {"made_up_to": "2023-01-01"}}}
            prof.update(company_flags.get(num, {}))
            return prof
        def officers(self, num):
            out = []
            for (oid, nm, dob, role, app, res, idv) in officer_on.get(num, []):
                o = {"name": nm, "officer_role": role, "appointed_on": app,
                     "resigned_on": res,
                     "links": {"officer": {"appointments": f"/officers/{oid}/appointments"}}}
                if dob:
                    o["date_of_birth"] = dob
                if idv:
                    o["identity_verification_details"] = idv
                out.append(o)
            return out
        def psc(self, num):
            # operator is PSC on every company in the ring
            if num in companies:
                return [{"name": "Mrs Toni Amana Warrington",
                         "kind": "individual-person-with-significant-control",
                         "date_of_birth": DOB_W, "ceased_on": None,
                         "natures_of_control": ["ownership-of-shares-75-to-100-percent"]}]
            return []
        def appointments(self, officer_id):
            items = [{"appointed_to": {"company_name": companies[n][0],
                                       "company_number": n,
                                       "company_status": companies[n][1]},
                      "officer_role": role, "appointed_on": app, "resigned_on": res}
                     for (n, role, app, res) in appts.get(officer_id, [])]
            total = fanout.get(officer_id, len(items))
            return {"items": items, "total_results": total}
        def search_officers(self, q):
            qt = name_tokens(q)
            out = []
            for oid, (nm, dob, cnt) in officer_index.items():
                if name_tokens(nm) & qt:
                    out.append({"title": nm, "date_of_birth": dob,
                                "appointment_count": cnt,
                                "links": {"self": f"/officers/{oid}/appointments"}})
            return out
        def advanced_search_location(self, location):
            key = norm_pc(location)
            items = [{"company_number": n,
                      "registered_office_address": addr_dict(companies[n][4])}
                     for n in companies if norm_pc(companies[n][4].split(",")[-1]) == key]
            return {"hits": saturation.get(key, len(items)), "items": items}
        def disqualified_officers(self, q):
            qt = name_tokens(q)
            if "toni" in qt and ({"warrington", "amana"} & qt):
                return [{"title": "WARRINGTON, Toni Amana", "date_of_birth": DOB_W,
                         "kind": "natural-disqualified-officer"}]
            return []
        def filing_history(self, num):
            if num not in companies:
                return []
            n, st, created, end, addr, acc = companies[num]
            fh = [{"date": created, "type": "NEWINC", "category": "incorporation",
                   "description": "incorporation-company"}]
            for (oid, nm, dob, role, app, res, idv) in officer_on.get(num, []):
                fh.append({"date": app, "type": "AP01", "category": "officers",
                           "description": "appoint-person-director-company-with-name",
                           "_person": display_name(nm)})
                if res:
                    fh.append({"date": res, "type": "TM01", "category": "officers",
                               "description": "termination-director-company-with-name",
                               "_person": display_name(nm)})
            if end:
                fh.append({"date": end, "category": "insolvency" if st != "dissolved" else "gazette",
                           "type": "WU" if st != "dissolved" else "GAZ2",
                           "description": "winding-up" if st != "dissolved" else "gazette-strike-off"})
            return fh
    return Mock()


# ----------------------------------------------------------------------------- #
# Network walk
# ----------------------------------------------------------------------------- #
def parse_date(s):
    try:
        return datetime.strptime(s, "%Y-%m-%d").date()
    except (TypeError, ValueError):
        return None


def end_date(profile, fh):
    """Best-effort 'death' date for the phoenix timeline."""
    if profile.get("company_status") == "active":
        return TODAY
    c = parse_date(profile.get("date_of_cessation"))
    if c:
        return c
    dates = [parse_date(f.get("date")) for f in fh]
    dates = [d for d in dates if d]
    return max(dates) if dates else TODAY


def walk(client, seeds, max_depth, max_appts_expand, max_nodes,
         officer_search=True, address_pivot=True):
    # `seeds` may be a single company number or a list of them (multi-seed mode):
    # every seed is queued at depth 0 so their officer appearances land in one
    # walk, letting identity resolution merge an operator that CH lists under
    # different officer records across phoenix waves.
    if isinstance(seeds, str):
        seeds = [seeds]
    seen, queue = set(), [(s, 0) for s in seeds]
    companies, appearances, addresses, pscs = {}, [], {}, []
    expanded, high_fanout = set(), []
    name_searched = set()          # identity keys already officer-searched (pivot guard)
    addr_saturation = {}           # norm(postcode) -> {hits, classification, members}
    postcodes_checked = set()

    def enqueue_appointments(oid, depth, source):
        """Fetch an officer's appointments and queue companies; honour nominee guard."""
        ap = client.appointments(oid)
        total = ap.get("total_results", len(ap.get("items", [])))
        if total > max_appts_expand:
            return
        for it in ap.get("items", []):
            cn = (it.get("appointed_to", {}) or {}).get("company_number")
            if cn and cn not in seen:
                queue.append((cn, depth + 1))

    def officer_search_pivot(name, dob, depth):
        """Spec §4: find a person's OTHER officer IDs by name and union their
        appointment sets, so an operator CH split across officer records is recovered."""
        key = (name_tokens(name), dob_key(dob))
        if not key[0] or key in name_searched:
            return
        name_searched.add(key)
        for hit in client.search_officers(display_name(name)):
            if not same_person(name, dob, hit.get("title", ""), hit.get("date_of_birth")):
                continue
            if (hit.get("appointment_count") or 0) > max_appts_expand:
                continue
            hoid = officer_id_from(hit)
            if hoid and hoid not in expanded:
                expanded.add(hoid)
                enqueue_appointments(hoid, depth, "officer-search")

    def run_bfs():
        while queue:
            if getattr(client, "over_budget", False):
                break
            num, depth = queue.pop(0)
            if num in seen or len(seen) >= max_nodes:
                continue
            prof = client.company(num)
            if not prof:
                continue
            seen.add(num)
            fh = client.filing_history(num)
            prof["_filings"] = fh
            prof["_end"] = end_date(prof, fh)
            prof["_created"] = parse_date(prof.get("date_of_creation"))
            companies[num] = prof
            addresses[num] = prof.get("registered_office_address", {}) or {}

            for p in client.psc(num):
                pscs.append({"company": num, "name": p.get("name", ""),
                             "dob": p.get("date_of_birth"), "ceased": p.get("ceased_on")})

            for o in client.officers(num):
                oid = officer_id_from(o)
                appearances.append({"name": o.get("name", ""), "dob": o.get("date_of_birth"),
                                    "company": num, "role": o.get("officer_role", ""),
                                    "appointed_on": o.get("appointed_on"),
                                    "resigned_on": o.get("resigned_on"), "officer_id": oid,
                                    "idv": o.get("identity_verification_details")})
                if depth < max_depth and oid and oid not in expanded:
                    expanded.add(oid)
                    ap = client.appointments(oid)
                    total = ap.get("total_results", len(ap.get("items", [])))
                    if total > max_appts_expand:
                        high_fanout.append((display_name(o.get("name", "")), oid, total))
                        continue
                    for it in ap.get("items", []):
                        cn = (it.get("appointed_to", {}) or {}).get("company_number")
                        if cn and cn not in seen:
                            queue.append((cn, depth + 1))
                # officer-search pivot: recover the same human under other officer IDs
                if officer_search and depth < max_depth and o.get("date_of_birth"):
                    officer_search_pivot(o.get("name", ""), o.get("date_of_birth"), depth)

    def address_pivot_round():
        """Spec §5: classify each registered-office postcode by saturation. Only a
        genuinely small shared office (low hits) expands the ring; a saturated
        virtual office is flagged, never auto-expanded (would add hundreds)."""
        added = 0
        for num, a in list(addresses.items()):
            pc = re.sub(r"[^a-z0-9]", "", (a.get("postal_code", "") or "").lower())
            if not pc or pc in postcodes_checked:
                continue
            postcodes_checked.add(pc)
            res = client.advanced_search_location(a.get("postal_code", ""))
            hits = res.get("hits", 0)
            cls = ("virtual-office" if hits >= 200 else
                   "serviced-shared" if hits >= 20 else "low-tenant")
            members = [it.get("company_number") for it in res.get("items", [])
                       if it.get("company_number")]
            addr_saturation[pc] = {"hits": hits, "classification": cls, "members": members}
            if cls == "low-tenant":
                for cn in members:
                    if cn and cn not in seen:
                        queue.append((cn, 0))
                        added += 1
        return added

    run_bfs()
    if address_pivot:
        while address_pivot_round() and len(seen) < max_nodes:
            run_bfs()
    return companies, appearances, addresses, pscs, high_fanout, addr_saturation


# ----------------------------------------------------------------------------- #
# Identity resolution (union-find over officer appearances)
# ----------------------------------------------------------------------------- #
def resolve_people(appearances):
    parent = list(range(len(appearances)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    def union(i, j):
        parent[find(i)] = find(j)

    for i in range(len(appearances)):
        for j in range(i + 1, len(appearances)):
            a, b = appearances[i], appearances[j]
            if a["officer_id"] and a["officer_id"] == b["officer_id"]:
                union(i, j)
            elif same_person(a["name"], a["dob"], b["name"], b["dob"]):
                union(i, j)

    clusters = defaultdict(list)
    for i in range(len(appearances)):
        clusters[find(i)].append(appearances[i])

    people = []
    for members in clusters.values():
        names = sorted({display_name(m["name"]) for m in members}, key=len, reverse=True)
        companies = {m["company"] for m in members}
        oids = {m["officer_id"] for m in members if m["officer_id"]}
        dob = next((m["dob"] for m in members if m["dob"]), None)
        people.append({"display": names[0], "aliases": names, "companies": companies,
                       "officer_ids": oids, "dob": dob, "members": members})
    return people


# ----------------------------------------------------------------------------- #
# Signals
# ----------------------------------------------------------------------------- #
def norm_addr(a):
    bits = [a.get("address_line_1", ""), a.get("address_line_2", ""),
            a.get("locality", ""), a.get("postal_code", "")]
    return re.sub(r"[^a-z0-9]", "", " ".join(bits).lower())


def rolling_window_max(dates, days=365):
    ds = sorted(d for d in dates if d)
    best = 0
    for i, d0 in enumerate(ds):
        cnt = sum(1 for d in ds[i:] if (d - d0).days <= days)
        best = max(best, cnt)
    return best


def find_phoenix_pairs(companies, people, window_days=180):
    """Serial incorporation by one operator: consecutive ring companies (by
    incorporation date) where the older one's life overlaps or hands over to the
    newer within a window. gap < 0 means the two operated in parallel (overlap)."""
    op_companies = max((p["companies"] for p in people), key=len, default=set())
    ring = [c for c in companies.values()
            if c["company_number"] in op_companies and c.get("_created")]
    ring.sort(key=lambda c: c["_created"])
    pairs = []
    for a, b in zip(ring, ring[1:]):
        a_end = a.get("_end")
        if not a_end:
            continue
        gap = (b["_created"] - a_end).days   # negative => overlapping operation
        if gap <= window_days:
            pairs.append((a["company_number"], b["company_number"], gap))
    return pairs


TRADING_STATUSES = {"active", "liquidation", "in-administration",
                    "administration", "receivership", "insolvency-proceedings"}


def detect_directorless(companies, appearances):
    """Spec §6: a company that had directors but now has zero active ones while
    still trading (in liquidation/active) — directorless trading."""
    by_company = defaultdict(list)
    for a in appearances:
        if "director" in (a.get("role", "") or "").lower():
            by_company[a["company"]].append(a)
    out = []
    for num, directors in by_company.items():
        if not directors:
            continue
        active = [d for d in directors if not d.get("resigned_on")]
        status = companies.get(num, {}).get("company_status", "")
        if not active and status in TRADING_STATUSES:
            out.append(num)
    return out


def detect_handovers(companies, window_days=120):
    """Spec §6: officer termination of person A and appointment of a *different*
    person B within a short window on the same company (control handover)."""
    out = []
    for num, c in companies.items():
        apps, terms = [], []
        for f in c.get("_filings", []):
            t = (f.get("type") or "").upper()
            desc = f.get("description", "") or ""
            d = parse_date(f.get("date"))
            if not d:
                continue
            if t == "AP01" or "appoint" in desc:
                apps.append((d, f.get("_person")))
            elif t == "TM01" or "termination" in desc:
                terms.append((d, f.get("_person")))
        for dt, pt in terms:
            for da, pa in apps:
                if pt and pa and pt == pa:
                    continue
                if abs((da - dt).days) <= window_days:
                    out.append((num, pt, pa, (da - dt).days))
                    break
    return out


def detect_unverified_identity(appearances):
    """Spec §6 (ECCTA): verification statement due in the past with no verified date."""
    out = []
    for a in appearances:
        idv = a.get("idv") or {}
        due = parse_date(idv.get("appointment_verification_statement_due_on"))
        if due and due < TODAY and not idv.get("identity_verified_on"):
            out.append((a["company"], display_name(a.get("name", ""))))
    # dedupe (person, company)
    return sorted(set(out))


def detect_disqualified(people, client):
    """Spec §6: official true-positive label — disqualification register hit on a
    resolved person. Queried only for multi-company people to limit API calls."""
    hits = []
    for p in people:
        if len(p["companies"]) < 2:
            continue
        for h in client.disqualified_officers(p["display"]):
            if same_person(p["display"], p["dob"], h.get("title", ""), h.get("date_of_birth")):
                hits.append(p["display"])
                break
    return sorted(set(hits))


def compute_signals(companies, people, appearances, addresses, pscs, high_fanout,
                    addr_saturation, client):
    sig = {}
    sig["ring_size"] = len(companies)

    people_sorted = sorted(people, key=lambda p: len(p["companies"]), reverse=True)
    sig["operator"] = people_sorted[0] if people_sorted else None
    sig["multi_company_people"] = [p for p in people if len(p["companies"]) >= 2]

    addr_groups = defaultdict(set)
    for num, a in addresses.items():
        if norm_addr(a):
            addr_groups[norm_addr(a)].add(num)
    sig["shared_address_groups"] = {k: v for k, v in addr_groups.items() if len(v) >= 2}

    sig["window_max"] = rolling_window_max([c.get("_created") for c in companies.values()])

    sig["phoenix_pairs"] = find_phoenix_pairs(companies, people)

    psc_count = defaultdict(set)
    psc_name = {}
    for p in pscs:
        matched = None
        for key, _ in list(psc_count.items()):
            kn, kd = psc_name[key]
            if same_person(p["name"], p["dob"], kn, kd):
                matched = key
                break
        key = matched or (p["name"], dob_key(p["dob"]))
        psc_count[key].add(p["company"])
        psc_name.setdefault(key, (p["name"], p["dob"]))
    sig["psc_concentration"] = sorted(
        [(psc_name[k][0], v) for k, v in psc_count.items() if len(v) >= 2],
        key=lambda x: len(x[1]), reverse=True)

    sig["unlinked_merges"] = [p for p in people if len(p["officer_ids"]) >= 2]
    sig["high_fanout"] = high_fanout

    flagged = []
    for c in companies.values():
        flags = []
        if c.get("company_status") in {"liquidation", "in-administration", "dissolved",
                                       "administration", "receivership", "insolvency-proceedings"}:
            flags.append(c["company_status"])
        acc = c.get("accounts", {}) or {}
        if acc.get("overdue") or not (acc.get("last_accounts", {}) or {}).get("made_up_to"):
            flags.append("no-accounts-filed")
        if flags:
            flagged.append((c["company_number"], c["company_name"], flags))
    sig["filing_flags"] = flagged

    # --- new signals (spec §5, §6) -------------------------------------------
    # Address saturation: virtual-office / serviced classification per postcode,
    # joined to the ring companies that sit there.
    pc_of = {num: re.sub(r"[^a-z0-9]", "", (a.get("postal_code", "") or "").lower())
             for num, a in addresses.items()}
    sat = []
    for pc, info in addr_saturation.items():
        ring_here = [num for num, p in pc_of.items() if p == pc]
        if ring_here and info["classification"] in ("virtual-office", "serviced-shared"):
            sat.append((pc, info["hits"], info["classification"], ring_here))
    sig["address_saturation"] = sorted(sat, key=lambda x: x[1], reverse=True)

    addr_flags = []
    for num, c in companies.items():
        f = []
        if c.get("registered_office_is_in_dispute"):
            f.append("registered-office-in-dispute")
        if c.get("undeliverable_registered_office_address"):
            f.append("undeliverable-registered-office")
        if f:
            addr_flags.append((num, c["company_name"], f))
    sig["address_flags"] = addr_flags

    sig["directorless"] = detect_directorless(companies, appearances)
    sig["handovers"] = detect_handovers(companies)
    sig["unverified_identity"] = detect_unverified_identity(appearances)
    sig["disqualified"] = detect_disqualified(people, client)

    # --- Composite score (spec §7) -------------------------------------------
    # Weighted sum capped at 100. Reworked so the score is robust to a zero
    # operator-recurrence case: disqualification, directorless trading, unverified
    # identity, handover, address saturation, and bust-out cadence can each drive
    # it independently. Illustrative only — NOT a production decision value.
    op_n = len(sig["operator"]["companies"]) if sig["operator"] else 0
    has_virtual = any(c == "virtual-office" for _, _, c, _ in sig["address_saturation"])
    has_shared_off = bool(sig["address_saturation"])
    score = 0
    score += min(20, 5 * op_n)                                  # operator recurrence
    score += 10 if sig["unlinked_merges"] else 0                # entity-resolution win
    score += min(10, 5 * len(sig["shared_address_groups"]))    # shared infra
    score += min(12, 4 * sig["window_max"])                    # onboarding velocity
    score += min(14, 7 * len(sig["phoenix_pairs"]))            # bust-out cadence
    score += min(10, 5 * len(sig["psc_concentration"]))        # control concentration
    score += (10 if has_virtual else 5 if has_shared_off else 0)  # virtual / shared office
    score += min(10, 5 * len(sig["directorless"]))             # directorless trading
    score += min(8, 2 * len(sig["unverified_identity"]))       # ECCTA identity not verified
    score += min(8, 4 * len(sig["handovers"]))                 # control handover
    score += min(6, 3 * len(sig["address_flags"]))             # invalid / disputed office
    score += 15 if sig["disqualified"] else 0                  # official disqualification (TP)
    score += min(8, 2 * len(sig["filing_flags"]))              # registry discrepancy
    sig["score"] = min(100, round(score))
    return sig


# ----------------------------------------------------------------------------- #
# Rendering
# ----------------------------------------------------------------------------- #
STATUS_COLOR = {"dissolved": "#9ca3af", "liquidation": "#ef4444",
                "in-administration": "#ef4444", "administration": "#ef4444",
                "receivership": "#ef4444", "insolvency-proceedings": "#ef4444",
                "active": "#f59e0b"}


def short(name):
    return re.sub(r"\b(limited|ltd|llp|plc)\b\.?", "", name, flags=re.I).strip()


def render_graph(companies, people, sig, path):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.patches as mpatches
    import matplotlib.pyplot as plt
    import networkx as nx

    G = nx.Graph()
    op_companies = sig["operator"]["companies"] if sig["operator"] else set()

    for num, c in companies.items():
        G.add_node(("C", num), kind="company",
                   label=short(c["company_name"]),
                   status=c.get("company_status", "unknown"))
    for i, p in enumerate(people):
        if len(p["companies"]) >= 1:
            G.add_node(("P", i), kind="person", label=p["display"],
                       n=len(p["companies"]),
                       operator=(p is sig["operator"]))
            for num in p["companies"]:
                if ("C", num) in G:
                    G.add_edge(("P", i), ("C", num), etype="appt")

    for grp in sig["shared_address_groups"].values():
        grp = [n for n in grp if ("C", n) in G]
        for a in range(len(grp)):
            for b in range(a + 1, len(grp)):
                G.add_edge(("C", grp[a]), ("C", grp[b]), etype="addr")

    pos = nx.spring_layout(G, seed=7, k=1.5 / max(1, len(G) ** 0.5), iterations=200)
    fig, ax = plt.subplots(figsize=(14, 9))

    appt = [(u, v) for u, v, d in G.edges(data=True) if d["etype"] == "appt"]
    addr = [(u, v) for u, v, d in G.edges(data=True) if d["etype"] == "addr"]
    nx.draw_networkx_edges(G, pos, edgelist=appt, edge_color="#cbd5e1", width=1.4, ax=ax)
    nx.draw_networkx_edges(G, pos, edgelist=addr, edge_color="#3b82f6", width=1.6,
                           style="dashed", alpha=0.8, ax=ax)

    comp = [n for n, d in G.nodes(data=True) if d["kind"] == "company"]
    nx.draw_networkx_nodes(G, pos, nodelist=comp, node_shape="s", node_size=2600,
                           node_color=[STATUS_COLOR.get(G.nodes[n]["status"], "#d1d5db") for n in comp],
                           edgecolors="#374151", linewidths=1.2, ax=ax)
    ppl = [n for n, d in G.nodes(data=True) if d["kind"] == "person"]
    nx.draw_networkx_nodes(G, pos, nodelist=ppl, node_shape="o",
                           node_size=[900 + 500 * G.nodes[n]["n"] for n in ppl],
                           node_color=["#fbbf24" if G.nodes[n]["operator"] else "#60a5fa" for n in ppl],
                           edgecolors=["#b45309" if G.nodes[n]["operator"] else "#1d4ed8" for n in ppl],
                           linewidths=[3 if G.nodes[n]["operator"] else 1.2 for n in ppl], ax=ax)
    nx.draw_networkx_labels(G, pos, labels={n: G.nodes[n]["label"] for n in G.nodes},
                            font_size=8, font_color="#111827", ax=ax)

    legend = [
        mpatches.Patch(color="#fbbf24", label="Operator (max appointments)"),
        mpatches.Patch(color="#60a5fa", label="Other officer"),
        mpatches.Patch(color="#ef4444", label="Company: insolvent / liquidation"),
        mpatches.Patch(color="#9ca3af", label="Company: dissolved / struck off"),
        mpatches.Patch(color="#f59e0b", label="Company: active"),
        plt.Line2D([0], [0], color="#3b82f6", ls="--", label="Shared registered office"),
        plt.Line2D([0], [0], color="#cbd5e1", label="Officer appointment"),
    ]
    ax.legend(handles=legend, loc="upper left", fontsize=8, framealpha=0.95)

    op = sig["operator"]
    findings = (
        f"RING SUMMARY\n"
        f"companies in ring: {sig['ring_size']}\n"
        f"operator: {op['display'] if op else 'n/a'} "
        f"({len(op['companies']) if op else 0} cos)\n"
        f"CH officer IDs for operator: {len(op['officer_ids']) if op else 0}"
        f"{'  <- unlinked by CH' if op and len(op['officer_ids'])>=2 else ''}\n"
        f"shared-address clusters: {len(sig['shared_address_groups'])}\n"
        f"phoenix successor pairs: {len(sig['phoenix_pairs'])}\n"
        f"max incorporations / 12mo: {sig['window_max']}\n"
        f"directorless / handover / unverified: "
        f"{len(sig['directorless'])} / {len(sig['handovers'])} / {len(sig['unverified_identity'])}\n"
        f"virtual-office postcodes: "
        f"{sum(1 for _, _, c, _ in sig['address_saturation'] if c == 'virtual-office')}\n"
        f"disqualified-officer hit: {'yes' if sig['disqualified'] else 'no'}\n"
        f"illustrative risk score: {sig['score']}/100"
    )
    ax.text(0.99, 0.99, findings, transform=ax.transAxes, ha="right", va="top",
            fontsize=9, family="monospace",
            bbox=dict(boxstyle="round", fc="#fef3c7", ec="#b45309", alpha=0.95))

    ax.set_title("Companies House officer-graph ring (public-data slice of the network signal)",
                 fontsize=13, fontweight="bold")
    ax.axis("off")
    fig.tight_layout()
    fig.savefig(path, dpi=150, bbox_inches="tight")
    plt.close(fig)


def render_timeline(companies, sig, path):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.dates as mdates
    import matplotlib.pyplot as plt

    rows = sorted(companies.values(), key=lambda c: c.get("_created") or date.min)
    fig, ax = plt.subplots(figsize=(13, 0.7 * len(rows) + 2))
    for i, c in enumerate(rows):
        start, end = c.get("_created"), c.get("_end")
        if not start:
            continue
        color = STATUS_COLOR.get(c.get("company_status"), "#d1d5db")
        ax.barh(i, (end - start).days, left=mdates.date2num(start), height=0.55,
                color=color, edgecolor="#374151")
        ax.text(mdates.date2num(start) - 25, i, short(c["company_name"]),
                ha="right", va="center", fontsize=9)
        ax.text(mdates.date2num(end) + 12, i, c.get("company_status", ""),
                ha="left", va="center", fontsize=7, color="#6b7280")

    idx = {c["company_number"]: i for i, c in enumerate(rows)}
    for a, b, gap in sig["phoenix_pairs"]:
        if a in idx and b in idx:
            ya, yb = idx[a], idx[b]
            xa = mdates.date2num(companies[a]["_end"])
            xb = mdates.date2num(companies[b]["_created"])
            ax.annotate("", xy=(xb, yb), xytext=(xa, ya),
                        arrowprops=dict(arrowstyle="->", color="#dc2626", lw=1.6,
                                        connectionstyle="arc3,rad=0.2"))

    ax.axvline(mdates.date2num(TODAY), color="#111827", ls=":", lw=1)
    ax.text(mdates.date2num(TODAY), len(rows) - 0.4, " today", fontsize=8, va="bottom")
    ax.xaxis.set_major_formatter(mdates.DateFormatter("%b %Y"))
    ax.xaxis.set_major_locator(mdates.MonthLocator(interval=3))
    plt.setp(ax.get_xticklabels(), rotation=45, ha="right", fontsize=8)
    ax.set_yticks([])
    starts = [c["_created"] for c in rows if c.get("_created")]
    if starts:
        ax.set_xlim(left=mdates.date2num(min(starts)) - 60)
    ax.set_title("Phoenix / bust-out cadence — incorporation \u2192 death "
                 "(red arrows = serial incorporation chain, same operator)",
                 fontsize=12, fontweight="bold")
    fig.tight_layout()
    fig.savefig(path, dpi=150, bbox_inches="tight")
    plt.close(fig)


# ----------------------------------------------------------------------------- #
# Report
# ----------------------------------------------------------------------------- #
def write_report(companies, people, sig, mode, seed, path):
    L = []
    w = L.append
    w("=" * 74)
    w("KYB RING / SELLER-TRUST SIGNAL REPORT")
    w(f"mode: {mode}   seed: {seed}")
    if mode == "MOCK":
        w("NOTE: offline mode. Company NUMBERS are synthetic placeholders.")
        w("      Names and the documented fraud facts are real; --live pulls real numbers.")
    w("=" * 74)
    w("")
    op = sig["operator"]
    w(f"[Tier A] OPERATOR RECURRENCE  ->  illustrative score {sig['score']}/100")
    if op:
        w(f"  operator: {op['display']}  | DOB {dob_key(op['dob'])}  | {len(op['companies'])} companies")
        if op["aliases"][1:]:
            w(f"  name variants seen: {', '.join(op['aliases'])}")
    w("")
    if sig["unlinked_merges"]:
        w("[Tier A] ENTITY RESOLUTION — identities Companies House did NOT link, we did:")
        for p in sig["unlinked_merges"]:
            w(f"  {p['display']}: {len(p['officer_ids'])} separate CH officer IDs -> 1 person "
              f"(matched on name+DOB across {len(p['companies'])} companies)")
        w("")
    others = [p for p in sig["multi_company_people"] if p is not op]
    if others:
        w("[Tier A] LINKED CO-DIRECTORS / SECONDARY OPERATORS:")
        for p in sorted(others, key=lambda x: len(x["companies"]), reverse=True):
            w(f"  {p['display']}  | DOB {dob_key(p['dob'])} | shares {len(p['companies'])} companies with the ring")
        w("")
    w("[Tier A] RING MEMBERS:")
    for num, c in sorted(companies.items(), key=lambda kv: kv[1].get("_created") or date.min):
        w(f"  {num:14s} {c['company_name']:42s} {c.get('company_status',''):14s} "
          f"inc {c.get('date_of_creation','?')}")
    w("")
    w("[Tier A] SHARED REGISTERED OFFICE (shared-infrastructure edges):")
    for grp in sig["shared_address_groups"].values():
        names = [short(companies[n]["company_name"]) for n in grp if n in companies]
        w(f"  {len(grp)} companies share an address: {', '.join(names)}")
    if not sig["shared_address_groups"]:
        w("  none detected")
    w("")
    w(f"[Tier A] ONBOARDING VELOCITY: up to {sig['window_max']} incorporations within any 12 months")
    w("")
    w("[cross-cutting] SERIAL INCORPORATION CHAIN (same operator; gap<0 = overlapping operation):")
    for a, b, gap in sig["phoenix_pairs"]:
        rel = f"overlap {abs(gap)}d" if gap < 0 else f"handover gap {gap}d"
        w(f"  {short(companies[a]['company_name'])}  ->  {short(companies[b]['company_name'])} "
          f"({rel})")
    if not sig["phoenix_pairs"]:
        w("  none detected")
    w("")
    w("[Tier A] PSC / UBO CONTROL CONCENTRATION:")
    for name, cos in sig["psc_concentration"]:
        w(f"  {name}: significant control over {len(cos)} companies")
    if not sig["psc_concentration"]:
        w("  none detected")
    w("")
    if sig["disqualified"]:
        w("[label] OFFICIAL DISQUALIFICATION (true-positive register hit):")
        for name in sig["disqualified"]:
            w(f"  {name}: appears on the Companies House disqualified-officers register")
        w("")
    w("[Tier A] ADDRESS SATURATION / VIRTUAL OFFICE:")
    for pc, hits, cls, ring_here in sig["address_saturation"]:
        names = [short(companies[n]["company_name"]) for n in ring_here if n in companies]
        w(f"  postcode {pc.upper()}: {hits} companies registered ({cls}) — "
          f"ring members here: {', '.join(names)}")
    if not sig["address_saturation"]:
        w("  none detected")
    w("")
    if sig["address_flags"]:
        w("[Tier A] ADDRESS INVALID / DISPUTED:")
        for num, name, flags in sig["address_flags"]:
            w(f"  {short(name)}: {', '.join(flags)}")
        w("")
    if sig["directorless"]:
        w("[Tier A] DIRECTORLESS TRADING (all directors resigned, company still trading):")
        for num in sig["directorless"]:
            w(f"  {short(companies[num]['company_name'])} ({companies[num].get('company_status','')})")
        w("")
    if sig["handovers"]:
        w("[Tier A] CONTROL HANDOVER (director out + different director in, short window):")
        for num, out_p, in_p, gap in sig["handovers"]:
            w(f"  {short(companies[num]['company_name'])}: {out_p or 'A'} out -> "
              f"{in_p or 'B'} in (gap {gap}d)")
        w("")
    if sig["unverified_identity"]:
        w("[Tier F] IDENTITY NOT VERIFIED (ECCTA statement overdue, never verified):")
        for num, name in sig["unverified_identity"]:
            w(f"  {name} @ {short(companies[num]['company_name'])}")
        w("")
    if sig["high_fanout"]:
        w("[note] HIGH-FANOUT OFFICERS skipped during expansion (likely nominee / formations agent):")
        for nm, oid, tot in sig["high_fanout"]:
            w(f"  {nm} ({oid}): {tot} appointments")
        w("")
    w("[registry] FILING / STATUS DISCREPANCIES:")
    for num, name, flags in sig["filing_flags"]:
        w(f"  {short(name)}: {', '.join(flags)}")
    w("")
    w("-" * 74)
    w("HONESTY NOTE (spec §8): where a ring is connected only by investigation —")
    w("shared phone / payment / device / modus operandi — and NOT by any shared")
    w("officer, PSC, or address, this public pull cannot reconstruct the link, and")
    w("that gap is reported rather than hidden. NOT reproducible from public data")
    w("(the moat): cross-merchant chargeback/dispute outcomes, device fingerprint,")
    w("behavioral signals, real payout instruments. This report proves the")
    w("corporate-graph slice. The rest is what Forter sells.")
    w("-" * 74)
    text = "\n".join(L)
    with open(path, "w") as f:
        f.write(text + "\n")
    return text


# ----------------------------------------------------------------------------- #
# main
# ----------------------------------------------------------------------------- #
def main():
    ap = argparse.ArgumentParser(description="CH ring discovery + seller-trust signal demo")
    ap.add_argument("--seed", default="Smart Choice Kitchens Limited",
                    help="seed company name (resolved via CH search)")
    ap.add_argument("--seed-number", help="seed company number (skips name search)")
    ap.add_argument("--seeds", help="comma-separated seed company numbers; unions "
                    "multiple phoenix waves into one walk so identity resolution "
                    "can merge an operator CH lists under different officer records")
    ap.add_argument("--live", action="store_true", help="use real CH API (needs CH_API_KEY)")
    ap.add_argument("--depth", type=int, default=2, help="officer-graph hops from seed")
    ap.add_argument("--max-appts-expand", type=int, default=60,
                    help="don't expand officers with more appointments than this (nominee guard)")
    ap.add_argument("--max-nodes", type=int, default=80)
    ap.add_argument("--no-officer-search", action="store_true",
                    help="disable the /search/officers identity pivot (spec §4)")
    ap.add_argument("--no-address-pivot", action="store_true",
                    help="disable the address-saturation pivot (spec §5)")
    ap.add_argument("--out", default="out")
    args = ap.parse_args()

    os.makedirs(args.out, exist_ok=True)

    if args.live:
        key = os.environ.get("CH_API_KEY")
        if not key:
            sys.exit("ERROR: --live requires CH_API_KEY env var "
                     "(free key: https://developer.company-information.service.gov.uk/)")
        client, mode = CHClient(key), "LIVE"
    else:
        client, mode = build_mock_client(), "MOCK"

    if args.seeds:
        seed_nums = [s.strip() for s in args.seeds.split(",") if s.strip()]
    elif args.seed_number:
        seed_nums = [args.seed_number]
    else:
        hits = client.search_companies(args.seed)
        if not hits:
            sys.exit(f"No company found for seed '{args.seed}'")
        seed_nums = [hits[0]["company_number"]]
        print(f"[{mode}] seed '{args.seed}' -> {hits[0]['title']} ({seed_nums[0]})")

    print(f"[{mode}] walking officer graph from {', '.join(seed_nums)} "
          f"(depth {args.depth}) ...")
    companies, appearances, addresses, pscs, high_fanout, addr_saturation = walk(
        client, seed_nums, args.depth, args.max_appts_expand, args.max_nodes,
        officer_search=not args.no_officer_search,
        address_pivot=not args.no_address_pivot)
    if not companies:
        sys.exit(f"No companies resolved from seed(s) {', '.join(seed_nums)} — "
                 "check the number(s) and that the key is a LIVE REST key.")
    people = resolve_people(appearances)
    sig = compute_signals(companies, people, appearances, addresses, pscs,
                          high_fanout, addr_saturation, client)

    g = os.path.join(args.out, "ring_graph.png")
    t = os.path.join(args.out, "phoenix_timeline.png")
    r = os.path.join(args.out, "risk_report.txt")
    render_graph(companies, people, sig, g)
    render_timeline(companies, sig, t)
    report = write_report(companies, people, sig, mode, args.seed, r)

    print("\n" + report)
    print(f"\nwrote: {g}\n       {t}\n       {r}")


if __name__ == "__main__":
    main()
