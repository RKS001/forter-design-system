# Data & Logic Spec — Companies House pull layer

Scope: defines **what we pull from the Companies House Public Data API and how we
combine it into signals**. No application code here. This is the contract the
ring/seller-trust tooling builds on.

API base: `https://api.company-information.service.gov.uk`
Auth: free API key as HTTP Basic username, empty password.
Limit: ~600 requests / 5 min per key. Throttle and honour `Retry-After` on HTTP 429.
All values are Crown copyright, Open Government Licence.

---

## 1. What the API does and does NOT give us

Confirmed available (developer-specs.company-information.service.gov.uk):

- Officer / director **names** — `name`, plus `name_elements` (forename, surname,
  title, other_forenames, honours) on the appointments resource; `former_names[]`.
- Officer **date of birth** — month + year only. The day is suppressed; full DOB is
  licensed only to Credit Reference Agencies / public authorities. **Identity
  resolution therefore keys on (normalised name + DOB month + DOB year).**
- Officer **appointments across companies** — `/officers/{id}/appointments`.
- **Officer search by name** — `/search/officers` (returns `appointment_count`, DOB,
  and the appointments link). This is how we find a person's *other* officer IDs.
- **Persons with significant control** (PSC) — name, DOB (month/year),
  `natures_of_control`, `notified_on`, `ceased_on`, `kind`, address.
- **Identity verification (ECCTA)** — `identity_verification_details` on the officer
  and appointment resources: `appointment_verification_statement_due_on`,
  `identity_verified_on`, `authorised_corporate_service_provider_name`.
- **Filing history** — typed events (e.g. `AD01` address change, gazette, insolvency,
  PSC notifications, officer appoint/terminate).
- **Address saturation** — `/advanced-search/companies?location=` returns `hits`.
- **Disqualified officers** — `/search/disqualified-officers`, `/disqualified-officers/natural/{id}`.

NOT available from Companies House (the moat — out of scope here, by design):
cross-merchant chargeback/dispute outcomes, device fingerprint, behavioural/session
signals, real payout instruments, full DOB day.

---

## 2. Endpoints and the fields we extract

| Endpoint | Fields we read |
|---|---|
| `GET /search/companies?q=` | `items[].company_number`, `title`, `company_status` (seed resolution) |
| `GET /company/{n}` | `company_status`, `type`, `date_of_creation`, `date_of_cessation`, `registered_office_address{premises,address_line_1/2,locality,postal_code,po_box,care_of,country}`, `sic_codes`, `accounts{overdue,last_accounts.made_up_to,next_accounts}`, `confirmation_statement`, `previous_company_names[]`, `has_insolvency_history`, `has_charges`, `registered_office_is_in_dispute`, `undeliverable_registered_office_address` |
| `GET /company/{n}/officers` | per officer: `name`, `officer_role`, `appointed_on`, `resigned_on`, `date_of_birth{month,year}`, `nationality`, `occupation`, `country_of_residence`, `address{...,care_of,po_box}`, `former_names[]`, `identity_verification_details{...}`, `links.officer.appointments`; plus `active_count` |
| `GET /officers/{officer_id}/appointments` | `name`, `name_elements`, `date_of_birth`, `is_corporate_officer`, `items[].appointed_to{company_name,company_number,company_status}`, `appointed_on`, `resigned_on`, `total_results` |
| `GET /search/officers?q=` | `items[].title`, `date_of_birth`, `appointment_count`, `links.self` (appointments path), `address_snippet` |
| `GET /company/{n}/persons-with-significant-control` | `items[].name`, `date_of_birth`, `natures_of_control[]`, `notified_on`, `ceased_on`, `kind` |
| `GET /company/{n}/filing-history` | `items[].type`, `category`, `date`, `description` |
| `GET /advanced-search/companies?location=` | `hits` (count), `items[].registered_office_address` (exact-match refine) |
| `GET /search/disqualified-officers?q=` | disqualification hits for a name |

---

## 3. Pull / traversal logic

1. **Seeds.** Accept a *list* of company numbers (not a single seed). A documented
   ring is rarely fully discoverable from one node — seed every known member.
2. **Per company**, pull: profile, officers, PSC, filing history. Store
   `date_of_creation`, derived `_end` (cessation, else latest filing date), the
   registered office, and the AD01 count.
3. **Officer expansion (bounded).** For each officer, follow
   `/officers/{id}/appointments` to discover further companies, up to `depth` hops.
   Skip officers whose `appointment_count` exceeds a nominee threshold (likely a
   formation agent / nominee) and flag them rather than expanding.
4. **Identity resolution (critical — see §4).** After collection, merge officer and
   PSC records that are the same person, including across distinct CH officer IDs.
5. **Pivots that expand the ring beyond directorships:**
   - **PSC pivot** — same UBO across companies (controls the company without being a
     listed director).
   - **Address pivot** — `/advanced-search/companies?location={postcode}` to find
     co-tenant companies at a shared registered office (see §5).
   - **Predecessor pivot** — when a company shows a director/PSC *handover* in filing
     history, pivot on the *outgoing* person too (they often seeded other shells).

---

## 4. Identity resolution rule (the core fix)

Companies House does **not** guarantee one officer ID per person. The same human can
appear under multiple officer IDs (name variants) and a single-ID pivot under-recovers
their footprint. (Observed: an operator's record returned 2 current appointments while
the documented ring was 6 — the rest sat under a second ID / resigned / PSC-only.)

Rule: two officer or PSC records are the **same person** when
- DOB (month, year) matches **and** their name token sets overlap or one contains the
  other (handles "Toni Amana" vs "Toni Amana Warrington" and `former_names[]`); or
- they share a CH officer ID.

Implementation note: also run `/search/officers?q={name}` to discover *additional*
officer IDs for a resolved person, then union their appointment sets. Surface
"identities Companies House did not link, we did" as an explicit finding.

---

## 5. Address-saturation lookup (the cheap way)

Goal: classify a registered office and find co-tenant companies — free.

- **Count at address:** `GET /advanced-search/companies?location={postcode}` → read
  `hits`. Manual equivalent: the Advanced Search web UI "Registered office address"
  field. Low single digits = a real tenant; tens = serviced/shared; hundreds–thousands
  = formation-agent / virtual-office / mail-drop.
- **Exact-address refine:** `location` is a fuzzy locality/postcode match, so pull a
  page of `items` and count those whose full `registered_office_address` normalises to
  the target address.
- **Profile-level address flags (free, per company):** `registered_office_is_in_dispute`,
  `undeliverable_registered_office_address`, and a registered office equal to the
  Companies House default address all indicate an abused/invalid address.
- **String flags:** `care_of` / `po_box` present in the address; "flat/apartment"
  (residential); known virtual-office brand in the address line.

---

## 6. Derived signals → source fields

| Signal | Source field(s) / logic |
|---|---|
| Operator recurrence | resolved person (§4) appearing on ≥2 companies |
| Entity-resolution win | one person merged across ≥2 CH officer IDs |
| PSC / UBO concentration | same resolved PSC across ≥2 companies (PSC endpoint) |
| Control / ownership handover | filing history: officer + PSC termination of person A and appointment/notification of person B within a short window (same company) |
| Predecessor lead | the outgoing person in a handover → pivot their appointments |
| Shared registered office | identical normalised `registered_office_address` across companies |
| Address saturation / virtual office | `/advanced-search` `hits` at the postcode + co-tenant overlap |
| Address invalid / disputed | `registered_office_is_in_dispute`, `undeliverable_registered_office_address`, CH-default address |
| Address churn | count of `AD01` filings in filing history; geo of successive offices |
| Geo mismatch | registered office locality vs stated/operating locality |
| Directorless trading | officers list has director roles but `active_count` of directors = 0 (all resigned) while the company traded |
| Identity not verified (ECCTA) | `identity_verification_details.appointment_verification_statement_due_on` in the past and no `identity_verified_on` |
| Brand impersonation | company `name` (or `previous_company_names`) contains a well-known brand token |
| Rename into a brand | `previous_company_names[]` shows a generic→brand rename |
| Bust-out / serial cadence | `date_of_creation` vs `_end` (cessation / gazette strike-off / winding-up dates from filing history), ordered across the ring |
| Onboarding velocity | incorporations clustered in a rolling 12-month window |
| Registry discrepancy | `accounts.overdue` / no `last_accounts.made_up_to`; `company_status` in {liquidation, dissolved, administration, ...} |
| Official true-positive label | `/search/disqualified-officers` hit on a resolved person; insolvency events in filing history |
| Nominee / formation agent | officer `appointment_count` above threshold → flag, don't expand |

---

## 7. Composite score

Weighted sum over the §6 signals, capped at 100, **robust to a zero operator-recurrence
case** (obscured / resigned directors): address churn, virtual-office/saturation,
directorless trading, identity-not-verified, handover, brand impersonation, and bust-out
cadence must each be able to drive the score independently. The score is illustrative,
not a production decision value.

---

## 8. Honesty note (carried into output)

Where the ring is connected only by investigation (shared phone / payment / device /
modus operandi) and **not** by any shared officer, PSC, or address, the public pull
cannot reconstruct the link. That gap is reported explicitly — it is the demonstration
of why a real network graph is the moat, not a defect of this layer.
