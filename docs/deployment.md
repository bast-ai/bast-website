# Deployment Notes

## Shape

- Source of truth: GitHub repo `bast-ai/bast-website` (confirm owner).
- Host: **GitHub Pages**, served from the built `dist/`.
- Build + publish: `.github/workflows/deploy.yml` (GitHub Actions) on push to
  `main` or manual `workflow_dispatch`. It runs `pnpm verify` with production
  env, then uploads `dist/` and deploys to Pages.
- Custom domain: `www.bast.ai`, pinned by `src/CNAME`.
- No containers, nginx, ECR, or DuploCloud. See the decision note:
  [decisions/2026-07-06-github-pages-hosting.md](./decisions/2026-07-06-github-pages-hosting.md).

## GoDaddy DNS

Do not change GoDaddy DNS until the GitHub Pages custom domain is configured.

- `www.bast.ai` → CNAME → `bast-ai.github.io`
- `bast.ai` (apex) → A records `185.199.108.153`, `185.199.109.153`,
  `185.199.110.153`, `185.199.111.153`
- GitHub Pages redirects `bast.ai → www.bast.ai` automatically once both resolve.
- Turn on **Enforce HTTPS** after the cert provisions.

Full sequence: [deployment-runbook.md](./deployment-runbook.md).

## GA4

Reuse the existing Bast GA4 property. Set the GitHub Actions repository
variable:

```
GA_MEASUREMENT_ID=G-XXXXXXXXXX
```

Do not reuse the Beth Rudden site measurement id (`G-FL8JCB0PXZ`);
`scripts/check.mjs` fails the build if it appears.

## BastCare public metrics

`src/assets/data/bastcare-metrics.json` is a published JSON data feed, served at
`https://www.bast.ai/assets/data/bastcare-metrics.json`. It uses schema v2 and
carries one all-time count, `successfulSummaries`. It has no token totals, no
daily series, and no internal URLs, database names, or personal data.
`scripts/check.mjs` validates the source file and the built
`dist/assets/data/bastcare-metrics.json` against schema v2 on every build.

No page loads the feed. `scripts/build.mjs` writes the summary count and its
Mountain Time date into the static HTML for the homepage and `/bastcare/`.
The `/bastcare/` counter panel and the browser-side
metrics loading stay removed.

The private `growth_metrics` publisher job publishes the feed daily. Its single
source of truth is `bastai_analytics.growth_metrics`. The job commits updates to
`src/assets/data/bastcare-metrics.json` directly to `main` with a fine-grained
GitHub token. That push triggers `.github/workflows/deploy.yml`, which builds
and publishes the site.

The old CareLoop collector (`scripts/collect-bastcare-metrics.py`,
`scripts/run-bastcare-metrics.sh`) and `.github/workflows/bastcare-metrics.yml`
are retired and removed.
