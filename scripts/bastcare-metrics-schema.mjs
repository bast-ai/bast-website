// Schema v2 for the published BastCare metrics data feed
// (src/assets/data/bastcare-metrics.json, served at
// /assets/data/bastcare-metrics.json). The feed carries one all-time count,
// successfulSummaries, and nothing else: no token totals, no daily series,
// and no internal URLs, database names, or personal data.
//
// {
//   "schemaVersion": 2,
//   "generatedAt": "2026-12-30T09:40:00Z",
//   "period": { "kind": "all-time", "startsAt": null, "endsAt": "2026-12-30T06:59:59Z" },
//   "metrics": { "successfulSummaries": 472 }
// }

const TOP_LEVEL_KEYS = ["generatedAt", "metrics", "period", "schemaVersion"];
const PERIOD_KEYS = ["endsAt", "kind", "startsAt"];
const METRIC_KEYS = ["successfulSummaries"];

// ISO-8601 UTC with seconds, optional fractional seconds, ending in Z.
const UTC_TIMESTAMP = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?Z$/;

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function sameKeys(value, expected) {
  if (!isPlainObject(value)) return false;
  const keys = Object.keys(value).sort();
  return keys.length === expected.length && keys.every((key, i) => key === expected[i]);
}

export function isUtcTimestamp(value) {
  if (typeof value !== "string") return false;
  const match = UTC_TIMESTAMP.exec(value);
  if (!match) return false;
  const [, y, mo, d, h, mi, s] = match.map(Number);
  if (mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59 || s > 59) return false;
  const date = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

// Returns a list of problems. An empty list means the document is valid.
export function bastCareMetricsV2Errors(document) {
  const errors = [];
  if (!isPlainObject(document)) return ["document must be a JSON object"];

  if (!sameKeys(document, TOP_LEVEL_KEYS)) {
    errors.push(`top-level keys must be exactly ${TOP_LEVEL_KEYS.join(", ")} (found ${Object.keys(document).sort().join(", ")})`);
  }
  if (document.schemaVersion !== 2) errors.push("schemaVersion must be 2");
  if (!isUtcTimestamp(document.generatedAt)) {
    errors.push("generatedAt must be an ISO-8601 UTC timestamp ending in Z");
  }

  const period = document.period;
  if (!sameKeys(period, PERIOD_KEYS)) {
    errors.push(`period keys must be exactly ${PERIOD_KEYS.join(", ")}`);
  }
  if (isPlainObject(period)) {
    if (period.kind !== "all-time") errors.push('period.kind must be "all-time"');
    if (period.startsAt !== null) errors.push("period.startsAt must be null");
    if (!isUtcTimestamp(period.endsAt)) {
      errors.push("period.endsAt must be an ISO-8601 UTC timestamp ending in Z");
    }
  }

  const metrics = document.metrics;
  if (!sameKeys(metrics, METRIC_KEYS)) {
    errors.push("metrics must contain exactly successfulSummaries (no token fields)");
  }
  if (isPlainObject(metrics)) {
    const count = metrics.successfulSummaries;
    if (!Number.isInteger(count) || count < 0) {
      errors.push("metrics.successfulSummaries must be a non-negative integer");
    }
  }
  return errors;
}

export function assertBastCareMetricsV2(document, label) {
  const errors = bastCareMetricsV2Errors(document);
  if (errors.length) {
    throw new Error(`Invalid BastCare metrics schema v2 feed (${label}): ${errors.join("; ")}`);
  }
}

export function formatBastCareSummaryCounter(document, label = "src/assets/data/bastcare-metrics.json") {
  assertBastCareMetricsV2(document, label);
  return {
    count: document.metrics.successfulSummaries.toLocaleString("en-US"),
    updatedDate: new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Denver",
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(new Date(document.period.endsAt)),
  };
}
