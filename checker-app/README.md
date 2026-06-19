# warrington_ring.py — KYB ring discovery & seller-trust signal demo

A small tool that reproduces the **public-data slice of a network fraud signal** over the
free [Companies House Public Data API](https://developer.company-information.service.gov.uk/).

Seed it with **one** company. It walks the Companies House officer graph outward, resolves
the same human appearing under different officer records, surfaces the connected ring, scores
a set of Forter-style seller-trust signals, and renders the result as a graph, a timeline,
and a text report.

Built as a worked example for a KYB model-risk discussion: it demonstrates that the
*extrinsic* "is this entity real?" checks pass clean on a fraud-front, while the *relational*
"will this entity defraud me?" signals are what actually catch it.

---

## Why this exists

KYB verification answers **"is this entity real?"** — registration, sanctions, document and
SSN checks. Those are extrinsic, static, and increasingly defeatable: a fraud-front is a
properly registered business with a real ultimate beneficial owner (UBO). The signals that
answer **"will this entity defraud me?"** are intrinsic, behavioral, and relational — and the
relational ones are the moat.

This tool reproduces the part of that relational layer that *is* derivable from public data:
the corporate graph. Companies House publishes officer → company appointments and
person-with-significant-control (PSC) records, so operator recurrence and shared-infrastructure
linkage can be computed for free. It deliberately stops where public data stops, and labels
what it cannot see.

---

## The shipped case study

The default seed is the **Toni Amana Warrington kitchen network** — a UK phoenix ring wound up
in the High Court in February 2025 after the Insolvency Service found the companies took
customer deposits for kitchens that were never installed.

| Company | Number | Role in ring |
|---|---|---|
| Smart Choice Kitchens Limited | `14705893` | late wave, liquidation |
| Empire Kitchens and Bathrooms Limited | `14465268` | late wave, liquidation |
| Connect Kitchens Limited | `15023857` | phoenix successor, liquidation |
| Your Style Kitchens Ltd | *(find via discovery)* | early wave, struck off Aug 2023 |
| Your Style Kitchens & Bathrooms Ltd | *(find via discovery)* | early wave, struck off Oct 2023 |
| Designer Kitchens and Bathrooms Limited | *(find via discovery)* | early wave, struck off Jan 2024 |

Toni Amana Warrington was the shared director and sole PSC across the network. A second
director was appointed to Connect Kitchens in October 2024. The point of the demo is that you
supply **only one** of these companies and the operator pivot discovers the rest.

> The companies, dates, names, and numbers above are matters of public record (Companies House
> and the Insolvency Service). This tool only reads and visualizes that public record.

---

## What it computes

Each signal is the public-data stand-in for a tier of a Forter-style seller-trust model:

| Computed signal | Stands in for |
|---|---|
| Operator recurrence (one person, many companies) | Tier A — operator / identity reuse |
| Shared registered office | Tier A — shared-infrastructure (ring) linkage |
| Address saturation / virtual office (companies at a postcode) | Tier A — shared-infrastructure / mail-drop detection |
| Address invalid / disputed (in-dispute, undeliverable) | Registry good-standing contradiction |
| Onboarding velocity (incorporations per rolling 12 months) | Tier A — cross-network onboarding velocity / bust-out precursor |
| Serial-incorporation / phoenix cadence | Cross-cutting — temporal / bust-out shape |
| PSC control concentration | Tier A — probabilistic linking (business → UBO) |
| Control handover (director out + different director in) | Tier A — predecessor linkage / bust-out shape |
| CH-unlinked identity merge | Tier A — entity resolution / synthetic-operator detection |
| Directorless trading (all directors resigned, still trading) | Operational-legitimacy contradiction |
| Identity not verified (ECCTA statement overdue) | Tier F — weak KYC / unverified operator |
| Official disqualification register hit | Confirmed true-positive label |
| Filing & status discrepancies | Registry good-standing contradiction |

The full data contract for these signals — endpoints, fields, traversal and the
identity-resolution rule — is documented in [`SPEC_companies_house_data.md`](SPEC_companies_house_data.md).

### What it cannot reproduce (by design)

Cross-merchant chargeback/dispute outcomes, device fingerprint, behavioral/session signals,
and real payout instruments are **not** in any public registry. That transactional layer is
the actual moat. This tool proves the corporate-graph slice; the rest is what a real network
graph provides.

---

## Requirements

- Python 3.9+
- `requests`, `networkx`, `matplotlib`, `python-dateutil`

```bash
python3 -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install requests networkx matplotlib python-dateutil
```

A virtual environment is recommended on macOS/Linux to avoid the
`externally-managed-environment` pip error.

---

## Getting a Companies House API key (free)

1. Register / sign in at <https://developer.company-information.service.gov.uk/>.
2. Register an application in the **Live** environment. *(A Test/Sandbox app returns synthetic
   data and will return 401 on real companies — this is the most common setup mistake.)*
3. Create a **REST** API key inside that application (not Streaming) and copy it.

The key is used as the HTTP Basic auth username with an empty password; the script handles
this for you.

---

## Usage

### Offline (no key) — verify your install

```bash
python warrington_ring.py
```

Runs in **mock mode** against canned data that mirrors the real Companies House response
schemas. Company *numbers* in mock mode are synthetic placeholders (flagged in the report
header); names and the documented facts are real.

### Live

```bash
export CH_API_KEY=your_key_here
python warrington_ring.py --live --seed-number 14705893
```

### Pulling a full multi-wave ring (`--seeds`)

A single live seed often returns **only the seed company**. This is not a bug — it is
the entity-resolution lesson made concrete: Companies House registers the same operator
under a *separate officer record per company* and does not link them, so a walk from one
wave cannot bridge to the others (see *Known limitations*).

Seed every known wave at once and let identity resolution (name + DOB) merge the operator:

```bash
export CH_API_KEY=your_key_here
python warrington_ring.py --live \
  --seeds 14705893,14465268,15023857
```

For the shipped case this discovers the full six-company ring (including early-wave
companies reached via a co-director), merges **three** separate CH officer IDs into one
operator, and surfaces the serial-incorporation chain and a secondary operator.

### Options

| Flag | Default | Description |
|---|---|---|
| `--seed` | `"Smart Choice Kitchens Limited"` | seed company name (resolved via CH search) |
| `--seed-number` | — | seed company number (skips name search; more reliable) |
| `--seeds` | — | comma-separated seed company numbers; unions multiple phoenix waves into one walk so identity resolution can merge an operator CH lists under different officer records (see *Pulling a full multi-wave ring* below) |
| `--live` | off | use the real CH API (requires `CH_API_KEY`) |
| `--depth` | `2` | officer-graph hops from the seed |
| `--max-appts-expand` | `60` | don't expand officers with more appointments than this (nominee/formation-agent guard) |
| `--max-nodes` | `80` | hard cap on companies collected |
| `--no-officer-search` | off | disable the `/search/officers` identity pivot (on by default; recovers an operator's other officer IDs) |
| `--no-address-pivot` | off | disable the address-saturation pivot (on by default; classifies registered offices as virtual/serviced/low-tenant) |
| `--out` | `out` | output directory |

> **Pivots are on by default.** The officer-search pivot alone often recovers the full
> ring from a single seed (it finds the operator's other officer records that CH does not
> link). A saturated virtual office is flagged but never auto-expanded, so the address
> pivot cannot pull in a formation agent's thousands of co-tenants.

---

## Output

All written to the `--out` directory:

- **`ring_graph.png`** — operator/company graph. Gold = operator hub (most appointments),
  blue = other officers, squares = companies colored by status (red = insolvent/liquidation,
  grey = dissolved/struck off, amber = active). Solid edges = appointments; dashed blue =
  shared registered office. A summary box reports the headline findings.
- **`phoenix_timeline.png`** — each company as a bar from incorporation to death, colored by
  status, with red arrows tracing the serial-incorporation chain.
- **`risk_report.txt`** — signal-by-signal breakdown, the resolved operator and any linked
  co-directors, ring membership, and the illustrative composite score, with the moat caveat in
  the footer.

---

## How discovery works

1. **Resolve seed** — by number, or by name via `/search/companies`.
2. **Walk the officer graph (BFS)** — for each company, read `/company/{n}/officers`,
   `/persons-with-significant-control`, and `/filing-history`; for each officer, follow
   `/officers/{id}/appointments` to find more companies, up to `--depth` hops. Officers with
   more appointments than `--max-appts-expand` are flagged as likely nominees/formation agents
   and not expanded.
3. **Resolve identities** — a union-find pass merges officer appearances that share a CH
   officer ID **or** match on name tokens + date of birth (month, year). This catches the same
   human listed under different officer records — and reports it as something Companies House
   itself failed to link.
4. **Compute signals** — operator recurrence, shared address, velocity, phoenix cadence, PSC
   concentration, filing flags, and the composite score.
5. **Render** — graph, timeline, and text report.

---

## Composite score (illustrative only)

A transparent weighted sum, capped at 100. It is **not** a production fraud score — it exists
to make the demo legible.

| Component | Contribution |
|---|---|
| Operator recurrence | `min(24, 4 × companies-per-operator)` |
| Shared registered office | `min(16, 8 × shared-address clusters)` |
| Onboarding velocity | `min(16, 4 × max incorporations / 12 months)` |
| Phoenix / serial chain | `min(16, 8 × chain links)` |
| PSC control concentration | `min(12, 4 × concentrated PSCs)` |
| Entity-resolution win | `8 if any CH-unlinked identity merged, else 0` |
| Filing / status flags | `min(8, 2 × flagged companies)` |

---

## Known limitations

- **Identity linkage depends on Companies House.** Live discovery follows CH's own officer
  IDs. If an operator appears under different officer records across phoenix waves (as the
  shipped case may — "Toni Amana" vs "Toni Amana Warrington"), seeding from one wave may not
  auto-bridge to the other, and the live graph can return fewer companies than the full ring.
  This gap *is* the entity-resolution lesson: the registry does not pre-link identities. To
  pull a full multi-wave ring, seed every wave at once with `--seeds a,b,c` (see *Pulling a
  full multi-wave ring* above); identity resolution then merges the operator across the
  separate officer records.
- **Shared-address matching is exact-ish.** Addresses are normalized and compared as strings;
  near-duplicate addresses (formatting variance) are not fuzzy-matched.
- **Rate limit.** The CH Public Data API allows ~600 requests per 5 minutes per key. The
  client throttles and backs off on HTTP 429, but very large rings can still hit it.
- **Mock numbers are synthetic.** Offline mode uses placeholder company numbers; only `--live`
  returns real registration numbers.

---

## Roadmap

- ~~`--seeds a,b,c` multi-seed mode to union phoenix waves in one run.~~ ✅ shipped.
- Interactive `pyvis` HTML graph for live presentation (hover / drag nodes).
- Operational-legitimacy enrichment: RDAP/WHOIS domain age and IP/connection reputation
  (free-tier) as a second module.

---

## Data sources & disclaimer

Data comes from the Companies House Public Data API (Crown copyright, available under the Open
Government Licence). Case facts reference public Insolvency Service enforcement records and
contemporaneous reporting. This tool is a technical demonstration of public-record analysis,
not a production compliance system and not legal or investigative advice. The illustrative
score must not be used to make decisions about any real entity or person.
