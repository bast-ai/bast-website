import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { isValidDownloadTarget, mainAppStoreUrl as main } from "./download-redirect.mjs";

const html = await readFile(new URL("../dist/download/index.html", import.meta.url), "utf8");
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

function visit(search, { campaigns, defaultTarget, consent = null } = {}) {
  let code = script;
  if (campaigns || defaultTarget) {
    const config = { defaultTarget: defaultTarget || main, campaigns: campaigns || {} };
    code = code.replace(/const config = .*;/, "const config = " + JSON.stringify(config) + ";");
  }
  const redirects = [];
  const created = [];
  const refresh = new Map();
  const button = new Map();
  const listeners = new Map();
  const window = {
    location: { search, replace: (url) => redirects.push(url) },
    localStorage: {
      getItem: (key) => key === "bast_cookie_consent" ? consent : null,
    },
  };
  const document = {
    querySelector: () => ({ setAttribute: (key, value) => refresh.set(key, value) }),
    getElementById: () => ({ setAttribute: (key, value) => button.set(key, value) }),
    addEventListener: (name, callback) => listeners.set(name, callback),
    createElement: (name) => { created.push(name); return {}; },
    head: { appendChild: (element) => created.push(element) },
  };
  vm.runInNewContext(code, { window, document, URL, URLSearchParams });
  assert.equal(redirects.length, 1);
  listeners.get("DOMContentLoaded")();
  assert.equal(refresh.get("content"), "0; url=" + redirects[0]);
  assert.equal(button.get("href"), redirects[0]);
  assert.deepEqual(created, []);
  return redirects[0];
}

test("download redirect uses the main BastCare listing", () => {
  for (const consent of [null, "necessary", "analytics"]) {
    assert.equal(visit("", { consent }), main);
  }
  assert.equal((html.match(/<script\b/g) || []).length, 1);
  assert.doesNotMatch(html, /googletagmanager|google-analytics|analytics-consent|gtag\(/);
});

test("named campaigns select their configured destination", () => {
  const event = main + "?eventid=1234567890&pt=123456";
  const campaigns = { caregiver: event };
  assert.equal(visit("?c=caregiver", { campaigns }), event + "&mt=8&ct=caregiver");
  assert.equal(visit("?c=unknown", { campaigns }), main + "?mt=8&ct=unknown");
  assert.equal(visit("?c=__proto__"), main + "?mt=8&ct=proto");
  assert.equal(visit("?c=constructor"), main + "?mt=8&ct=constructor");
  assert.equal(visit("", { defaultTarget: event }), event);
});

test("campaign attribution is sanitized and preserves configured parameters", () => {
  assert.equal(visit("?utm_source=linkedin"), main + "?mt=8&ct=linkedin");
  assert.equal(visit("?utm_campaign=spring%20launch&c=other&utm_source=x"), main + "?mt=8&ct=spring-launch");
  assert.equal(visit("?utm_campaign=person%40example.com&utm_source=newsletter"), main + "?mt=8&ct=newsletter");
  assert.equal(visit("?utm_campaign=" + "a".repeat(80)), main + "?mt=8&ct=" + "a".repeat(30));
  assert.equal(visit("?redirect=https%3A%2F%2Fexample.com&url=javascript%3Aalert(1)"), main);
  assert.equal(visit("?utm_campaign=spring", { defaultTarget: main + "?ct=configured" }), main + "?ct=configured");
  assert.equal(
    visit("?utm_campaign=spring", { defaultTarget: main + "?eventid=1234567890&mt=8" }),
    main + "?eventid=1234567890&mt=8&ct=spring",
  );
});

test("download destinations reject broken, foreign, and expired links", () => {
  assert.equal(isValidDownloadTarget(main), true);
  assert.equal(isValidDownloadTarget(main + "?eventid=1234567890"), true);
  for (const value of [
    "https://apps.apple.com/app/bastcare",
    main + "?eventid=6830210433",
    main + "?eventid=%36830210433",
    main + "?eventid=",
    main.replace("https:", "http:"),
    main.replace("apps.apple.com", "apps.apple.com.example.com"),
    main + "0",
    "https://example.com/",
    "javascript:alert(1)",
    main + "?ct=</script>",
    "",
    null,
  ]) assert.equal(isValidDownloadTarget(value), false, String(value));
});

test("download configuration is not published as a separate file", async () => {
  await assert.rejects(access(new URL("../dist/data/download-redirect.json", import.meta.url)));
  await assert.rejects(access(new URL("../dist/download-redirect.json", import.meta.url)));
});
