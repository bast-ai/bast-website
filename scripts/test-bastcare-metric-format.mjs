import assert from "node:assert/strict";
import { access, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { bastCareMetricsV2Errors, formatBastCareSummaryCounter } from "./bastcare-metrics-schema.mjs";

// The BastCare metrics JSON is published again as a schema v2 data feed with
// successfulSummaries only. The reviews JSON, the browser fetch, and the
// /bastcare/ counter panel stay removed (Wave 1, Dec 29, 2026).
const root = new URL("../", import.meta.url);
const site = await readFile(new URL("src/assets/site.js", root), "utf8");
const bastcare = await readFile(new URL("src/bastcare/index.html", root), "utf8");

const valid = {
  schemaVersion: 2,
  generatedAt: "2026-12-30T09:40:00Z",
  period: { kind: "all-time", startsAt: null, endsAt: "2026-12-30T06:59:59Z" },
  metrics: { successfulSummaries: 472 },
};
const clone = () => structuredClone(valid);

async function missing(rel) {
  try {
    await access(new URL(rel, root));
    return false;
  } catch {
    return true;
  }
}

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await walk(full));
    else out.push(full);
  }
  return out;
}

test("committed metrics feed matches schema v2", async () => {
  const source = JSON.parse(await readFile(new URL("src/assets/data/bastcare-metrics.json", root), "utf8"));
  assert.deepEqual(bastCareMetricsV2Errors(source), []);
  assert.equal(await missing("dist/assets/data/bastcare-metrics.json"), false, "run pnpm build first");
  const built = JSON.parse(await readFile(new URL("dist/assets/data/bastcare-metrics.json", root), "utf8"));
  assert.deepEqual(bastCareMetricsV2Errors(built), []);
  assert.deepEqual(built, source);
});

test("schema v2 accepts a valid payload, zero, and fractional seconds", () => {
  assert.deepEqual(bastCareMetricsV2Errors(valid), []);
  const zero = clone();
  zero.metrics.successfulSummaries = 0;
  assert.deepEqual(bastCareMetricsV2Errors(zero), []);
  const fraction = clone();
  fraction.generatedAt = "2026-12-30T09:40:00.123Z";
  assert.deepEqual(bastCareMetricsV2Errors(fraction), []);
});

test("schema v2 rejects extra top-level keys and a daily series", () => {
  const extra = clone();
  extra.daily = [];
  assert.notDeepEqual(bastCareMetricsV2Errors(extra), []);
  const series = clone();
  series.series = [{ date: "2026-12-29", successfulSummaries: 3 }];
  assert.notDeepEqual(bastCareMetricsV2Errors(series), []);
  const internal = clone();
  internal.source = "bastai_analytics.growth_metrics";
  assert.notDeepEqual(bastCareMetricsV2Errors(internal), []);
});

test("schema v2 rejects token fields and other metric keys", () => {
  for (const field of ["totalTokens", "inputTokens", "outputTokens", "cachedTokens",
    "summariesWithTokenUsage", "summariesWithoutTokenUsage"]) {
    const doc = clone();
    doc.metrics[field] = 1;
    assert.notDeepEqual(bastCareMetricsV2Errors(doc), [], field);
  }
  const onlyTokens = clone();
  onlyTokens.metrics = { totalTokens: 10 };
  assert.notDeepEqual(bastCareMetricsV2Errors(onlyTokens), []);
});

test("schema v2 rejects non-integer, negative, or non-numeric counts", () => {
  for (const value of [1.5, -1, "472", null, true, Number.NaN]) {
    const doc = clone();
    doc.metrics.successfulSummaries = value;
    assert.notDeepEqual(bastCareMetricsV2Errors(doc), [], String(value));
  }
});

test("schema v2 rejects the old schema version and non-numeric versions", () => {
  for (const value of [1, 3, "2", null]) {
    const doc = clone();
    doc.schemaVersion = value;
    assert.notDeepEqual(bastCareMetricsV2Errors(doc), [], String(value));
  }
});

test("schema v2 rejects bad timestamps and period shapes", () => {
  for (const value of ["2026-12-30T09:40:00+00:00", "2026-12-30 09:40:00Z", "2026-02-30T00:00:00Z",
    "2026-12-30T24:00:00Z", "yesterday", 1767087600, null]) {
    const generated = clone();
    generated.generatedAt = value;
    assert.notDeepEqual(bastCareMetricsV2Errors(generated), [], String(value));
    const ends = clone();
    ends.period.endsAt = value;
    assert.notDeepEqual(bastCareMetricsV2Errors(ends), [], String(value));
  }
  const kind = clone();
  kind.period.kind = "daily";
  assert.notDeepEqual(bastCareMetricsV2Errors(kind), []);
  const starts = clone();
  starts.period.startsAt = "2026-01-01T00:00:00Z";
  assert.notDeepEqual(bastCareMetricsV2Errors(starts), []);
  const extraPeriod = clone();
  extraPeriod.period.timezone = "UTC";
  assert.notDeepEqual(bastCareMetricsV2Errors(extraPeriod), []);
  for (const value of [null, [], "x", 2]) {
    assert.notDeepEqual(bastCareMetricsV2Errors(value), []);
    const noPeriod = clone();
    noPeriod.period = value;
    assert.notDeepEqual(bastCareMetricsV2Errors(noPeriod), []);
    const noMetrics = clone();
    noMetrics.metrics = value;
    assert.notDeepEqual(bastCareMetricsV2Errors(noMetrics), []);
  }
});

test("public reviews JSON is not published", async () => {
  assert.equal(await missing("src/assets/data/bastcare-reviews.json"), true);
});

test("retired CareLoop collector and metrics workflow stay removed", async () => {
  for (const rel of ["scripts/collect-bastcare-metrics.py", "scripts/run-bastcare-metrics.sh",
    "scripts/test_collect_bastcare_metrics.py", ".github/workflows/bastcare-metrics.yml"]) {
    assert.equal(await missing(rel), true, rel);
  }
});

test("site behavior does not fetch metrics or reviews JSON", () => {
  assert.equal(site.includes("bastcare-metrics.json"), false);
  assert.equal(site.includes("bastcare-reviews.json"), false);
  assert.equal(site.includes("initBastCareMetrics"), false);
});

test("no published page or script loads the metrics feed", async () => {
  const dist = new URL("dist/", root).pathname;
  for (const file of await walk(dist)) {
    if (!/\.(html|js)$/.test(file)) continue;
    const contents = await readFile(file, "utf8");
    for (const needle of ["bastcare-metrics.json", "initBastCareMetrics", "data-bastcare-metrics"]) {
      assert.equal(contents.includes(needle), false, `${needle} in ${path.relative(dist, file)}`);
    }
  }
});

test("BastCare page has no token or summary counters", () => {
  assert.equal(bastcare.includes("data-bastcare-metrics"), false);
  assert.equal(bastcare.includes("Input tokens processed"), false);
  assert.equal(bastcare.includes("Output tokens generated"), false);
});

test("BastCare reviews are static HTML with the carousel", () => {
  assert.equal((bastcare.match(/class="bastcare-review-card"/g) || []).length, 5);
  assert.equal(bastcare.includes("data-review-track"), true);
  assert.equal(site.includes("setupBastCareReviewCarousel"), true);
  assert.equal(bastcare.includes("on the App Store"), true);
});

test("summary counter formats counts and Mountain Time dates", () => {
  assert.deepEqual(formatBastCareSummaryCounter(valid), { count: "472", updatedDate: "Dec 29, 2026" });

  const summer = clone();
  summer.period.endsAt = "2026-07-01T05:59:59Z";
  summer.metrics.successfulSummaries = 1234567;
  assert.deepEqual(formatBastCareSummaryCounter(summer), { count: "1,234,567", updatedDate: "Jun 30, 2026" });

  const midnight = clone();
  midnight.period.endsAt = "2026-12-30T07:00:00Z";
  midnight.metrics.successfulSummaries = 0;
  assert.deepEqual(formatBastCareSummaryCounter(midnight), { count: "0", updatedDate: "Dec 30, 2026" });

  const invalid = clone();
  invalid.metrics.successfulSummaries = 1.5;
  assert.throws(() => formatBastCareSummaryCounter(invalid), /Invalid BastCare metrics schema v2/);
  const extra = clone();
  extra.metrics.totalTokens = 10;
  assert.throws(() => formatBastCareSummaryCounter(extra), /Invalid BastCare metrics schema v2/);
});

test("homepage and BastCare page contain the static summary counter", async () => {
  const source = JSON.parse(await readFile(new URL("src/assets/data/bastcare-metrics.json", root), "utf8"));
  const counter = formatBastCareSummaryCounter(source);
  for (const rel of ["index.html", "bastcare/index.html"]) {
    const html = await readFile(new URL("dist/" + rel, root), "utf8");
    assert.equal(html.includes("__BASTCARE_SUMMARIES_COUNT__"), false, rel);
    assert.equal(html.includes("__BASTCARE_SUMMARIES_UPDATED_DATE__"), false, rel);
    const section = html.match(/<section class="summary-counter-section"[\s\S]*?<\/section>/)?.[0];
    assert.ok(section, rel);
    assert.ok(section.includes('<p class="summary-counter-value">' + counter.count + "</p>"), rel);
    assert.ok(section.includes("Updated daily (through <span class=\"summary-counter-day\">" + counter.updatedDate + "</span>)."), rel);
    assert.ok(section.includes('href="/download/"'), rel);
  }
});
