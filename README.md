# Root Cause Classifier (Static App)

A lightweight, shareable Root Cause (RC) classifier for Deel Support workflows.

## What it does

- Paste a chat or email thread
- Click **Analyze**
- Get a **Primary Root Cause** with:
  - Why it applies
  - Why close alternatives don't apply
  - QA Risk (Low/Medium/High)
- Choose output format via dropdown:
  - Zendesk Internal Note
  - Jira Root Cause
  - Plain Structured (JSON)
- Copy output with one click
- Save / load / update / delete cases (stored in browser localStorage)

## Files

- `index.html` – UI
- `style.css` – Dark-mode styling
- `script.js` – Rules engine + formatting + localStorage

## Deploy (GitHub + Netlify)

1. Create a new GitHub repo and upload these files to the repo root.
2. In Netlify: **Add new site → Import from Git**
3. Select your repo and deploy.
4. Netlify will publish the site as a static app.

## Updating the Root Causes

Open `script.js` and add more rules in the `RC_RULES` array.
Keep rules high-signal and deterministic to stay QA-safe.
