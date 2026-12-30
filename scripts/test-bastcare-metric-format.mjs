import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

// Wave 1 (Dec 29, 2026): the raw metrics and reviews JSON files and the
// BastCare token counters left the public site. Reviews and the App Store
// rating are rendered into the HTML at build time.
const site = await readFile(new URL("../src/assets/site.js", import.meta.url), "utf8");
const bastcare = await readFile(new URL("../src/bastcare/index.html", import.meta.url), "utf8");

async function missing(rel) {
  try {
    await access(new URL(rel, import.meta.url));
    return false;
  } catch {
    return true;
  }
}

test("public metrics JSON is not published", async () => {
  assert.equal(await missing("../src/assets/data/bastcare-metrics.json"), true);
});

test("public reviews JSON is not published", async () => {
  assert.equal(await missing("../src/assets/data/bastcare-reviews.json"), true);
});

test("site behavior does not fetch metrics or reviews JSON", () => {
  assert.equal(site.includes("bastcare-metrics.json"), false);
  assert.equal(site.includes("bastcare-reviews.json"), false);
  assert.equal(site.includes("initBastCareMetrics"), false);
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
