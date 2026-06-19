// Forter Seller-KYB — mock dataset (deterministic, demo-scripted)
// One source of truth for merchants, dossiers, entity graphs, and copilot scripts.

const PASS = { result: 'pass', label: 'Pass' };
const FLAG = { result: 'flag', label: 'Flag' };
const FAIL = { result: 'fail', label: 'Fail' };

// reason-code catalog (label + tier color key)
const RC = {
  priorFraud:  { code: 'NET-FRAUD',  label: 'Network link: prior fraud', tier: 'high' },
  geo:         { code: 'GEO-MIS',    label: 'Geo mismatch',              tier: 'high' },
  payout:      { code: 'PAY-SHARE',  label: 'Shared payout account',     tier: 'high' },
  device:      { code: 'DEV-REUSE',  label: 'Device reuse',              tier: 'medium' },
  ring:        { code: 'RING-LINK',  label: 'Ring linkage',              tier: 'high' },
  velocity:    { code: 'ONB-VEL',    label: 'Onboarding velocity',       tier: 'medium' },
  docAge:      { code: 'DOC-AGE',    label: 'Stale documents',           tier: 'medium' },
  uboOpaque:   { code: 'UBO-OPQ',    label: 'Opaque ownership',          tier: 'medium' },
  sanctionsNr: { code: 'SAN-NEAR',   label: 'Sanctions near-match',      tier: 'high' },
};

const MERCHANTS = [
  // ============================ NEEDS REVIEW (flagged) ============================
  {
    id: 'MERCH-90412', name: 'Bluewave Components Ltd', category: 'Electronics & Components',
    country: 'US', status: 'flagged', riskScore: 86, riskTier: 'high', flaggedAt: '3h ago', inQueue: '3h',
    tldr: 'Verified-real business, fraud-front behavior — payout + device tied to 2 banned sellers; operating geo (PK) contradicts registered US address.',
    reasonCodes: [RC.priorFraud, RC.geo, RC.device],
    recommended: { action: 'decline', text: 'Decline — network recurrence + geo mismatch outweigh clean identity checks.' },
    identity: {
      businessName: 'Bluewave Components Ltd', ein: '47-2913048', registration: 'Active — Delaware (Good Standing)',
      address: '1209 Orange St, Wilmington, DE 19801', operatingGeo: 'Karachi, PK (device + login telemetry)',
      ubos: [{ name: 'Imran Qaisar', pct: 70, idStatus: 'Verified' }, { name: 'Sofia Mendel', pct: 30, idStatus: 'Verified' }],
    },
    verdicts: {
      registry: { ...PASS, source: 'OpenCorporates / DE SoS' },
      sanctions: { ...PASS, source: 'OFAC SDN, EU, UN consolidated' },
      docLiveness: { ...PASS, source: 'Onfido — doc + liveness' },
      bank: { ...FLAG, source: 'Plaid micro-deposit', note: 'Account holder name differs from registered entity' },
    },
    signals: {
      network: { severity: 'high', detail: 'Payout instrument (ACH ****4471) shared with 2 sellers banned for triangulation fraud in the last 14 months.' },
      ring: { severity: 'high', detail: 'Device + payout co-occur with a 6-node cluster previously actioned as a single ring.' },
      device: { severity: 'medium', detail: 'Primary device fingerprint reused across 4 onboarding attempts under 3 business names.' },
      geo: { severity: 'high', detail: '100% of admin logins and 92% of catalog edits originate from Karachi, PK; registered address is Delaware, US.' },
    },
    graph: {
      nodes: [
        { id: 'm', type: 'merchant', label: 'Bluewave Components', x: 260, y: 175, fraud: false },
        { id: 'u1', type: 'ubo', label: 'Imran Qaisar (UBO)', x: 110, y: 80, fraud: false },
        { id: 'dev', type: 'device', label: 'Device fp 3a91…', x: 110, y: 270, fraud: false },
        { id: 'pay', type: 'payout', label: 'ACH ****4471', x: 410, y: 95, fraud: false },
        { id: 'b1', type: 'entity', label: 'Castle Vista LLC', x: 470, y: 220, fraud: true },
        { id: 'b2', type: 'entity', label: 'Orion Trade Co', x: 360, y: 305, fraud: true },
      ],
      edges: [
        { from: 'u1', to: 'm', relation: 'owns 70%' },
        { from: 'dev', to: 'm', relation: 'admin device' },
        { from: 'm', to: 'pay', relation: 'payout' },
        { from: 'pay', to: 'b1', relation: 'shared payout' },
        { from: 'dev', to: 'b2', relation: 'shared device' },
        { from: 'b1', to: 'b2', relation: 'prior ring' },
      ],
    },
    history: [
      { when: 'Today 09:12', label: 'Flagged for review by engine (tier: high)' },
      { when: 'Today 09:12', label: 'Network recurrence signal fired — payout match' },
      { when: 'Yesterday', label: 'Identity + document checks passed' },
      { when: '4 days ago', label: 'Merchant submitted onboarding application' },
    ],
    copilot: {
      suggestions: ['Why was this flagged?', 'Show the network links', 'Draft an RFI', 'What would change your recommendation?'],
      opening: [
        { t: "Here's why this merchant landed in review — and the evidence behind each signal." },
        { t: '\n\nI flagged Bluewave on two signals: ' },
        { t: '(1) the payout account links to 2 previously-banned sellers across the network', cite: 'sig-network' },
        { t: ', and (2) operating geo (PK) contradicts the registered US address', cite: 'sig-geo' },
        { t: '. Registry, sanctions and document checks all ' },
        { t: 'passed', cite: 'verdicts' },
        { t: " — this is a verified-real business showing fraud-front behavior.\n\nMy recommendation: " },
        { t: 'Decline', cite: 'risk-summary' },
        { t: '. The network recurrence is the kind of signal that rarely reverses on appeal.' },
      ],
      qa: [
        { match: ['device', 'history'], a: [{ t: 'The primary device fingerprint (3a91…) has been ' }, { t: 'reused across 4 onboarding attempts under 3 different business names', cite: 'sig-device' }, { t: ', and it co-occurs with Orion Trade Co — one of the banned entities in the graph.', cite: 'graph' }] },
        { match: ['payout', 'account', 'seen', 'elsewhere'], a: [{ t: 'Yes. ACH ****4471 is the ' }, { t: 'shared payout instrument', cite: 'sig-network' }, { t: ' between Bluewave and Castle Vista LLC, which was banned for triangulation fraud 8 months ago.', cite: 'graph' }] },
        { match: ['ubo', 'footprint', 'owner'], a: [{ t: "The UBOs (Imran Qaisar 70%, Sofia Mendel 30%) both ", cite: 'identity' }, { t: 'pass identity + liveness', cite: 'verdicts' }, { t: ". The risk isn't the people — it's the shared payout + device infrastructure they're operating on." }] },
        { match: ['whois', 'domain', 'age'], a: [{ t: 'Pulled WHOIS for bluewave-components.com: registered 21 days ago via a privacy proxy, registrar NameCheap. Domain age is inconsistent with the 6-year company registration — typical of a reactivated shell front.' }], action: 'whois' },
        { match: ['network', 'link', 'graph', 'show'], a: [{ t: "Opening the network graph — I've highlighted the two prior-fraud nodes in red. ", cite: 'graph' }, { t: 'Both connect to Bluewave through the payout and device, not through ownership.' }], action: 'graph' },
        { match: ['rfi', 'draft', 'request', 'info'], a: [{ t: "I've drafted an RFI requesting proof of operating address and a bank statement matching the registered entity. Review and edit before sending." }], action: 'rfi' },
        { match: ['change', 'recommendation', 'would'], a: [{ t: "Three things would move me off Decline: (1) the payout account is reassigned and re-verified against the registered entity, (2) admin logins originate from the US, and (3) the device fingerprint stops co-occurring with the banned cluster. Absent those, the network recurrence stands." }] },
      ],
    },
  },
  {
    id: 'MERCH-90455', name: 'Vertex Audio Gear', category: 'Consumer Audio',
    country: 'US', status: 'flagged', riskScore: 81, riskTier: 'high', flaggedAt: '6h ago', inQueue: '6h',
    tldr: 'High-tier: device fingerprint and login pattern match a known reseller ring; identity and sanctions checks clean.',
    reasonCodes: [RC.ring, RC.device],
    recommended: { action: 'request-info', text: 'Request info — ring linkage is strong but circumstantial; confirm device ownership before declining.' },
    identity: {
      businessName: 'Vertex Audio Gear LLC', ein: '88-1042277', registration: 'Active — Nevada',
      address: '4470 S Arville St, Las Vegas, NV 89103', operatingGeo: 'Las Vegas, NV / Sofia, BG (mixed)',
      ubos: [{ name: 'Daniel Royce', pct: 100, idStatus: 'Verified' }],
    },
    verdicts: {
      registry: { ...PASS, source: 'NV SoS' }, sanctions: { ...PASS, source: 'OFAC / EU / UN' },
      docLiveness: { ...PASS, source: 'Onfido' }, bank: { ...PASS, source: 'Plaid' },
    },
    signals: {
      network: { severity: 'medium', detail: 'Two soft links to a reseller ring via shared shipping aggregator.' },
      ring: { severity: 'high', detail: 'Device fingerprint clusters with 5 entities actioned as a coordinated ring in Q1.' },
      device: { severity: 'high', detail: 'Same browser + GPU fingerprint as 3 sibling applications filed within 48h.' },
      geo: { severity: 'low', detail: 'Logins split US / Bulgaria — plausible for a distributed team.' },
    },
    graph: {
      nodes: [
        { id: 'm', type: 'merchant', label: 'Vertex Audio Gear', x: 250, y: 180, fraud: false },
        { id: 'u1', type: 'ubo', label: 'Daniel Royce (UBO)', x: 110, y: 110, fraud: false },
        { id: 'dev', type: 'device', label: 'Device fp 7c20…', x: 250, y: 60, fraud: false },
        { id: 'r1', type: 'entity', label: 'Echo Resell Inc', x: 420, y: 110, fraud: true },
        { id: 'r2', type: 'entity', label: 'Pulse Audio Co', x: 420, y: 250, fraud: true },
        { id: 'pay', type: 'payout', label: 'ACH ****9920', x: 130, y: 270, fraud: false },
      ],
      edges: [
        { from: 'u1', to: 'm', relation: 'owns 100%' }, { from: 'dev', to: 'm', relation: 'device' },
        { from: 'dev', to: 'r1', relation: 'shared device' }, { from: 'dev', to: 'r2', relation: 'shared device' },
        { from: 'm', to: 'pay', relation: 'payout' }, { from: 'r1', to: 'r2', relation: 'prior ring' },
      ],
    },
    history: [
      { when: 'Today 06:40', label: 'Flagged for review by engine (tier: high)' },
      { when: 'Today 06:40', label: 'Ring linkage signal fired — device cluster' },
      { when: '2 days ago', label: 'Merchant submitted onboarding application' },
    ],
    copilot: {
      suggestions: ['Why was this flagged?', 'Show the network links', 'Is the device shared?', 'Draft an RFI'],
      opening: [
        { t: 'Vertex was flagged on ' }, { t: 'ring linkage', cite: 'sig-ring' },
        { t: ': the admin device fingerprint clusters with 5 entities we actioned as a coordinated reseller ring in Q1. ' },
        { t: 'Identity, sanctions, documents and bank all passed', cite: 'verdicts' },
        { t: '. Because the link is via shared device rather than shared payout, my recommendation is ' },
        { t: 'Request Info', cite: 'risk-summary' }, { t: ' to confirm device ownership before a decline.' },
      ],
      qa: [
        { match: ['device', 'shared', 'reuse'], a: [{ t: 'Yes — the same browser + GPU fingerprint (7c20…) ' }, { t: 'appears on 3 sibling applications filed within 48 hours', cite: 'sig-device' }, { t: ', and on two banned ring entities in the graph.', cite: 'graph' }] },
        { match: ['network', 'graph', 'link', 'show'], a: [{ t: "Here's the graph — Echo Resell and Pulse Audio (red) are the prior-ring nodes; both connect to Vertex only through the device.", cite: 'graph' }], action: 'graph' },
        { match: ['rfi', 'draft', 'request'], a: [{ t: "Drafted an RFI requesting device-ownership attestation and business-license documentation." }], action: 'rfi' },
      ],
    },
  },
  {
    id: 'MERCH-90478', name: 'Aurelia Home Goods', category: 'Home & Garden',
    country: 'US', status: 'flagged', riskScore: 58, riskTier: 'medium', flaggedAt: '1d ago', inQueue: '1d',
    tldr: 'Medium: onboarding velocity spike (8 catalog uploads in 1h) and a soft geo mismatch; everything else clean.',
    reasonCodes: [RC.velocity, RC.geo],
    recommended: { action: 'request-info', text: 'Request info — velocity is explainable; confirm catalog source.' },
    identity: {
      businessName: 'Aurelia Home Goods Inc', ein: '32-7741900', registration: 'Active — Texas',
      address: '900 Congress Ave, Austin, TX 78701', operatingGeo: 'Austin, TX / Manila, PH (support team)',
      ubos: [{ name: 'Grace Abara', pct: 60, idStatus: 'Verified' }, { name: 'Tomas Vela', pct: 40, idStatus: 'Verified' }],
    },
    verdicts: {
      registry: { ...PASS, source: 'TX SoS' }, sanctions: { ...PASS, source: 'OFAC / EU / UN' },
      docLiveness: { ...PASS, source: 'Onfido' }, bank: { ...PASS, source: 'Plaid' },
    },
    signals: {
      network: { severity: 'low', detail: 'No network recurrence.' },
      ring: { severity: 'low', detail: 'No ring linkage.' },
      device: { severity: 'low', detail: 'Single consistent device.' },
      geo: { severity: 'medium', detail: 'Support logins from Manila, PH; admin + payouts US-based.' },
    },
    graph: {
      nodes: [
        { id: 'm', type: 'merchant', label: 'Aurelia Home Goods', x: 250, y: 175, fraud: false },
        { id: 'u1', type: 'ubo', label: 'Grace Abara (UBO)', x: 110, y: 100, fraud: false },
        { id: 'u2', type: 'ubo', label: 'Tomas Vela (UBO)', x: 110, y: 250, fraud: false },
        { id: 'pay', type: 'payout', label: 'ACH ****2210', x: 410, y: 175, fraud: false },
      ],
      edges: [
        { from: 'u1', to: 'm', relation: 'owns 60%' }, { from: 'u2', to: 'm', relation: 'owns 40%' },
        { from: 'm', to: 'pay', relation: 'payout' },
      ],
    },
    history: [
      { when: 'Yesterday 14:02', label: 'Flagged for review by engine (tier: medium)' },
      { when: 'Yesterday 13:50', label: 'Onboarding velocity signal fired' },
      { when: '3 days ago', label: 'Merchant submitted onboarding application' },
    ],
    copilot: {
      suggestions: ['Why was this flagged?', 'Is this a real business?', 'Draft an RFI', 'Recommend an action'],
      opening: [
        { t: 'Aurelia is a ' }, { t: 'medium-tier flag', cite: 'risk-summary' },
        { t: ' driven by an onboarding velocity spike — 8 catalog uploads in one hour — plus a soft geo split (support team in Manila). ' },
        { t: 'All identity, sanctions, document and bank checks passed', cite: 'verdicts' },
        { t: '. No network or ring linkage. This reads as a legitimate business onboarding quickly; I lean Request Info to confirm the catalog source.' },
      ],
      qa: [
        { match: ['real', 'business', 'legit'], a: [{ t: 'Strong signals it is: ' }, { t: 'active TX registration, verified UBOs, clean bank and documents', cite: 'verdicts' }, { t: '. The only open question is the velocity spike.' }] },
        { match: ['rfi', 'draft', 'request'], a: [{ t: 'Drafted an RFI asking for the catalog data source and a business license.' }], action: 'rfi' },
        { match: ['recommend', 'action'], a: [{ t: 'Request Info, then likely Approve. The risk here is operational, not fraud-network.' }] },
      ],
    },
  },
  {
    id: 'MERCH-90501', name: 'Nordic Pet Supplies', category: 'Pet Supplies',
    country: 'SE', status: 'flagged', riskScore: 64, riskTier: 'medium', flaggedAt: '1d ago', inQueue: '1d',
    tldr: 'Medium: payout account previously seen on one inactive (not banned) seller; ownership structure partially opaque.',
    reasonCodes: [RC.payout, RC.uboOpaque],
    recommended: { action: 'request-info', text: 'Request info — clarify UBO chain and payout account history.' },
    identity: {
      businessName: 'Nordic Pet Supplies AB', ein: 'SE556677-1234', registration: 'Active — Sweden',
      address: 'Kungsgatan 12, 111 43 Stockholm, SE', operatingGeo: 'Stockholm, SE',
      ubos: [{ name: 'Elsa Lindqvist', pct: 51, idStatus: 'Verified' }, { name: 'Nordic Holding ApS', pct: 49, idStatus: 'Unverified — nested entity' }],
    },
    verdicts: {
      registry: { ...PASS, source: 'Bolagsverket' }, sanctions: { ...PASS, source: 'EU / UN / OFAC' },
      docLiveness: { ...PASS, source: 'Onfido' }, bank: { ...FLAG, source: 'Tink', note: 'Payout IBAN seen on 1 dormant seller account' },
    },
    signals: {
      network: { severity: 'medium', detail: 'Payout IBAN previously linked to a dormant (non-banned) seller.' },
      ring: { severity: 'low', detail: 'No ring linkage.' },
      device: { severity: 'low', detail: 'Single device, consistent.' },
      geo: { severity: 'low', detail: 'Consistent Stockholm geo.' },
    },
    graph: {
      nodes: [
        { id: 'm', type: 'merchant', label: 'Nordic Pet Supplies', x: 250, y: 175, fraud: false },
        { id: 'u1', type: 'ubo', label: 'Elsa Lindqvist (UBO)', x: 110, y: 100, fraud: false },
        { id: 'u2', type: 'entity', label: 'Nordic Holding ApS', x: 110, y: 255, fraud: false },
        { id: 'pay', type: 'payout', label: 'IBAN ****7781', x: 410, y: 130, fraud: false },
        { id: 'd1', type: 'entity', label: 'Baltic Pets (dormant)', x: 430, y: 260, fraud: false },
      ],
      edges: [
        { from: 'u1', to: 'm', relation: 'owns 51%' }, { from: 'u2', to: 'm', relation: 'owns 49%' },
        { from: 'm', to: 'pay', relation: 'payout' }, { from: 'pay', to: 'd1', relation: 'prior payout' },
      ],
    },
    history: [
      { when: 'Yesterday 11:20', label: 'Flagged for review by engine (tier: medium)' },
      { when: '5 days ago', label: 'Merchant submitted onboarding application' },
    ],
    copilot: {
      suggestions: ['Why was this flagged?', 'Is the payout account risky?', 'Summarize the UBO chain', 'Draft an RFI'],
      opening: [
        { t: 'Nordic Pet Supplies is a ' }, { t: 'medium flag', cite: 'risk-summary' },
        { t: ' on two soft signals: the payout IBAN was ' }, { t: 'previously used by a dormant — not banned — seller', cite: 'sig-network' },
        { t: ', and 49% of ownership sits behind a ' }, { t: 'nested holding company we could not fully verify', cite: 'identity' },
        { t: '. No fraud-ring linkage. I lean Request Info to clarify the ownership chain.' },
      ],
      qa: [
        { match: ['payout', 'risky', 'account'], a: [{ t: "The IBAN's only prior use was a dormant seller that was never banned", cite: 'sig-network' }, { t: ' — lower risk than a banned-seller link, but worth confirming it was a legitimate transfer.' }] },
        { match: ['ubo', 'chain', 'owner', 'summarize'], a: [{ t: 'Elsa Lindqvist holds 51% (verified). The remaining 49% is held by ' }, { t: 'Nordic Holding ApS, a Danish entity we could not pierce to a natural person', cite: 'identity' }, { t: '.' }] },
        { match: ['rfi', 'draft', 'request'], a: [{ t: 'Drafted an RFI requesting the UBO register for Nordic Holding ApS and payout-account history.' }], action: 'rfi' },
      ],
    },
  },
  // ============================ AWAITING INFO (rfi-sent) ============================
  {
    id: 'MERCH-90333', name: 'Sunrise Organic Foods', category: 'Grocery & Gourmet',
    country: 'US', status: 'rfi-sent', riskScore: 49, riskTier: 'medium', flaggedAt: '2d ago', inQueue: '2d waiting',
    tldr: 'Awaiting proof of operating address + bank statement; flagged on an address-of-record mismatch.',
    reasonCodes: [RC.geo, RC.docAge],
    recommended: { action: 'request-info', text: 'RFI sent — awaiting merchant response.' },
    identity: {
      businessName: 'Sunrise Organic Foods LLC', ein: '21-5589043', registration: 'Active — California',
      address: '55 Mission St, San Francisco, CA 94105', operatingGeo: 'Sacramento, CA',
      ubos: [{ name: 'Maria Delgado', pct: 100, idStatus: 'Verified' }],
    },
    verdicts: {
      registry: { ...PASS, source: 'CA SoS' }, sanctions: { ...PASS, source: 'OFAC / EU / UN' },
      docLiveness: { ...FLAG, source: 'Onfido', note: 'Utility bill older than 90 days' }, bank: { ...PASS, source: 'Plaid' },
    },
    signals: {
      network: { severity: 'low', detail: 'No network recurrence.' },
      ring: { severity: 'low', detail: 'No ring linkage.' },
      device: { severity: 'low', detail: 'Consistent device.' },
      geo: { severity: 'medium', detail: 'Registered SF, operating Sacramento — address of record may be stale.' },
    },
    graph: {
      nodes: [
        { id: 'm', type: 'merchant', label: 'Sunrise Organic Foods', x: 250, y: 175, fraud: false },
        { id: 'u1', type: 'ubo', label: 'Maria Delgado (UBO)', x: 110, y: 140, fraud: false },
        { id: 'pay', type: 'payout', label: 'ACH ****5512', x: 410, y: 175, fraud: false },
      ],
      edges: [{ from: 'u1', to: 'm', relation: 'owns 100%' }, { from: 'm', to: 'pay', relation: 'payout' }],
    },
    rfi: {
      requested: ['Proof of operating address (utility bill / lease, < 90 days)', 'Bank statement matching registered entity'],
      sentAt: '2 days ago', template: 'Proof of address',
      message: 'To complete verification, please provide a utility bill or bank statement dated within 90 days showing the registered business address.',
    },
    history: [
      { when: '2 days ago', label: 'RFI sent — proof of address + bank statement' },
      { when: '2 days ago', label: 'Decision: Request Info (reviewer: A. Okafor)' },
      { when: '3 days ago', label: 'Flagged for review (tier: medium)' },
    ],
    copilot: {
      suggestions: ['What did we request?', 'Why was this flagged?', 'Nudge the merchant', 'Summarize the case'],
      opening: [
        { t: 'Sunrise is currently ' }, { t: 'awaiting merchant response', cite: 'risk-summary' },
        { t: '. We requested proof of operating address and a bank statement after the registered SF address came back stale (utility bill > 90 days). ' },
        { t: 'No network or ring risk', cite: 'verdicts' }, { t: ' — this is a documentation gap, not a fraud signal.' },
      ],
      qa: [
        { match: ['request', 'what', 'asked'], a: [{ t: 'We requested two items: (1) proof of operating address under 90 days, and (2) a bank statement matching the registered entity.', cite: 'rfi' }] },
        { match: ['nudge', 'remind'], a: [{ t: "I can send a reminder nudge to the merchant's onboarding contact. Confirm and I'll log it to the audit trail." }] },
        { match: ['summarize', 'case'], a: [{ t: 'Verified-real CA business, single verified UBO, clean bank and sanctions. Only open item is a stale address-of-record — RFI in flight.' }] },
      ],
    },
  },
  {
    id: 'MERCH-90361', name: 'Meridian Apparel Co', category: 'Apparel & Accessories',
    country: 'GB', status: 'rfi-sent', riskScore: 55, riskTier: 'medium', flaggedAt: '4d ago', inQueue: '4d waiting',
    tldr: 'Awaiting UBO government ID; ownership over the 25% threshold could not be verified to a natural person.',
    reasonCodes: [RC.uboOpaque],
    recommended: { action: 'request-info', text: 'RFI sent — awaiting UBO identification.' },
    identity: {
      businessName: 'Meridian Apparel Co Ltd', ein: 'GB-09931277', registration: 'Active — United Kingdom',
      address: '14 Bevis Marks, London EC3A 7BA, UK', operatingGeo: 'London, UK',
      ubos: [{ name: 'James Whitfield', pct: 40, idStatus: 'Verified' }, { name: 'Undisclosed (35%)', pct: 35, idStatus: 'Unverified' }],
    },
    verdicts: {
      registry: { ...PASS, source: 'Companies House' }, sanctions: { ...PASS, source: 'OFAC / EU / UN' },
      docLiveness: { ...PASS, source: 'Onfido' }, bank: { ...PASS, source: 'TrueLayer' },
    },
    signals: {
      network: { severity: 'low', detail: 'No network recurrence.' },
      ring: { severity: 'low', detail: 'No ring linkage.' },
      device: { severity: 'low', detail: 'Consistent device.' },
      geo: { severity: 'low', detail: 'Consistent London geo.' },
    },
    graph: {
      nodes: [
        { id: 'm', type: 'merchant', label: 'Meridian Apparel Co', x: 250, y: 175, fraud: false },
        { id: 'u1', type: 'ubo', label: 'James Whitfield (UBO)', x: 110, y: 110, fraud: false },
        { id: 'u2', type: 'ubo', label: 'Undisclosed 35%', x: 110, y: 255, fraud: false },
        { id: 'pay', type: 'payout', label: 'IBAN ****3390', x: 410, y: 175, fraud: false },
      ],
      edges: [
        { from: 'u1', to: 'm', relation: 'owns 40%' }, { from: 'u2', to: 'm', relation: 'owns 35%' },
        { from: 'm', to: 'pay', relation: 'payout' },
      ],
    },
    rfi: {
      requested: ['Government-issued ID for the undisclosed 35% beneficial owner'],
      sentAt: '4 days ago', template: 'UBO government ID',
      message: 'To complete verification, please provide a government-issued photo ID for any beneficial owner holding 25% or more of the entity.',
    },
    history: [
      { when: '4 days ago', label: 'RFI sent — UBO government ID' },
      { when: '4 days ago', label: 'Decision: Request Info (reviewer: A. Okafor)' },
      { when: '6 days ago', label: 'Flagged for review (tier: medium)' },
    ],
    copilot: {
      suggestions: ['What did we request?', 'Why was this flagged?', 'Nudge the merchant'],
      opening: [
        { t: 'Meridian is ' }, { t: 'awaiting a UBO government ID', cite: 'rfi' },
        { t: '. 35% of ownership could not be verified to a natural person, which trips our beneficial-ownership threshold. ' },
        { t: 'All other checks passed', cite: 'verdicts' }, { t: '.' },
      ],
      qa: [
        { match: ['request', 'what', 'asked'], a: [{ t: 'We requested a government-issued photo ID for the undisclosed 35% beneficial owner.', cite: 'rfi' }] },
        { match: ['nudge', 'remind'], a: [{ t: "I can nudge the merchant's contact and log it. Confirm to proceed." }] },
      ],
    },
  },
  // ============================ READY TO DECIDE (rfi-responded) ============================
  {
    id: 'MERCH-90288', name: 'Cobalt Tools & Hardware', category: 'Tools & Hardware',
    country: 'US', status: 'rfi-responded', riskScore: 38, riskTier: 'low', flaggedAt: '5d ago', inQueue: 'responded 2h ago', newInfo: true,
    tldr: 'Merchant responded with current proof of address — the original geo flag is resolved. Ready to decide.',
    reasonCodes: [RC.geo],
    recommended: { action: 'approve', text: 'Approve — RFI response resolves the only open flag.' },
    identity: {
      businessName: 'Cobalt Tools & Hardware Inc', ein: '54-3320981', registration: 'Active — Ohio',
      address: '200 Public Sq, Cleveland, OH 44114', operatingGeo: 'Cleveland, OH',
      ubos: [{ name: 'Walter Boyd', pct: 100, idStatus: 'Verified' }],
    },
    verdicts: {
      registry: { ...PASS, source: 'OH SoS' }, sanctions: { ...PASS, source: 'OFAC / EU / UN' },
      docLiveness: { ...PASS, source: 'Onfido — refreshed' }, bank: { ...PASS, source: 'Plaid' },
    },
    signals: {
      network: { severity: 'low', detail: 'No network recurrence.' },
      ring: { severity: 'low', detail: 'No ring linkage.' },
      device: { severity: 'low', detail: 'Consistent device.' },
      geo: { severity: 'low', detail: 'Resolved — current utility bill confirms Cleveland operating address.' },
    },
    graph: {
      nodes: [
        { id: 'm', type: 'merchant', label: 'Cobalt Tools', x: 250, y: 175, fraud: false },
        { id: 'u1', type: 'ubo', label: 'Walter Boyd (UBO)', x: 110, y: 140, fraud: false },
        { id: 'pay', type: 'payout', label: 'ACH ****8830', x: 410, y: 175, fraud: false },
      ],
      edges: [{ from: 'u1', to: 'm', relation: 'owns 100%' }, { from: 'm', to: 'pay', relation: 'payout' }],
    },
    rfi: {
      requested: ['Proof of operating address (utility bill / lease, < 90 days)'],
      sentAt: '4 days ago', respondedAt: '2 hours ago', template: 'Proof of address',
      message: 'To complete verification, please provide a utility bill or bank statement dated within 90 days showing the registered business address.',
      response: { note: 'Merchant uploaded a utility bill dated this month showing the Cleveland address.', attachments: ['Dominion_Energy_bill_Jun2026.pdf', 'Lease_agreement_signed.pdf'] },
    },
    history: [
      { when: '2 hours ago', label: 'Merchant responded — 2 attachments' },
      { when: '4 days ago', label: 'RFI sent — proof of address' },
      { when: '6 days ago', label: 'Flagged for review (tier: low)' },
    ],
    copilot: {
      suggestions: ['Summarize the new info', 'Does it resolve the flag?', 'Approve this merchant', 'Show attachments'],
      opening: [
        { t: 'Good news — the merchant ' }, { t: 'responded 2 hours ago', cite: 'rfi' },
        { t: ' with a current utility bill and signed lease confirming the Cleveland operating address. That ' },
        { t: 'resolves the geo flag', cite: 'sig-geo' }, { t: ' that put Cobalt in review. All other checks remain clean. My recommendation: ' },
        { t: 'Approve', cite: 'risk-summary' }, { t: '.' },
      ],
      qa: [
        { match: ['summarize', 'new', 'info', 'response'], a: [{ t: 'The merchant uploaded two documents: a Dominion Energy utility bill dated this month and a signed lease, both showing the registered Cleveland address.', cite: 'rfi' }] },
        { match: ['resolve', 'flag', 'does'], a: [{ t: 'Yes. The only open flag was a stale address-of-record; the current bill ' }, { t: 'fully resolves it', cite: 'sig-geo' }, { t: '. No residual risk signals.' }] },
        { match: ['approve'], a: [{ t: 'I can execute the approval and write the reason to the audit log. Confirm to proceed.' }], action: 'approve' },
        { match: ['attachment', 'show', 'document'], a: [{ t: 'Attachments on file: Dominion_Energy_bill_Jun2026.pdf and Lease_agreement_signed.pdf.', cite: 'rfi' }] },
      ],
    },
  },
  {
    id: 'MERCH-90299', name: 'Lotus Beauty Collective', category: 'Beauty & Personal Care',
    country: 'US', status: 'rfi-responded', riskScore: 52, riskTier: 'medium', flaggedAt: '6d ago', inQueue: 'responded 1d ago', newInfo: true,
    tldr: 'Merchant responded but the bank statement does not match the registered entity — flag only partially resolved.',
    reasonCodes: [RC.payout, RC.docAge],
    recommended: { action: 'request-info', text: 'Re-request — submitted statement is for a different account holder.' },
    identity: {
      businessName: 'Lotus Beauty Collective LLC', ein: '46-7782301', registration: 'Active — Florida',
      address: '101 E Flagler St, Miami, FL 33131', operatingGeo: 'Miami, FL',
      ubos: [{ name: 'Priya Nair', pct: 100, idStatus: 'Verified' }],
    },
    verdicts: {
      registry: { ...PASS, source: 'FL SoS' }, sanctions: { ...PASS, source: 'OFAC / EU / UN' },
      docLiveness: { ...PASS, source: 'Onfido' }, bank: { ...FLAG, source: 'Plaid', note: 'Statement account holder ≠ registered entity' },
    },
    signals: {
      network: { severity: 'low', detail: 'No network recurrence.' },
      ring: { severity: 'low', detail: 'No ring linkage.' },
      device: { severity: 'low', detail: 'Consistent device.' },
      geo: { severity: 'low', detail: 'Consistent Miami geo.' },
    },
    graph: {
      nodes: [
        { id: 'm', type: 'merchant', label: 'Lotus Beauty', x: 250, y: 175, fraud: false },
        { id: 'u1', type: 'ubo', label: 'Priya Nair (UBO)', x: 110, y: 140, fraud: false },
        { id: 'pay', type: 'payout', label: 'ACH ****1190', x: 410, y: 175, fraud: false },
      ],
      edges: [{ from: 'u1', to: 'm', relation: 'owns 100%' }, { from: 'm', to: 'pay', relation: 'payout' }],
    },
    rfi: {
      requested: ['Bank statement matching registered entity'],
      sentAt: '5 days ago', respondedAt: '1 day ago', template: 'Bank statement',
      message: 'Please provide a recent bank statement showing the registered business name as the account holder.',
      response: { note: 'Merchant uploaded a statement, but the account holder is a personal name, not the registered LLC.', attachments: ['bank_statement_redacted.pdf'] },
    },
    history: [
      { when: '1 day ago', label: 'Merchant responded — 1 attachment (mismatch)' },
      { when: '5 days ago', label: 'RFI sent — bank statement' },
      { when: '6 days ago', label: 'Flagged for review (tier: medium)' },
    ],
    copilot: {
      suggestions: ['Summarize the new info', 'Does it resolve the flag?', 'Re-request the document', 'Recommend an action'],
      opening: [
        { t: 'Lotus ' }, { t: 'responded 1 day ago', cite: 'rfi' },
        { t: ', but the submitted bank statement lists a ' }, { t: 'personal account holder, not the registered LLC', cite: 'verdict-bank' },
        { t: '. The payout-match flag is therefore only partially resolved. I recommend re-requesting a statement in the business name.' },
      ],
      qa: [
        { match: ['summarize', 'new', 'info', 'response'], a: [{ t: 'The merchant uploaded one bank statement, but the account holder name is personal rather than the registered LLC — a mismatch.', cite: 'rfi' }] },
        { match: ['resolve', 'flag', 'does'], a: [{ t: 'Not fully. ' }, { t: 'The account-holder name still differs from the registered entity', cite: 'verdict-bank' }, { t: ', so the payout question is open.' }] },
        { match: ['re-request', 're request', 'request', 'again'], a: [{ t: "Drafted a follow-up RFI asking for a statement showing the registered LLC as account holder." }], action: 'rfi' },
        { match: ['recommend', 'action'], a: [{ t: 'Re-request the corrected statement before deciding. Not a decline — likely an account-titling oversight.' }] },
      ],
    },
  },
  // ============================ DECLINED / APPEALS (declined) ============================
  {
    id: 'MERCH-90102', name: 'Pinnacle Electronics Hub', category: 'Electronics & Components',
    country: 'US', status: 'declined', riskScore: 78, riskTier: 'high', flaggedAt: '12d ago', inQueue: 'declined 9d ago',
    tldr: 'Declined for ring linkage — device + payout matched a 5-entity reseller ring. Merchant has appealed.',
    reasonCodes: [RC.ring, RC.payout],
    recommended: { action: 'decline', text: 'Prior decline stands unless appeal introduces new evidence.' },
    appeal: { note: 'Merchant claims the shared device was a leased fulfillment workstation, not common ownership.', filedAt: '1 day ago' },
    identity: {
      businessName: 'Pinnacle Electronics Hub LLC', ein: '11-9043771', registration: 'Active — New Jersey',
      address: '1 Journal Sq, Jersey City, NJ 07306', operatingGeo: 'Jersey City, NJ',
      ubos: [{ name: 'Victor Hale', pct: 100, idStatus: 'Verified' }],
    },
    verdicts: {
      registry: { ...PASS, source: 'NJ SoS' }, sanctions: { ...PASS, source: 'OFAC / EU / UN' },
      docLiveness: { ...PASS, source: 'Onfido' }, bank: { ...FLAG, source: 'Plaid', note: 'Payout shared with ringed entity' },
    },
    signals: {
      network: { severity: 'high', detail: 'Payout instrument shared with a banned ring entity.' },
      ring: { severity: 'high', detail: 'Device clusters with a 5-entity reseller ring.' },
      device: { severity: 'high', detail: 'Shared workstation fingerprint across ring.' },
      geo: { severity: 'low', detail: 'Consistent NJ geo.' },
    },
    graph: {
      nodes: [
        { id: 'm', type: 'merchant', label: 'Pinnacle Electronics', x: 250, y: 180, fraud: false },
        { id: 'u1', type: 'ubo', label: 'Victor Hale (UBO)', x: 110, y: 110, fraud: false },
        { id: 'dev', type: 'device', label: 'Workstation fp 5b…', x: 250, y: 60, fraud: false },
        { id: 'pay', type: 'payout', label: 'ACH ****6614', x: 120, y: 270, fraud: false },
        { id: 'r1', type: 'entity', label: 'Summit Resell (banned)', x: 420, y: 110, fraud: true },
        { id: 'r2', type: 'entity', label: 'Apex Gadgets (banned)', x: 420, y: 250, fraud: true },
      ],
      edges: [
        { from: 'u1', to: 'm', relation: 'owns 100%' }, { from: 'dev', to: 'm', relation: 'device' },
        { from: 'm', to: 'pay', relation: 'payout' }, { from: 'dev', to: 'r1', relation: 'shared device' },
        { from: 'pay', to: 'r2', relation: 'shared payout' }, { from: 'r1', to: 'r2', relation: 'prior ring' },
      ],
    },
    decision: { actor: 'A. Okafor', action: 'Declined', reason: 'Ring linkage via shared device + payout with banned entities.', when: '9 days ago' },
    history: [
      { when: '1 day ago', label: 'Merchant filed appeal' },
      { when: '9 days ago', label: 'Decision: Declined (reviewer: A. Okafor)' },
      { when: '12 days ago', label: 'Flagged for review (tier: high)' },
    ],
    copilot: {
      suggestions: ['Why was this declined?', 'What does the appeal claim?', 'Reopen the case', 'Show the network links'],
      opening: [
        { t: 'Pinnacle was ' }, { t: 'declined 9 days ago', cite: 'risk-summary' },
        { t: ' for ring linkage — its device and payout both matched a 5-entity reseller ring with two banned members. ' },
        { t: 'The merchant has now appealed', cite: 'history' }, { t: ', claiming the shared device was a leased fulfillment workstation. If you reopen, I can re-evaluate against that claim.' },
      ],
      qa: [
        { match: ['why', 'declined', 'decline'], a: [{ t: 'The decline reason on record: ' }, { t: 'ring linkage via shared device + payout with banned entities Summit Resell and Apex Gadgets.', cite: 'graph' }] },
        { match: ['appeal', 'claim', 'what'], a: [{ t: 'The appeal claims the shared device was a ' }, { t: 'leased fulfillment workstation, not common ownership', cite: 'history' }, { t: '. That would explain the device link but not the shared payout instrument.' }] },
        { match: ['reopen', 're-open'], a: [{ t: 'I can reopen this case and return it to Needs Review carrying the appeal context. Confirm to proceed.' }], action: 'reopen' },
        { match: ['network', 'graph', 'link', 'show'], a: [{ t: 'Showing the ring — Summit Resell and Apex Gadgets (red) are the banned nodes; Pinnacle links to both via device and payout.', cite: 'graph' }], action: 'graph' },
      ],
    },
  },
  {
    id: 'MERCH-90150', name: 'Garden State Crafts', category: 'Arts & Crafts',
    country: 'US', status: 'declined', riskScore: 71, riskTier: 'high', flaggedAt: '15d ago', inQueue: 'declined 11d ago',
    tldr: 'Declined for failed document + liveness check; submitted ID was a known template forgery.',
    reasonCodes: [RC.sanctionsNr, RC.docAge],
    recommended: { action: 'decline', text: 'Decline stands — document forgery is a hard fail.' },
    appeal: null,
    identity: {
      businessName: 'Garden State Crafts LLC', ein: '22-6610934', registration: 'Dissolved — New Jersey',
      address: '550 Broad St, Newark, NJ 07102', operatingGeo: 'Unknown (VPN)',
      ubos: [{ name: 'Unknown', pct: 100, idStatus: 'Failed' }],
    },
    verdicts: {
      registry: { ...FAIL, source: 'NJ SoS', note: 'Entity dissolved 2023' }, sanctions: { ...FLAG, source: 'OFAC', note: 'Near-match on UBO name' },
      docLiveness: { ...FAIL, source: 'Onfido', note: 'Known template forgery' }, bank: { ...FAIL, source: 'Plaid', note: 'Could not verify' },
    },
    signals: {
      network: { severity: 'medium', detail: 'Weak link to a prior chargeback cluster.' },
      ring: { severity: 'low', detail: 'No confirmed ring.' },
      device: { severity: 'medium', detail: 'VPN-masked device.' },
      geo: { severity: 'high', detail: 'Origin masked via commercial VPN.' },
    },
    graph: {
      nodes: [
        { id: 'm', type: 'merchant', label: 'Garden State Crafts', x: 250, y: 175, fraud: false },
        { id: 'dev', type: 'device', label: 'VPN device', x: 110, y: 110, fraud: false },
        { id: 'pay', type: 'payout', label: 'Prepaid card', x: 410, y: 175, fraud: true },
      ],
      edges: [{ from: 'dev', to: 'm', relation: 'device' }, { from: 'm', to: 'pay', relation: 'payout' }],
    },
    decision: { actor: 'R. Bauer', action: 'Declined', reason: 'Document forgery (hard fail) + dissolved registration.', when: '11 days ago' },
    history: [
      { when: '11 days ago', label: 'Decision: Declined (reviewer: R. Bauer)' },
      { when: '15 days ago', label: 'Flagged for review (tier: high)' },
    ],
    copilot: {
      suggestions: ['Why was this declined?', 'Could this be reopened?', 'Summarize the case'],
      opening: [
        { t: 'Garden State Crafts was ' }, { t: 'declined 11 days ago', cite: 'risk-summary' },
        { t: ' on a hard fail: the submitted ID matched a ' }, { t: 'known template forgery', cite: 'verdict-doc' },
        { t: ', the registration was ' }, { t: 'dissolved in 2023', cite: 'verdict-registry' },
        { t: ', and there was a sanctions near-match. No appeal on file. This is not a borderline case.' },
      ],
      qa: [
        { match: ['why', 'declined', 'decline'], a: [{ t: 'Document forgery plus a dissolved registration — both hard fails.', cite: 'verdicts' }] },
        { match: ['reopen', 'could', 're-open'], a: [{ t: 'It can be reopened, but absent new authentic documents the decline would stand. I would not recommend reopening without a fresh, verifiable ID.' }] },
        { match: ['summarize', 'case'], a: [{ t: 'Dissolved entity, forged ID, sanctions near-match, VPN-masked origin. A clear decline with no mitigating signals.' }] },
      ],
    },
  },
  // ============================ APPROVED (approved) ============================
  {
    id: 'MERCH-89740', name: 'Evergreen Wellness', category: 'Health & Wellness',
    country: 'US', status: 'approved', riskScore: 19, riskTier: 'low', flaggedAt: '20d ago', inQueue: 'approved 18d ago',
    tldr: 'Clean profile — all checks passed, no network risk. Approved and under standard monitoring.',
    reasonCodes: [],
    recommended: { action: 'approve', text: 'Approved — no open risk.' },
    identity: {
      businessName: 'Evergreen Wellness Inc', ein: '33-2090114', registration: 'Active — Oregon',
      address: '1000 SW Broadway, Portland, OR 97205', operatingGeo: 'Portland, OR',
      ubos: [{ name: 'Hannah Cole', pct: 100, idStatus: 'Verified' }],
    },
    verdicts: {
      registry: { ...PASS, source: 'OR SoS' }, sanctions: { ...PASS, source: 'OFAC / EU / UN' },
      docLiveness: { ...PASS, source: 'Onfido' }, bank: { ...PASS, source: 'Plaid' },
    },
    signals: {
      network: { severity: 'low', detail: 'No network recurrence.' }, ring: { severity: 'low', detail: 'No ring linkage.' },
      device: { severity: 'low', detail: 'Consistent device.' }, geo: { severity: 'low', detail: 'Consistent Portland geo.' },
    },
    graph: {
      nodes: [
        { id: 'm', type: 'merchant', label: 'Evergreen Wellness', x: 250, y: 175, fraud: false },
        { id: 'u1', type: 'ubo', label: 'Hannah Cole (UBO)', x: 110, y: 140, fraud: false },
        { id: 'pay', type: 'payout', label: 'ACH ****7050', x: 410, y: 175, fraud: false },
      ],
      edges: [{ from: 'u1', to: 'm', relation: 'owns 100%' }, { from: 'm', to: 'pay', relation: 'payout' }],
    },
    monitoringAlert: null,
    decision: { actor: 'A. Okafor', action: 'Approved', reason: 'All checks clean, no network risk.', when: '18 days ago' },
    history: [
      { when: '18 days ago', label: 'Decision: Approved (reviewer: A. Okafor)' },
      { when: '18 days ago', label: 'Onboarded — standard monitoring enabled' },
      { when: '20 days ago', label: 'Flagged for review (tier: low)' },
    ],
    copilot: {
      suggestions: ['Summarize the case', 'Any monitoring alerts?', "Why was this approved?"],
      opening: [
        { t: 'Evergreen Wellness was ' }, { t: 'approved 18 days ago', cite: 'risk-summary' },
        { t: ' with a clean profile — all four verdicts passed and no network or ring signals. ' },
        { t: 'No monitoring alerts have fired', cite: 'history' }, { t: ' since onboarding.' },
      ],
      qa: [
        { match: ['summarize', 'case'], a: [{ t: 'Low-risk Oregon business, single verified owner, all checks clean. Approved and quiet under monitoring.' }] },
        { match: ['monitoring', 'alert'], a: [{ t: 'None. Evergreen has had no monitoring alerts since onboarding.', cite: 'history' }] },
        { match: ['why', 'approved'], a: [{ t: 'All identity, sanctions, document and bank checks passed with no network recurrence.', cite: 'verdicts' }] },
      ],
    },
  },
  {
    id: 'MERCH-89812', name: 'Harbor Books & Media', category: 'Books & Media',
    country: 'US', status: 'approved', riskScore: 24, riskTier: 'low', flaggedAt: '22d ago', inQueue: 'approved 19d ago',
    tldr: 'Clean profile — minor velocity at onboarding, since normalized. Approved, monitoring nominal.',
    reasonCodes: [],
    recommended: { action: 'approve', text: 'Approved — no open risk.' },
    identity: {
      businessName: 'Harbor Books & Media LLC', ein: '27-8830012', registration: 'Active — Massachusetts',
      address: '1 Faneuil Hall Sq, Boston, MA 02109', operatingGeo: 'Boston, MA',
      ubos: [{ name: 'Owen Frasier', pct: 100, idStatus: 'Verified' }],
    },
    verdicts: {
      registry: { ...PASS, source: 'MA SoS' }, sanctions: { ...PASS, source: 'OFAC / EU / UN' },
      docLiveness: { ...PASS, source: 'Onfido' }, bank: { ...PASS, source: 'Plaid' },
    },
    signals: {
      network: { severity: 'low', detail: 'No network recurrence.' }, ring: { severity: 'low', detail: 'No ring linkage.' },
      device: { severity: 'low', detail: 'Consistent device.' }, geo: { severity: 'low', detail: 'Consistent Boston geo.' },
    },
    graph: {
      nodes: [
        { id: 'm', type: 'merchant', label: 'Harbor Books', x: 250, y: 175, fraud: false },
        { id: 'u1', type: 'ubo', label: 'Owen Frasier (UBO)', x: 110, y: 140, fraud: false },
        { id: 'pay', type: 'payout', label: 'ACH ****4408', x: 410, y: 175, fraud: false },
      ],
      edges: [{ from: 'u1', to: 'm', relation: 'owns 100%' }, { from: 'm', to: 'pay', relation: 'payout' }],
    },
    monitoringAlert: null,
    decision: { actor: 'A. Okafor', action: 'Approved', reason: 'Clean checks; onboarding velocity normalized.', when: '19 days ago' },
    history: [
      { when: '19 days ago', label: 'Decision: Approved (reviewer: A. Okafor)' },
      { when: '22 days ago', label: 'Flagged for review (tier: low)' },
    ],
    copilot: {
      suggestions: ['Summarize the case', 'Any monitoring alerts?'],
      opening: [
        { t: 'Harbor Books & Media was ' }, { t: 'approved 19 days ago', cite: 'risk-summary' },
        { t: '. The only onboarding signal was a brief velocity spike that has since normalized. No monitoring alerts.' },
      ],
      qa: [
        { match: ['summarize', 'case'], a: [{ t: 'Low-risk Boston business, single verified owner, all checks clean.' }] },
        { match: ['monitoring', 'alert'], a: [{ t: 'No monitoring alerts since onboarding.', cite: 'history' }] },
      ],
    },
  },
  {
    id: 'MERCH-89903', name: 'Atlas Fitness Equipment', category: 'Sporting Goods',
    country: 'US', status: 'approved', riskScore: 31, riskTier: 'low', flaggedAt: '28d ago', inQueue: 'approved 25d ago',
    tldr: 'Approved clean — but a monitoring alert fired this week: a new payout account links to a recently-flagged seller.',
    reasonCodes: [RC.payout],
    recommended: { action: 'approve', text: 'Monitoring alert active — consider Re-flag for re-review.' },
    identity: {
      businessName: 'Atlas Fitness Equipment Inc', ein: '45-1180277', registration: 'Active — Colorado',
      address: '1144 15th St, Denver, CO 80202', operatingGeo: 'Denver, CO',
      ubos: [{ name: 'Marcus Reed', pct: 100, idStatus: 'Verified' }],
    },
    verdicts: {
      registry: { ...PASS, source: 'CO SoS' }, sanctions: { ...PASS, source: 'OFAC / EU / UN' },
      docLiveness: { ...PASS, source: 'Onfido' }, bank: { ...FLAG, source: 'Plaid', note: 'New payout account added post-approval' },
    },
    signals: {
      network: { severity: 'medium', detail: 'New payout account (added 25 days post-approval) links to a seller flagged last week.' },
      ring: { severity: 'low', detail: 'No ring linkage.' },
      device: { severity: 'low', detail: 'Consistent device.' },
      geo: { severity: 'low', detail: 'Consistent Denver geo.' },
    },
    graph: {
      nodes: [
        { id: 'm', type: 'merchant', label: 'Atlas Fitness', x: 250, y: 180, fraud: false },
        { id: 'u1', type: 'ubo', label: 'Marcus Reed (UBO)', x: 110, y: 110, fraud: false },
        { id: 'pay', type: 'payout', label: 'ACH ****2277 (new)', x: 410, y: 110, fraud: false },
        { id: 'x1', type: 'entity', label: 'Summit Gym Co (flagged)', x: 430, y: 250, fraud: true },
      ],
      edges: [
        { from: 'u1', to: 'm', relation: 'owns 100%' }, { from: 'm', to: 'pay', relation: 'new payout' },
        { from: 'pay', to: 'x1', relation: 'shared payout' },
      ],
    },
    monitoringAlert: { label: 'New payout account links to a seller flagged last week', severity: 'medium', when: '2 days ago' },
    decision: { actor: 'A. Okafor', action: 'Approved', reason: 'Clean at onboarding.', when: '25 days ago' },
    history: [
      { when: '2 days ago', label: 'Monitoring alert: payout account recurrence' },
      { when: '25 days ago', label: 'Decision: Approved (reviewer: A. Okafor)' },
      { when: '28 days ago', label: 'Flagged for review (tier: low)' },
    ],
    copilot: {
      suggestions: ['What changed?', 'Show the network links', 'Re-flag for review', 'Summarize the case'],
      opening: [
        { t: 'Atlas was approved 25 days ago clean — but a ' }, { t: 'monitoring alert fired 2 days ago', cite: 'history' },
        { t: '. The merchant added a new payout account that now ' }, { t: 'links to Summit Gym Co, a seller flagged last week', cite: 'sig-network' },
        { t: '. This is exactly the post-onboarding drift monitoring is for — I recommend a Re-flag for re-review.' },
      ],
      qa: [
        { match: ['changed', 'what', 'new'], a: [{ t: 'After approval, the merchant added ' }, { t: 'a new payout account (ACH ****2277) that shares an instrument with a recently-flagged seller', cite: 'sig-network' }, { t: '.' }] },
        { match: ['network', 'graph', 'link', 'show'], a: [{ t: 'Showing the link — Summit Gym Co (red) shares the new payout account with Atlas.', cite: 'graph' }], action: 'graph' },
        { match: ['re-flag', 're flag', 'reflag', 'review'], a: [{ t: 'I can re-flag Atlas and route it back to Needs Review with the monitoring context attached. Confirm to proceed.' }], action: 'reflag' },
        { match: ['summarize', 'case'], a: [{ t: 'Clean Denver business at onboarding; a post-approval payout change introduced a fresh network link. Monitoring caught it.' }] },
      ],
    },
  },
];

// ---- portfolio-level figures ----
const PORTFOLIO = {
  verifiedPeriod: 4182, automationRate: 97.3, passRate: 91.4,
  autoApproved: 3712, autoBlocked: 318, humanTouched: 152,
  riskDist: [ // last 7 days, stacked by tier
    { day: 'Mon', low: 410, medium: 22, high: 6 },
    { day: 'Tue', low: 488, medium: 31, high: 9 },
    { day: 'Wed', low: 521, medium: 26, high: 5 },
    { day: 'Thu', low: 463, medium: 35, high: 11 },
    { day: 'Fri', low: 602, medium: 41, high: 8 },
    { day: 'Sat', low: 280, medium: 14, high: 3 },
    { day: 'Sun', low: 247, medium: 18, high: 7 },
  ],
};

// ---- policies (shallow surface) ----
const POLICIES = [
  { tier: 'High', geo: 'Global', autoAction: 'Auto-Block', threshold: '≥ 80', fourEyes: true, rules: 12 },
  { tier: 'High', geo: 'US / CA', autoAction: 'Route to review', threshold: '70–79', fourEyes: true, rules: 9 },
  { tier: 'Medium', geo: 'Global', autoAction: 'Route to review', threshold: '45–69', fourEyes: false, rules: 14 },
  { tier: 'Low', geo: 'Global', autoAction: 'Auto-Approve', threshold: '< 45', fourEyes: false, rules: 7 },
  { tier: 'High', geo: 'High-risk geos', autoAction: 'Auto-Block', threshold: '≥ 65', fourEyes: true, rules: 11 },
];

export const DATA = { MERCHANTS, PORTFOLIO, POLICIES };
