# Bast Website

Source for the public Bast AI website.

This repo is intentionally small: static HTML, CSS, and JavaScript; a tiny
Node build script; and a GitHub Actions workflow that publishes to GitHub Pages.

## Structure

- `src/` - source HTML, CSS, JavaScript, and assets (`src/CNAME` pins the domain)
- `scripts/` - local build and repository checks
- `.github/workflows/` - GitHub Actions build + Pages deploy
- `docs/deployment*.md` - DNS and GitHub Pages deployment runbooks
- `docs/decisions/` - lightweight decision records

Internal working material (the public-claims ledger, vendor reviews, drafts,
and metrics operating notes) lives in the private `bast-ai/ai-workspace` repo
under `website/`, not here.

## Local Development

```bash
pnpm install
pnpm verify
pnpm preview
```

Then open `http://localhost:8080`.

## BastCare download link

`https://www.bast.ai/download/` opens BastCare in the App Store.
`data/download-redirect.json` sets the destination: edit `defaultTarget` to
change it for every visitor, or set `campaigns` to map a name such as
`"caregiver"` to another BastCare App Store URL for `/download/?c=caregiver`.
Verify the new App Store URL before deploying through `main`.

`utm_campaign`, `c`, or `utm_source` (in that order) is forwarded to Apple as
`ct`. For App Store Connect campaign analytics, include Bast's provider token
(`pt`) from an App Store Connect campaign link in the configured destination.
The download page itself loads no analytics.

## Analytics

Analytics are opt-in. GA4 does not load unless a visitor chooses "Allow
analytics." Use a dedicated Bast GA4 web stream measurement ID, not the
Beth Rudden site ID.

The build defaults to Bast's current GA4 stream:

```text
G-0D3N068YJH
```

To change it without editing code, set the GitHub Actions repository variable
`GA_MEASUREMENT_ID`. For a local test or one-off override, pass:

```bash
GA_MEASUREMENT_ID=G-0D3N068YJH pnpm build
```

## Deployment Shape

- GitHub is the source of truth.
- `.github/workflows/pr-ci.yml` runs the full site and BastCare metrics checks on every pull request to `main`.
- `.github/workflows/deploy.yml` refreshes BastCare's public App Store review
  snapshot, builds the static site with `pnpm verify`, and publishes `dist/`.
- It runs on push to `main` and on manual request. The App Store refresh is
  best-effort: if Apple's feed fails, the build keeps the last committed
  snapshot and Pages still publishes. Counts stay off the browser.
- `www.bast.ai` points at Pages via GoDaddy DNS; `src/CNAME` pins the domain.

Set the `GA_MEASUREMENT_ID` repository variable before the production deploy.
See `docs/deployment-runbook.md` for the full cutover sequence.
