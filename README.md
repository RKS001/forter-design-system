# Forter KYB Dashboard — interactive prototype

A static, client-side prototype of the Forter KYB (Know Your Business) dashboard.
Everything runs in the browser — no server or build step.

## View it live

Hosted with GitHub Pages: open the repo's Pages URL
(`https://<your-username>.github.io/<repo-name>/`).

## Run it locally

Because it uses ES module imports, it must be served over http (not opened as a `file://`):

```bash
python3 -m http.server 8000
# then open http://localhost:8000/
```

## What's here

- `index.html` — the dashboard (entry point)
- `support.js` — the prototype runtime
- `kyb-data.js` — mock data
- `uploads/` — assets
- `project/` — the original design handoff bundle (source), kept for reference
