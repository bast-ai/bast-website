import { createHash } from "node:crypto";
import { access, readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { isValidDownloadTarget, validateDownloadRedirect } from "./download-redirect.mjs";
import { assertBastCareMetricsV2 } from "./bastcare-metrics-schema.mjs";

const root = process.cwd();
const distDir = path.join(root, "dist");
const requiredFiles = [
  "download/index.html",
  "index.html",
  "principles.html",
  "manifesto/index.html",
  "assets/manifesto.css",
  "assets/manifesto.js",
  "assets/manifesto/data-belonging-periwinkle-organic.png",
  "assets/manifesto/data-belonging-periwinkle-organic.gif",
  "assets/manifesto/robert-w-beth-manifesto-retold.pdf",
  "manifesto/part-ii/index.html",
  "manifesto/part-ii/original/index.html",
  "assets/manifesto/part-ii/rosetta-stone.jpg",
  "assets/manifesto/part-ii/rosetta-stone-share.jpg",
  "assets/manifesto/part-ii/gripsholm-lion.jpg",
  "assets/manifesto/part-ii/leibniz-unicorn.png",
  "assets/manifesto/part-ii/grace-hopper.jpg",
  "assets/manifesto/part-ii/eniac-jennings-bilas.jpg",
  "assets/manifesto/part-ii/san-clemente-mithraeum.jpg",
  "404.html",
  "privacy.html",
  "robots.txt",
  "sitemap.xml",
  "assets/styles.css",
  "assets/platform.css",
  "assets/site.js",
  "assets/analytics-consent.js",
  "assets/bast-logo.svg",
  "assets/og/bast-share.png",
  "assets/bastcare/screens/careteam-build-51.jpg",
  "assets/bastcare/screens/home-1-0-9.jpg",
  "assets/bastcare/screens/visits-1-0-9.jpg",
  "assets/bastcare/screens/summary-1-0-9.jpg",
  "assets/bastcare/screens/translate-1-0-9.jpg",
  "assets/bastcare/screens/export-1-0-9.jpg",
  "assets/bastcare/screens/share-1-0-9.jpg",
  "assets/bastcare/screens/share-review-1-0-9.jpg",
  "assets/bastcare/screens/shared-1-0-9.jpg",
  "assets/bastcare/media/bastcare-walkthrough-captioned.mp4",
  "assets/bastcare/media/bastcare-walkthrough-poster.jpg",
  "assets/bastcare/media/bastcare-promo.mp4",
  "assets/bastcare/media/bastcare-promo-square.mp4",
  "assets/bastcare/media/bastcare-promo-poster.jpg",
  "assets/bast-narrative.pdf",
  "assets/bast-narrative-cover.png",
  "advisory/index.html",
  ".nojekyll",
  ".well-known/apple-app-site-association",
  "careteam/invite/index.html",
  "platform/index.html",
  "demos/index.html",
  "pilot/index.html",
  "assets/pilot/pilot.css",
  "assets/pilot/beth-and-sister.webp",
  "assets/pilot/beth-and-sister.jpg",
  "bastcare/index.html",
  "bastcare/privacy/index.html",
  "bastcare/privacy-faq/index.html",
  "bastcare/processors/index.html",
  "bastcare/support/index.html",
  "bastcare/terms/index.html",
  "bastcare/delete-account/index.html",
  "bastcare/architecture/index.html",
  "llms.txt",
  "faq/index.html",
  "team/index.html",
  "about/index.html",
  "frames/index.html",
  "frames/claim-level-source-grounding/index.html",
  "frames/zero-tolerance-ai-output-architecture/index.html",
  "evidence/index.html",
  "market/index.html",
  "2026/index.html",
  "assets/market.css",
  "assets/evidence.css",
  "assets/evidence.js",
  "assets/data/library.json",
];

const forbidden = [
  "G-FL8JCB0PXZ",
  "hello@profa.mail",
  "__GA_MEASUREMENT_ID__",
  "__GA_MEASUREMENT_ID_DISPLAY__",
  "__SITE_ENV__",
  "__SITE_URL__",
  "__ROBOTS_META__",
  "__BASTCARE_VERSION__",
  "__BASTCARE_RATING_AVERAGE__",
  "__BASTCARE_RATING_COUNT_LABEL__",
  "__BASTCARE_WRITTEN_REVIEW_COUNT_LABEL__",
  // Wrong legal entity name – the registered entity is "Bast, Inc." (decision 2026-08-28).
  "Bast AI, Inc.",
  // Public review handles reduce credibility and are intentionally omitted from site output.
  "yessireebob",
  "Circe-QQ",
  "TaylorMcLemore",
  "Ghent Dalgliesh",
  "wipkmm",
  "MapleFan2",
];

async function exists(relPath) {
  await access(path.join(distDir, relPath));
}

async function collectFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...await collectFiles(fullPath));
    } else {
      files.push(fullPath);
    }
  }
  return files;
}

function assertIncludes(contents, needle, label) {
  if (!contents.includes(needle)) {
    throw new Error(`Missing ${label}`);
  }
}

function assertExcludes(contents, needle, label) {
  if (contents.includes(needle)) {
    throw new Error(`Unexpected ${label}`);
  }
}

function assertBalancedCssBlocks(contents, label) {
  let depth = 0;
  let quote = null;
  let escaped = false;
  let inComment = false;

  for (let index = 0; index < contents.length; index += 1) {
    const character = contents[index];
    const next = contents[index + 1];
    if (inComment) {
      if (character === "*" && next === "/") {
        inComment = false;
        index += 1;
      }
      continue;
    }
    if (quote) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === quote) quote = null;
      continue;
    }
    if (character === "/" && next === "*") {
      inComment = true;
      index += 1;
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === "{") {
      depth += 1;
    } else if (character === "}") {
      depth -= 1;
      if (depth < 0) throw new Error(`Unbalanced ${label}: unexpected closing brace`);
    }
  }

  if (inComment || quote || depth !== 0) {
    throw new Error(`Unbalanced ${label}: unterminated CSS block, comment, or string`);
  }
}

function extractPrimaryNav(contents, label) {
  const match = contents.match(/<nav class="site-nav[^"]*" aria-label="Primary">([\s\S]*?)<\/nav>/);
  if (!match) throw new Error(`Missing primary navigation on ${label} page`);
  return match[1];
}

async function assertNoWeb3FormsInSrc() {
  const srcDir = path.join(root, "src");
  const files = await collectFiles(srcDir);
  for (const file of files) {
    const contents = await readFile(file);
    if (contents.toString("latin1").toLowerCase().includes("web3forms")) {
      throw new Error(`web3forms found in ${path.relative(root, file)}`);
    }
  }
}

await assertNoWeb3FormsInSrc();

for (const file of requiredFiles) {
  await exists(file);
}

const indexHtml = await readFile(path.join(distDir, "index.html"), "utf8");
const platformHtml = await readFile(path.join(distDir, "platform/index.html"), "utf8");
const principlesHtml = await readFile(path.join(distDir, "principles.html"), "utf8");
const privacyHtml = await readFile(path.join(distDir, "privacy.html"), "utf8");
const advisoryArchiveStub = await readFile(path.join(distDir, "advisory/index.html"), "utf8");
const analyticsConsentJs = await readFile(path.join(distDir, "assets/analytics-consent.js"), "utf8");
const siteJs = await readFile(path.join(distDir, "assets/site.js"), "utf8");
const siteCss = await readFile(path.join(distDir, "assets/styles.css"), "utf8");
const platformCss = await readFile(path.join(distDir, "assets/platform.css"), "utf8");
const evidenceHtml = await readFile(path.join(distDir, "evidence/index.html"), "utf8");
const evidenceJs = await readFile(path.join(distDir, "assets/evidence.js"), "utf8");
const evidenceCss = await readFile(path.join(distDir, "assets/evidence.css"), "utf8");
assertBalancedCssBlocks(siteCss, "site stylesheet");
assertBalancedCssBlocks(platformCss, "platform stylesheet");
assertBalancedCssBlocks(evidenceCss, "evidence stylesheet");
assertIncludes(siteCss, ".outcome-stat .case-badge", "readable homepage case-study badge override");
// App Store rating snapshot lives outside src/ so it is never published.
const bastcareReviews = JSON.parse(await readFile(
  path.join(root, "data/bastcare-reviews/snapshot.json"), "utf8"));
const appleAssociation = await readFile(
  path.join(distDir, ".well-known/apple-app-site-association"), "utf8");
const careteamInvite = await readFile(
  path.join(distDir, "careteam/invite/index.html"), "utf8");
const faqHtmlForPlus = await readFile(path.join(distDir, "faq/index.html"), "utf8");
const bastcareHome = await readFile(
  path.join(distDir, "bastcare/index.html"), "utf8");
const bastcarePrivacy = await readFile(
  path.join(distDir, "bastcare/privacy/index.html"), "utf8");
const bastcarePrivacyFaq = await readFile(
  path.join(distDir, "bastcare/privacy-faq/index.html"), "utf8");
const bastcareProcessors = await readFile(
  path.join(distDir, "bastcare/processors/index.html"), "utf8");
const bastcareSupport = await readFile(
  path.join(distDir, "bastcare/support/index.html"), "utf8");
const bastcareTerms = await readFile(
  path.join(distDir, "bastcare/terms/index.html"), "utf8");
const bastcareDeleteAccount = await readFile(
  path.join(distDir, "bastcare/delete-account/index.html"), "utf8");
const bastcareArchitecture = await readFile(
  path.join(distDir, "bastcare/architecture/index.html"), "utf8");
const sitemapXml = await readFile(path.join(distDir, "sitemap.xml"), "utf8");

assertIncludes(indexHtml, '<body class="home-page">', "homepage editorial style scope");
function assertGlobalHeader(contents, label) {
  const primaryNav = extractPrimaryNav(contents, label);
  const primaryLinkCount = (primaryNav.match(/<a\b/g) || []).length;
  if (primaryLinkCount !== 9) {
    throw new Error(`Expected exactly nine primary links on ${label} page; found ${primaryLinkCount}`);
  }
  const NAV_LINKS = [
    ["/market/", "Why ontology"],
    ["/about/#timeline-title", "Since 2022"],
    ["/bastcare/", "BastCare"],
    ["/pilot/", "Founding partners"],
    ["/evidence/", "Evidence library"],
    ["/platform/", "Platform"],
    ["/manifesto/", "Manifesto"],
    ["https://apps.apple.com/us/app/bastcare/id6789669565", "Download BastCare"],
    ["https://bookings.cloud.microsoft/book/MeetwithBethRudden@bast.ai/?ismsaljsauthenabled", "Book a demo"],
  ];
  for (const [href, text] of NAV_LINKS) {
    assertIncludes(primaryNav, `href="${href}"`, `${text} primary link on ${label} page`);
    assertIncludes(primaryNav, text, `${text} primary label on ${label} page`);
  }
  assertIncludes(primaryNav, 'data-lead-type="bastcare_demo" data-lead-placement="site-header">Book a demo</a>', `header demo button tracking on ${label} page`);
  for (const legacyLabel of ["How it works", "Offerings", "Principles", "Investors", "Advisory", "Contact", ">Demos<"]) {
    assertExcludes(primaryNav, legacyLabel, `${legacyLabel} primary link on ${label} page`);
  }
}
for (const [contents, label] of [
  [indexHtml, "home"],
  [platformHtml, "platform"],
  [bastcareHome, "BastCare"],
  [bastcarePrivacy, "BastCare privacy"],
  [evidenceHtml, "evidence"],
]) {
  assertGlobalHeader(contents, label);
}

const requiredHomepageSnippets = [
  {
    label: "homepage contact form",
    needle: 'data-contact-form',
  },
  {
    label: "homepage contact name field",
    needle: 'id="cf-name"',
  },
  {
    label: "principles from nature link",
    needle: 'href="/principles.html"',
  },
  {
    label: "BastCare summary gallery",
    needle: 'class="offering-summary-gallery"',
  },
  {
    label: "homepage defined-terms screen",
    needle: "translate-1-0-9.jpg",
  },
  {
    label: "homepage sharing screen",
    needle: "share-1-0-9.jpg",
  },
  {
    label: "homepage CareTeam screen",
    needle: "careteam-build-51.jpg",
  },
  {
    label: "homepage evidence library action",
    needle: 'href="/evidence/">Read the evidence library</a>',
  },
  {
    label: "homepage MCP heading",
    needle: "Agents and tools run on Bast.",
  },
  {
    label: "dedicated Bast Platform homepage link",
    needle: 'href="/platform/"',
  },
  {
    label: "homepage BastCare App Store action",
    needle: 'data-app-store-placement="bast-home-offering"',
  },
  {
    label: "homepage download wording",
    needle: ">Download BastCare, free to try right now</a>",
  },
  {
    label: "homepage consent wording",
    needle: "asks for consent before it records",
  },
  {
    label: "homepage Lurie Cancer Center",
    needle: "Lurie Cancer Center at Northwestern",
  },
  {
    label: "homepage DVC card",
    needle: "Offline-ready medical guidance that shows its source.",
  },
  {
    label: "homepage newsletter Substack link",
    needle: 'href="https://bastai.substack.com"',
  },
];
const replacedHomepageSnippets = [
  {
    label: "old admin dashboard demo video",
    needle: 'data-video-id="nS74QjwSHQA"',
  },
  {
    label: "old chat and admin console demo video",
    needle: 'data-video-id="Q-j02Y1AHEw"',
  },
  {
    label: "old My Visits homepage screen",
    needle: "/assets/bastcare/screens/visits.webp",
  },
  {
    label: "old visit summary homepage screen",
    needle: "/assets/bastcare/screens/summary.webp",
  },
  {
    label: "old sharing preview homepage screen",
    needle: "/assets/bastcare/screens/share-preview.webp",
  },
  {
    label: "homepage technical-frame promotion",
    needle: 'href="/frames/claim-level-source-grounding/"',
  },
  {
    label: "homepage zero-tolerance frame promotion",
    needle: 'href="/frames/zero-tolerance-ai-output-architecture/"',
  },
  {
    label: "old homepage Platform control-path diagram",
    needle: 'class="platform-system-figure offering-platform-figure"',
  },
  {
    label: "homepage narrative summary screen",
    needle: "summary-build-51.jpg",
  },
  {
    label: "homepage export screen",
    needle: "export-1-0-9.jpg",
  },
  {
    label: "homepage share-preview screen",
    needle: "share-preview-build-51.jpg",
  },
  {
    label: "homepage sharing-settings screen with account email and Plus",
    needle: "sharing-settings-build-51.jpg",
  },
  {
    label: "homepage console interaction-log screenshot",
    needle: "admin-interaction-log.jpg",
  },
  {
    label: "homepage console analytics screenshot",
    needle: "admin-usage-analytics.jpg",
  },
  {
    label: "homepage console heading",
    needle: "Questions and answers, kept.",
  },
  {
    label: "homepage fictional-visit caption",
    needle: "fictional visit",
  },
  {
    label: "homepage paid R&D headline",
    needle: "Years of paid",
  },
  {
    label: "homepage paid R&D wording",
    needle: "paid R&D",
  },
  {
    label: "homepage paid R&D entity",
    needle: "paid R&amp;D",
  },
  {
    label: "homepage medical-device line",
    needle: "BastCare is not a medical device",
  },
  {
    label: "homepage client-funded wording",
    needle: "clients have funded",
  },
  {
    label: "homepage proof section id",
    needle: 'id="proof"',
  },
  {
    label: "homepage proof class",
    needle: "home-proof",
  },
  {
    label: "homepage proof eyebrow",
    needle: ">Proof<",
  },
  {
    label: "homepage pilot section",
    needle: "Start a pilot",
  },
  {
    label: "homepage Text us action",
    needle: "Text us",
  },
  {
    label: "homepage platform glance moved to the platform page",
    needle: "Platform at a glance",
  },
  {
    label: "homepage squished MCP line",
    needle: "Agents call tools over MCP.",
  },
];

for (const { needle, label } of requiredHomepageSnippets) {
  assertIncludes(indexHtml, needle, label);
}
for (const { needle, label } of replacedHomepageSnippets) {
  assertExcludes(indexHtml, needle, label);
}

assertIncludes(indexHtml, 'name="website"', "home contact honeypot");
assertIncludes(indexHtml, 'class="contact-hp"', "home contact honeypot hidden from people");
assertIncludes(indexHtml, 'tabindex="-1"', "home contact honeypot tabindex");
assertIncludes(indexHtml, 'autocomplete="off"', "home contact honeypot autocomplete");
assertIncludes(indexHtml, 'aria-hidden="true"', "home contact honeypot aria-hidden");
assertIncludes(indexHtml, "Send me Bast updates", "home contact updates checkbox");
assertIncludes(siteJs, 'const FORMS_ORIGIN = "https://forms.aws.bast.ai"', "home contact uses the Bast forms API");
assertIncludes(siteJs, "${FORMS_ORIGIN}/contact", "home contact posts to /contact");
assertIncludes(siteJs, 'referrerPolicy: "no-referrer"', "home contact fetch sends no referrer");
assertIncludes(siteJs, "updates: Boolean(updates && updates.checked)", "home contact updates flag");
assertExcludes(siteJs, "composeMailto", "home contact mailto fallback");
assertExcludes(siteJs, "BAST_CONTACT", "home contact Web3Forms config");
assertExcludes(indexHtml, "BAST_CONTACT", "home contact Web3Forms config in the page");
{
  const contactUpdates = indexHtml.match(/<input\b[^>]*name="updates"[^>]*>/);
  if (!contactUpdates) throw new Error("Missing home contact updates checkbox");
  if (/\bchecked\b/.test(contactUpdates[0])) throw new Error("home contact updates checkbox must be unticked by default");
}

for (const [contents, label] of [
  [indexHtml, "home"],
  [principlesHtml, "principles"],
  [privacyHtml, "privacy"],
]) {
  assertExcludes(contents, 'href="/advisory/"', `public Advisory link on ${label} page`);
  assertIncludes(contents, 'href="/bastcare/"', `public BastCare link on ${label} page`);
}
// Advisory pages are archived (decision 2026-10-12): only a noindex stub remains.
assertIncludes(advisoryArchiveStub, '<meta name="robots" content="noindex, nofollow">', "Advisory archive stub noindex");
assertIncludes(advisoryArchiveStub, 'http-equiv="refresh" content="5; url=/"', "Advisory archive stub redirect");
assertIncludes(advisoryArchiveStub, "Bast Advisory pages have been archived.", "Advisory archive notice");
for (const archived of [
  "advisory/healthcare.html",
  "advisory/eu-ai-act.html",
  "advisory/change.html",
  "assets/advisory.css",
  "assets/bast-healthcare-advisory.pdf",
  "assets/bast-eu-ai-act-briefing.pdf",
  "assets/bast-change-adoption.pdf",
]) {
  let published = true;
  try { await exists(archived); } catch { published = false; }
  if (published) throw new Error(`Archived advisory file is still published: ${archived}`);
}

assertIncludes(indexHtml, 'window.location.pathname.endsWith("/index.html")', "canonical homepage redirect");
assertIncludes(indexHtml, 'href="assets/styles.css?v=', "versioned homepage stylesheet");
assertIncludes(indexHtml, 'href="assets/platform.css?v=', "versioned homepage Platform diagram stylesheet");
assertIncludes(indexHtml, 'src="assets/site.js?v=', "versioned homepage behavior");
assertIncludes(indexHtml, 'src="assets/analytics-consent.js?v=', "versioned homepage analytics behavior");
assertExcludes(indexHtml, 'href="assets/styles.css"', "unversioned homepage stylesheet");
assertIncludes(platformHtml, 'href="/assets/styles.css?v=', "versioned Platform shared stylesheet");
assertIncludes(platformHtml, 'href="/assets/platform.css?v=', "versioned Platform stylesheet");
assertIncludes(platformHtml, 'src="/assets/site.js?v=', "versioned Platform behavior");
assertExcludes(platformHtml, 'href="/assets/platform.css"', "unversioned Platform stylesheet");
assertIncludes(platformHtml, "Stable AI products, built to keep getting better.", "outcome-led Platform headline");
assertIncludes(platformHtml, "Bast Agent OS", "public Agent OS name");
assertIncludes(platformHtml, "Grounded in what you trust.", "trusted knowledge benefit");
assertIncludes(platformHtml, "Shows where it came from.", "source visibility benefit");
assertIncludes(platformHtml, "People stay in charge.", "human accountability benefit");
assertIncludes(platformHtml, "The platform in the palm of your hand", "BastCare product proof");
assertIncludes(platformHtml, 'href="/bastcare/"', "Platform BastCare link");
assertExcludes(platformHtml, "Want to go deeper", "platform diligence band");
assertExcludes(platformHtml, 'href="/platform/evidence/"', "claims link on the platform overview");
assertExcludes(platformHtml, 'href="/platform/delivery/"', "Agent OS link on the platform overview");
assertExcludes(platformHtml, "Claims and proof", "claims label on the platform overview");
assertIncludes(platformHtml, "Here. It's called Bast.", "platform infrastructure hero");
assertIncludes(platformHtml, "70&ndash;85%", "platform token claim");
assertIncludes(platformHtml, "fewer tokens than standard RAG", "platform token comparison");
assertIncludes(platformHtml, "Bast has 5 patents.", "platform patents figure");
assertExcludes(indexHtml, "Bast has 5 patents.", "patents line moved with the glance section");
assertExcludes(indexHtml, "2 of 5", "retired 2 of 5 patent count on the home page");
assertExcludes(platformHtml, "2 of 5", "retired 2 of 5 patent count on the platform page");
assertIncludes(platformHtml, 'data-mode="refuse"', "platform refuse mode");
assertIncludes(platformHtml, 'id="technology"', "platform technology stack");
for (const removed of [
  "assets/platform/admin-interaction-log.jpg",
  "assets/platform/admin-usage-analytics.jpg",
  "assets/bastcare/screens/sharing-settings-build-51.jpg",
  "assets/data/bastcare-reviews.json",
  "assets/bastcare-pilot-one-pager.pdf",
  "bastcare/architecture/bastcare-solution-architecture.pdf",
  "platform/architecture/index.html",
  "platform/delivery/index.html",
  "platform/evidence/index.html",
  "platform/demo/index.html",
]) {
  let published = true;
  try { await exists(removed); } catch { published = false; }
  if (published) throw new Error("Removed Wave 1 file is still published: " + removed);
}
// BastCare metrics data feed (schema v2, successfulSummaries only). The source
// file and the built copy must both exist and match schema v2 exactly.
for (const [file, label] of [
  [path.join(root, "src/assets/data/bastcare-metrics.json"), "src/assets/data/bastcare-metrics.json"],
  [path.join(distDir, "assets/data/bastcare-metrics.json"), "dist/assets/data/bastcare-metrics.json"],
]) {
  let text;
  try {
    text = await readFile(file, "utf8");
  } catch {
    throw new Error(`BastCare metrics data feed is missing: ${label}`);
  }
  let document;
  try {
    document = JSON.parse(text);
  } catch {
    throw new Error(`BastCare metrics data feed is not valid JSON: ${label}`);
  }
  assertBastCareMetricsV2(document, label);
}
// The retired CareLoop metrics workflow stays deleted. The private
// growth_metrics publisher commits the feed directly to main.
try {
  await access(path.join(root, ".github/workflows/bastcare-metrics.yml"));
  throw new Error("Removed Wave 1 workflow is still present: .github/workflows/bastcare-metrics.yml");
} catch (error) {
  if (error && error.code !== "ENOENT") throw error;
}
assertExcludes(platformHtml, "/assets/platform/admin-interaction-log.jpg", "console left the platform page");
assertExcludes(platformHtml, "/assets/platform/admin-usage-analytics.jpg", "console analytics left the platform page");
assertExcludes(platformHtml, "Questions and answers, kept.", "console heading left the platform page");
assertExcludes(indexHtml, 'href="/platform/delivery/"', "homepage Agent OS card");
assertExcludes(indexHtml, 'href="/platform/evidence/"', "homepage claims card");
assertIncludes(indexHtml, 'href="/frames/">Open the frames', "homepage reliability card");
assertIncludes(indexHtml, "Agents and tools run on Bast.", "homepage MCP heading");
assertIncludes(platformHtml, 'href="/demos/">Watch the demos</a>', "platform demos link");
{
  const demosAt = platformHtml.indexOf('id="platform-demos"');
  const differenceAt = platformHtml.indexOf('id="platform-difference-title"');
  if (demosAt < 0 || differenceAt < 0 || demosAt > differenceAt) {
    throw new Error("platform demos must appear before the Bast difference section");
  }
  const early = platformHtml.slice(0, differenceAt);
  for (const videoId of ["SjxGRh3G1JI", "b2l16nkB0f8", "Sa-uNxoRjos"]) {
    assertIncludes(early, `data-video-id="${videoId}"`, `platform demo ${videoId} before the rest of the page`);
  }
  assertIncludes(early, 'href="/demos/"', "platform demos page link near the top");
  assertIncludes(early, 'href="/assets/bastcare/media/bastcare-walkthrough-captioned.mp4"', "platform BastCare walkthrough near the top");
  assertExcludes(early, 'href="/platform/demo/"', "platform demo guide near the top");
}
assertExcludes(platformHtml, "sexiest", "retired DVC wording on the platform page");
assertExcludes(platformHtml, "Small local models", "retired principles teaser on the platform page");
assertExcludes(indexHtml, "sexiest", "retired DVC wording on the home page");
assertExcludes(indexHtml, "first semester", "retired Maryville timing on the home page");
assertExcludes(indexHtml, "Small local models", "retired principles teaser on the home page");
assertExcludes(indexHtml, 'data-video-id="SjxGRh3G1JI"', "home page no longer embeds the demos");
assertExcludes(platformHtml, "The architecture is the business case.", "architecture-led marketing copy");
assertExcludes(platformHtml, "Commit history helps us find change", "commit-history marketing copy");
assertExcludes(platformHtml, "detect-remediate-verify-rollback", "recovery-loop marketing copy");
assertExcludes(platformHtml, 'class="evidence-nav"', "evidence navigation on primary Platform page");
assertExcludes(platformHtml, 'class="maturity ', "maturity taxonomy on primary Platform page");
assertIncludes(siteJs, 'window.bastTrack("lead_submit_success", leadParams)', "successful lead tracking");
assertIncludes(siteJs, 'window.bastTrack("generate_lead", leadParams)', "confirmed lead tracking");
assertExcludes(siteJs, "bastcare-metrics.json", "browser-side BastCare metrics loading");
assertExcludes(siteJs, "bastcare-reviews.json", "browser-side App Store review loading");
assertIncludes(siteJs, 'setupBastCareReviewCarousel', "accessible App Store review carousel behavior");
assertExcludes(siteJs, 'https://itunes.apple.com/', "browser-side Apple review request");
if (bastcareReviews.schemaVersion !== 1 ||
    bastcareReviews.reviews?.some((review) => Object.hasOwn(review, "author")) ||
    bastcareReviews.app?.id !== 6789669565 ||
    typeof bastcareReviews.rating?.average !== "number" ||
    !Number.isSafeInteger(bastcareReviews.rating?.count) ||
    !Array.isArray(bastcareReviews.reviews) ||
    !Number.isSafeInteger(bastcareReviews.rating?.writtenReviewCount) ||
    bastcareReviews.reviews.length > bastcareReviews.rating.count ||
    !/^[0-9]+(\.[0-9]+){1,3}$/.test(bastcareReviews.app?.version ?? "") ||
    bastcareReviews.reviews.length < 1) {
  throw new Error("Invalid BastCare App Store review snapshot");
}

// Review approval queue (decision 2026-10-12): only approved review text ships.
const reviewQueue = Object.fromEntries(await Promise.all(
  ["approved", "pending", "rejected"].map(async (name) => {
    const document = JSON.parse(await readFile(
      path.join(root, "data/bastcare-reviews", `${name}.json`), "utf8"));
    if (document.schemaVersion !== 1 || !Array.isArray(document.reviews)) {
      throw new Error(`Invalid BastCare review queue file: ${name}.json`);
    }
    return [name, document.reviews];
  })));
const approvedReviewIds = new Set(reviewQueue.approved.map((review) => review.id));
for (const [name, reviews] of Object.entries(reviewQueue)) {
  for (const review of reviews) {
    if (name !== "approved" && approvedReviewIds.has(review.id)) {
      throw new Error(`BastCare review ${review.id} is both approved and ${name}`);
    }
  }
}
for (const review of bastcareReviews.reviews) {
  if (!approvedReviewIds.has(review.id)) {
    throw new Error(`Unapproved BastCare review ${review.id} in public snapshot`);
  }
}
const bastcarePublicReviewOutput = [
  JSON.stringify(bastcareReviews),
  await readFile(path.join(distDir, "bastcare/index.html"), "utf8"),
  await readFile(path.join(distDir, "index.html"), "utf8"),
].join("\n");
for (const review of [...reviewQueue.pending, ...reviewQueue.rejected]) {
  if (review.excerpt) {
    assertExcludes(bastcarePublicReviewOutput, review.excerpt, `unapproved BastCare review text (${review.id})`);
  }
}
if (!reviewQueue.approved.some((review) => review.placement === "featured" && review.title === "This app is a Godsend")) {
  throw new Error("Featured Australian review is not recorded in approved.json");
}
assertExcludes(siteJs, 'function handlePdfDownloads()', "duplicate PDF click handler");
assertIncludes(analyticsConsentJs, 'resource: link.getAttribute("data-resource") || undefined', "PDF resource tracking");
assertIncludes(analyticsConsentJs, 'window.bastTrack("app_store_click"', "App Store conversion tracking");
assertExcludes(analyticsConsentJs, 'window.bastTrack("generate_lead"', "unconfirmed email lead tracking");
assertIncludes(analyticsConsentJs, 'link_domain: isMailto ? "mailto"', "outbound and mailto events send the domain only");
assertExcludes(analyticsConsentJs, "link_url: link.href", "full link URLs stay out of analytics events");
assertIncludes(analyticsConsentJs, 'data-lead-type', "lead_type from link attributes");
assertIncludes(analyticsConsentJs, 'window.bastTrack("book_call_click"', "founding partner booking click tracking");
assertIncludes(siteJs, 'lead_type: "contact"', "contact lead type on confirmed leads");
assertIncludes(appleAssociation, "N9WW75Q3VS.ai.bast.careloop", "BastCare App ID association");
assertIncludes(appleAssociation, '"/careteam/invite"', "CareTeam invitation path");
assertIncludes(careteamInvite, 'href="https://apps.apple.com/us/app/bastcare/id6789669565"', "BastCare installation link");
assertIncludes(careteamInvite, "After installing, return to the invitation message", "post-install invitation recovery");
assertIncludes(careteamInvite, 'name="referrer" content="no-referrer"', "invitation referrer protection");
assertExcludes(careteamInvite, "current TestFlight invitation", "obsolete tester-only installation instructions");
assertExcludes(careteamInvite, "analytics-consent", "analytics on private invitation fallback");
assertExcludes(careteamInvite, "location.hash", "invitation token parsing in website fallback");

const bastcareAppStoreUrl = "https://apps.apple.com/us/app/bastcare/id6789669565";
const bastcarePages = [
  [bastcareHome, "home"],
  [bastcarePrivacy, "privacy"],
  [bastcareSupport, "support"],
  [bastcareDeleteAccount, "delete account"],
  [bastcareArchitecture, "architecture"],
];
const bastcarePublicCopy = bastcarePages.map(([contents]) => contents).join("\n");
for (const [contents, anchor, label] of [
  [bastcarePrivacyFaq, "#privacy-qa", "privacy Q&A"],
  [bastcareTerms, "#terms", "terms"],
  [bastcareProcessors, "#processors", "processors"],
]) {
  assertIncludes(contents, 'content="noindex, nofollow"', `${label} redirect stays out of the index`);
  assertIncludes(contents, `content="0; url=/bastcare/privacy/${anchor}"`, `${label} redirect`);
  assertIncludes(contents, `href="/bastcare/privacy/${anchor}"`, `${label} redirect link`);
  assertExcludes(contents, "How BastCare works", `${label} redirect has no architecture link`);
}
for (const [contents, label] of bastcarePages) {
  assertIncludes(contents, "BastCare", `BastCare name on ${label} page`);
  assertIncludes(contents, 'href="/bastcare/"', `BastCare home link on ${label} page`);
  assertIncludes(contents, 'href="/bastcare/privacy/"', `legal page link on ${label} page`);
  assertIncludes(contents, 'href="/bastcare/support/"', `support link on ${label} page`);
  assertIncludes(contents, 'href="/bastcare/delete-account/"', `deletion link on ${label} page`);
  assertIncludes(contents, 'href="#main"', `skip link on ${label} page`);
  assertExcludes(contents, 'href="/bastcare/architecture/"', `public architecture link on ${label} page`);
  assertExcludes(contents, 'href="/bastcare/privacy-faq/"', `separate privacy Q&A link on ${label} page`);
  assertExcludes(contents, 'href="/bastcare/terms/"', `separate terms link on ${label} page`);
  const medicalPostureRequired = new Set(["privacy", "support"]);
  if (medicalPostureRequired.has(label)) {
    assertIncludes(contents, "not a medical device", `medical posture on ${label} page`);
  }
  if (label === "home") {
    assertExcludes(contents, "not a medical device", "medical-device line on the BastCare marketing page");
  }
  const bastcareColumn = contents.match(/<p class="footer-head">BastCare<\/p>([\s\S]*?)<\/div>/);
  if (!bastcareColumn) throw new Error(`Missing BastCare footer column on ${label} page`);
  assertIncludes(bastcareColumn[1], `href="${bastcareAppStoreUrl}"`, `main App Store listing on ${label} page`);
  assertIncludes(bastcareColumn[1], ">Legal<", `Legal label on ${label} page`);
  assertExcludes(bastcareColumn[1], "How BastCare works", `How BastCare works label on ${label} page`);
  assertExcludes(bastcareColumn[1], "Privacy Q&amp;A", `separate privacy Q&A footer label on ${label} page`);
  assertExcludes(bastcareColumn[1], ">Processors<", `separate processors footer label on ${label} page`);
  const footerNav = contents.match(/<nav class="footer-nav"[\s\S]*?<\/nav>/);
  if (!footerNav) throw new Error(`Missing footer navigation on ${label} page`);
  assertIncludes(footerNav[0], 'href="/evidence/"', `evidence library in footer on ${label} page`);
  assertIncludes(footerNav[0], 'href="/platform/">Overview</a>', `platform overview in footer on ${label} page`);
  assertExcludes(footerNav[0], 'href="/platform/architecture/"', `architecture in footer on ${label} page`);
  assertIncludes(footerNav[0], 'href="/demos/"', `demos in footer on ${label} page`);
  assertExcludes(footerNav[0], 'href="/frames/"', `reliability frames in footer on ${label} page`);
  assertExcludes(footerNav[0], "Claims and proof", `claims label in footer on ${label} page`);
  assertExcludes(footerNav[0], 'href="/platform/delivery/"', `Agent OS in footer on ${label} page`);
  assertExcludes(footerNav[0], 'href="/about/#team"', `team link in footer on ${label} page`);
  assertExcludes(footerNav[0], 'href="/investors.html"', `investors link in footer on ${label} page`);
  assertExcludes(footerNav[0], ">Team<", `team label in footer on ${label} page`);
  assertExcludes(footerNav[0], ">Investors<", `investors label in footer on ${label} page`);
  assertIncludes(footerNav[0], "Principles from nature", `principles label in footer on ${label} page`);
  assertExcludes(footerNav[0], "Operating Principles", `old principles label in footer on ${label} page`);
  assertExcludes(footerNav[0], ">How it works<", `ambiguous how-it-works label in footer on ${label} page`);
}
assertIncludes(bastcareHome, 'href="/evidence/">Read the evidence library</a>', "evidence library link on the BastCare page");

const approvedVisitPrivacyCopy = "When you request a summary, BastCare masks configured names in a separate copy of your transcript and sends it securely through Bast to an AI provider for processing.";
assertExcludes(bastcareHome, approvedVisitPrivacyCopy, "processing essay stays off the BastCare marketing page");
assertIncludes(bastcareHome, 'class="bastcare-page bastcare-home"', "aligned BastCare homepage panels");
assertIncludes(bastcareHome, 'href="/assets/styles.css?v=', "versioned BastCare stylesheet");
assertIncludes(bastcareHome, 'src="/assets/site.js?v=', "versioned BastCare behavior");
assertExcludes(bastcareHome, 'href="/assets/styles.css"', "unversioned BastCare stylesheet");
assertIncludes(bastcareHome, 'id="bastcare-tour"', "BastCare screenshot walkthrough");
assertExcludes(bastcareHome, "Screens show fictional demonstration names", "BastCare demo-data disclosure");
assertIncludes(bastcareHome, "BastCare · Now available", "BastCare hero without a version number");
assertIncludes(indexHtml, "BastCare · Now available", "BastCare kicker without a version number on Bast home");
assertIncludes(bastcareHome, "<title>BastCare - Be in the room</title>", "BastCare page title without a version number");
assertExcludes(bastcareHome, "What&rsquo;s new in BastCare", "BastCare release notes eyebrow");
assertExcludes(bastcareHome, "softwareVersion", "BastCare structured data omits a version");
assertExcludes(bastcareHome, "data-bastcare-version", "BastCare page does not print the App Store version");
assertExcludes(bastcareHome, "data-bastcare-release-notes-version", "BastCare release notes omit a version marker");
assertExcludes(indexHtml, "data-bastcare-version", "home page does not print the App Store version");
for (const [contents, label] of [[bastcareHome, "BastCare"], [indexHtml, "home"]]) {
  assertExcludes(contents, 'alt="BastCare 1.0.', `version-specific screenshot alt text on ${label} page`);
  assertExcludes(contents, 'alt="BastCare Build ', `build-specific screenshot alt text on ${label} page`);
  assertIncludes(contents, `${bastcareReviews.rating.average.toFixed(1)} on the App Store`, `build-time BastCare rating on ${label} page`);
  assertExcludes(contents, `${bastcareReviews.rating.count} ratings`, `visible rating count on ${label} page`);
}
assertIncludes(bastcareHome, "Be in the room.", "BastCare outcome headline");
assertIncludes(bastcareHome, "<strong>Free to download.</strong>", "BastCare download line");
assertExcludes(bastcareHome, "recorded hours", "BastCare hour limit");
assertExcludes(bastcareHome, "No card required", "BastCare payment prompt");
assertExcludes(bastcareHome, "BastCare Plus", "BastCare Plus on the product page");
assertIncludes(bastcareHome, "See where a key point came from.", "BastCare source-lineage story");
assertIncludes(bastcareHome, "How this summary was made", "BastCare source view");
assertIncludes(bastcareHome, "Simplified Chinese", "BastCare summary language list");
assertIncludes(bastcareHome, "Albanian", "BastCare Albanian support");
assertIncludes(bastcareHome, "German", "BastCare German support");
// The 18-second promo replaces the captioned walkthrough in the hero (2026-10-26).
// File names are version-free so a re-cut promo is a drop-in file swap.
assertExcludes(bastcareHome, "bastcare-release.m4v", "retired Sept 19 release video");
assertExcludes(bastcareHome, "bastcare-release-poster.jpg", "retired Sept 19 release poster");
assertExcludes(bastcareHome, "bastcare-walkthrough-captioned.mp4", "retired captioned walkthrough in the BastCare hero");
assertIncludes(bastcareHome, 'id="bastcare-walkthrough"', "BastCare hero video anchor");
if ((bastcareHome.match(/<video\b/g) || []).length !== 1) {
  throw new Error("Expected exactly one video on the BastCare page");
}
{
  const heroVideo = bastcareHome.match(/<figure class="bastcare-release-video[^"]*" id="bastcare-walkthrough">\s*<video ([^>]*)>\s*<source src="\/assets\/bastcare\/media\/bastcare-promo-square\.mp4" type="video\/mp4" media="[^"]+">\s*<source src="\/assets\/bastcare\/media\/bastcare-promo\.mp4" type="video\/mp4">/);
  if (!heroVideo) throw new Error("Missing BastCare promo video (square + portrait sources) in the BastCare hero");
  for (const attribute of ["autoplay", "muted", "loop", "playsinline", "controls", 'poster="/assets/bastcare/media/bastcare-promo-poster.jpg"']) {
    assertIncludes(heroVideo[1], attribute, `hero promo ${attribute}`);
  }
}
// The same promo autoplays in the home hero (2026-10-26), with the same
// responsive sources. The hero has one download button; /bastcare/ is the
// next section.
if ((indexHtml.match(/<video\b/g) || []).length !== 1) {
  throw new Error("Expected exactly one video on the home page");
}
{
  const homeVideo = indexHtml.match(/<section class="hero home-hero"[\s\S]*?<figure class="hero-promo">\s*<video ([^>]*)>\s*<source src="\/assets\/bastcare\/media\/bastcare-promo-square\.mp4" type="video\/mp4" media="\(min-width: 901px\)">\s*<source src="\/assets\/bastcare\/media\/bastcare-promo\.mp4" type="video\/mp4">/);
  if (!homeVideo) throw new Error("Missing BastCare promo video (square + portrait sources) in the home hero");
  assertIncludes(indexHtml, 'href="/bastcare/"', "home page BastCare link");
  for (const attribute of ["autoplay", "muted", "loop", "playsinline", "controls", "data-reduced-motion-pause", 'poster="/assets/bastcare/media/bastcare-promo-poster.jpg"']) {
    assertIncludes(homeVideo[1], attribute, `home hero promo ${attribute}`);
  }
}
assertIncludes(bastcareHome, "data-reduced-motion-pause", "BastCare hero promo reduced-motion pause");
assertIncludes(await readFile(path.join(distDir, "assets/site.js"), "utf8"), 'video[data-reduced-motion-pause]', "reduced-motion pause behavior");
for (const media of ["bastcare-promo.mp4", "bastcare-promo-square.mp4"]) {
  const { size } = await stat(path.join(distDir, "assets/bastcare/media", media));
  if (size > 8 * 1024 * 1024) throw new Error(`Autoplaying ${media} is ${(size / 1048576).toFixed(1)} MB; compress it below 8 MB`);
}
assertIncludes(bastcareHome, "ten-language translation", "carousel translation handoff");
assertIncludes(bastcareHome, "Filipino", "BastCare Filipino support");
assertIncludes(bastcareHome, "Japanese", "BastCare Japanese support");
assertIncludes(bastcareHome, "Greek", "BastCare Greek support");
assertIncludes(bastcareHome, "ten languages", "BastCare ten-language claim");
assertIncludes(bastcareHome, "explainable AI", "BastCare explainable AI line");
assertIncludes(bastcareHome, "Sharing nothing is always valid.", "BastCare private-by-choice section");
for (const banned of [
  "fictional visit",
  "Fictional example",
  "fictional demonstration",
  "not medical advice",
  "asks for consent",
  "consent before recording",
  "seven languages",
  "seven-language",
  "Seven summary languages",
  "No transcript text is included",
  "may contain errors",
  "refreshed home screen",
  "The refreshed",
]) {
  assertExcludes(bastcareHome, banned, `BastCare marketing page: ${banned}`);
}
for (const screen of [
  "home-1-0-9.jpg",
  "visits-1-0-9.jpg",
  "summary-1-0-9.jpg",
  "translate-1-0-9.jpg",
  "export-1-0-9.jpg",
  "share-1-0-9.jpg",
  "share-review-1-0-9.jpg",
  "shared-1-0-9.jpg",
]) {
  assertIncludes(bastcareHome, screen, `BastCare walkthrough screen: ${screen}`);
}
assertExcludes(bastcareHome, "build-51", "stale Build 51 BastCare walkthrough screen");
assertExcludes(bastcareHome, "/assets/bastcare/screens/home.webp", "old BastCare home screenshot");
assertIncludes(bastcareHome, "Real help. In their words.", "BastCare review carousel headline");
assertIncludes(bastcareHome, "This app is a Godsend", "featured Australian review title");
assertIncludes(bastcareHome, "Verified Australian App Store review", "featured Australian review attribution");
assertIncludes(bastcareHome, "Privacy and trust - so needed", "latest verified review fallback");
assertIncludes(bastcareHome, "Loved the ease and accuracy", "BastCare verified review quote");
assertIncludes(bastcareHome, "Verified App Store review", "BastCare review source attribution");
assertExcludes(bastcareHome, `${bastcareReviews.rating.writtenReviewCount} written reviews`, "BastCare written review count stays off the page");
assertIncludes(bastcareHome, 'aria-label="' + bastcareReviews.rating.average.toFixed(1) + ' on the App Store"', "App Store rating label without a count");
assertIncludes(indexHtml, 'aria-label="' + bastcareReviews.rating.average.toFixed(1) + ' on the App Store"', "homepage App Store rating label without a count");
assertExcludes(siteJs, "ratingCountLabel", "rating-count label helper");
assertExcludes(siteJs, "written reviews", "written-review count label");
assertIncludes(bastcareHome, "data-review-track", "BastCare App Store review carousel");
assertExcludes(bastcareHome, "BastCare summaries created", "BastCare aggregate proof metrics stay off the page");
assertExcludes(bastcareHome, "data-bastcare-metrics", "BastCare metrics panel stays off the page");
assertIncludes(bastcareHome, 'data-app-store-placement="hero"', "hero App Store download action");
assertIncludes(bastcareHome, 'data-app-store-placement="tour"', "tour App Store download action");
assertIncludes(bastcareHome, 'data-app-store-placement="proof"', "proof App Store download action");
const bastcareAppStoreLink = `href="${bastcareAppStoreUrl}"`;
if (bastcareHome.split(bastcareAppStoreLink).length - 1 < 3) {
  throw new Error("BastCare main App Store listing must appear in the download actions");
}
assertExcludes(siteJs, "No transcript text is included", "metrics note drops the transcript disclaimer");
assertIncludes(bastcarePrivacy, approvedVisitPrivacyCopy, "approved policy privacy copy");
assertExcludes(bastcareHome, 'href="/bastcare/processors/"', "processing essay link stays off the BastCare marketing page");
assertIncludes(bastcarePrivacy, "Each request goes only to the provider selected for that request", "single-provider request boundary");
for (const provider of ["Anthropic", "OpenAI"]) {
  assertIncludes(bastcarePrivacy, `<p class="processor-name">${provider}</p>`, `${provider} processor disclosure`);
  assertIncludes(bastcareArchitecture, provider, `${provider} architecture disclosure`);
}
assertIncludes(bastcareHome, "Use it to regenerate the summary", "BastCare transcript regeneration message");
assertIncludes(bastcarePrivacy, "Use this summary", "BastCare regeneration preview choice");
assertIncludes(bastcareSupport, "Regenerate summary", "BastCare regeneration support");
assertIncludes(bastcareSupport, "View transcript", "BastCare transcript support");
assertIncludes(bastcareArchitecture, "On-device source", "BastCare transcript architecture commitment");
for (const staleTranscriptClaim of [
  "audio and full transcript are deleted from your iPhone",
  "temporary audio and transcript text do not",
  "temporary audio and transcript text are removed",
  "deletes temporary audio and transcript text from the iPhone",
  "remove temporary audio and text after the summary is saved",
]) {
  assertExcludes(bastcarePublicCopy, staleTranscriptClaim, `stale transcript deletion claim: ${staleTranscriptClaim}`);
}
assertIncludes(bastcareSupport, "Never send us visit audio", "content-free support guidance");
assertIncludes(bastcareSupport, "community@bast.ai", "monitored support contact");
assertIncludes(bastcarePrivacy, "Bast, Inc.", "privacy legal entity");
assertIncludes(bastcarePrivacy, "3700 Quebec St", "privacy mailing address");
assertIncludes(bastcarePrivacy, 'href="/bastcare/processors/"', "named processor disclosure link");
for (const provider of ["OpenAI", "Amazon Web Services", "MongoDB", "Apple", "Google"]) {
  assertIncludes(bastcarePrivacy, provider, `named BastCare provider: ${provider}`);
}
assertIncludes(bastcarePrivacy, "Libraries and processors are different lists", "library boundary");
assertIncludes(bastcarePrivacy, "<h2>7. Availability</h2>", "BastCare availability heading");
assertIncludes(bastcarePrivacy, "BastCare is free to download.", "BastCare terms download line");
assertExcludes(bastcarePrivacy, "BastCare Plus", "BastCare Plus in the terms");
assertExcludes(faqHtmlForPlus, "BastCare Plus", "BastCare Plus in the FAQ");
assertIncludes(faqHtmlForPlus, "Yes. BastCare is free to download on iPhone from the App Store.", "FAQ download answer");
assertExcludes(faqHtmlForPlus, "A paid tier is not part of the current release", "stale FAQ paid-tier claim");
assertExcludes(bastcareSupport, "Purchase, restore", "current paid support claim");
assertExcludes(bastcarePrivacy, "verify Apple subscription", "current paid privacy claim");
assertIncludes(bastcareDeleteAccount, "Choose Delete BastCare Account", "in-app deletion path");
assertIncludes(bastcareDeleteAccount, "Only after server success", "server-first deletion order");
assertIncludes(bastcareArchitecture, "Functional requirements", "architecture FRs");
assertIncludes(bastcareArchitecture, "Non-functional requirements", "architecture NFRs");
assertExcludes(bastcareArchitecture, "bastcare-solution-architecture.pdf", "architecture PDF download stays removed");
assertExcludes(bastcareArchitecture, "Download PDF", "architecture PDF download button stays removed");
assertExcludes(bastcarePublicCopy, "add a note", "deferred patient-note wording");
for (const internalPhrase of [
  "pre-submission",
  "proof points remain",
  "before App Store submission",
  "Current release status",
  "More than 25 users",
  "Demo/staging now",
  "production-hardening review",
  "being implemented and tested",
]) {
  assertExcludes(bastcarePublicCopy, internalPhrase, `internal public copy: ${internalPhrase}`);
}
assertIncludes(sitemapXml, "/platform/</loc>", "Bast Platform sitemap route");
assertIncludes(sitemapXml, "/demos/</loc>", "Demos sitemap route");

// Demos page (decision 2026-10-12): one top-nav home for every demo; Lucid labeled Pilot.
const demosHtml = await readFile(path.join(distDir, "demos/index.html"), "utf8");
assertGlobalHeader(demosHtml, "demos");
for (const videoId of ["SjxGRh3G1JI", "b2l16nkB0f8", "Sa-uNxoRjos"]) {
  assertIncludes(demosHtml, `data-video-id="${videoId}"`, `demos page video ${videoId}`);
}
assertIncludes(demosHtml, "data-demo-player", "demos page click-to-load player");
assertIncludes(demosHtml, 'src="/assets/site.js?v=', "demos page player behavior");
assertExcludes(demosHtml, 'href="/platform/demo/"', "demos page demo-guide link stays removed");
assertIncludes(demosHtml, 'href="/assets/bastcare/media/bastcare-walkthrough-captioned.mp4"', "demos page BastCare captioned walkthrough link");
assertIncludes(demosHtml, 'href="/demos/"', "demos page link to itself");
assertIncludes(indexHtml, 'href="/demos/"', "homepage link to the demos page");
assertIncludes(demosHtml, '<span class="demo-pilot-label">Pilot</span> Lucid Therapeutics', "Pilot label on demos Lucid demo");
assertIncludes(demosHtml, "A pilot of Bast applied to Lucid Therapeutics&rsquo; patient information", "Lucid pilot wording on demos page");
assertExcludes(demosHtml, "pilot usage analytics", "superseded Lucid analytics wording on demos page");
assertExcludes(demosHtml, "production analytics", "production claim on demos page");
assertExcludes(indexHtml, "pilot usage analytics", "superseded Lucid analytics wording on home page");
assertExcludes(indexHtml, "production analytics", "production claim on home demos");
// Beth, 2026-10-12: the Pilot tag and card text carry the pilot status; no
// louder page-level "not a production deployment" note.
for (const [contents, label] of [[demosHtml, "demos"], [indexHtml, "home"]]) {
  assertExcludes(contents, "demos-pilot-note", `page-level pilot note on ${label}`);
  assertExcludes(contents, "not a production deployment", `production disclaimer on ${label}`);
}
const demoCardCount = (demosHtml.match(/class="demo-card"/g) || []).length;
const pilotLabelCount = (demosHtml.match(/class="demo-pilot-label">Pilot</g) || []).length;
// Only the Lucid Therapeutics demo is a pilot (Beth, 2026-10-12).
if (demoCardCount !== 4 || pilotLabelCount !== 1) {
  throw new Error(`Expected four demo cards with only Lucid labeled Pilot; found ${demoCardCount} demos and ${pilotLabelCount} labels`);
}

for (const route of ["architecture", "delivery", "evidence", "demo"]) {
  assertExcludes(sitemapXml, `/platform/${route}/</loc>`, `removed Platform ${route} sitemap route`);
}
assertIncludes(sitemapXml, "/bastcare/</loc>", "BastCare home sitemap route");
for (const route of [
  "faq/",
  "about/",
  "frames/",
  "frames/claim-level-source-grounding/",
  "frames/zero-tolerance-ai-output-architecture/",
]) {
  assertIncludes(sitemapXml, `/${route}</loc>`, `GEO ${route} sitemap route`);
}
for (const route of ["", "healthcare.html", "eu-ai-act.html", "change.html"]) {
  assertExcludes(sitemapXml, `/advisory/${route}`, `Advisory ${route || "home"} sitemap route`);
}
for (const route of ["privacy", "support", "delete-account"]) {
  assertIncludes(sitemapXml, `/bastcare/${route}/`, `BastCare ${route} sitemap route`);
}
for (const route of ["privacy-faq", "processors", "terms", "architecture"]) {
  assertExcludes(sitemapXml, `/bastcare/${route}/`, `retired BastCare ${route} sitemap route`);
}

// GEO layer: structured data and crawler surfaces (2026-08-28).
const llmsTxt = await readFile(path.join(distDir, "llms.txt"), "utf8");
assertExcludes(llmsTxt, "not a production deployment", "production disclaimer in llms.txt");
const faqHtml = await readFile(path.join(distDir, "faq/index.html"), "utf8");
const teamHtml = await readFile(path.join(distDir, "team/index.html"), "utf8");
const frameHtml = await readFile(
  path.join(distDir, "frames/claim-level-source-grounding/index.html"), "utf8");
const frame2Html = await readFile(
  path.join(distDir, "frames/zero-tolerance-ai-output-architecture/index.html"), "utf8");
const framesIndexHtml = await readFile(path.join(distDir, "frames/index.html"), "utf8");
assertIncludes(indexHtml, '"legalName": "Bast, Inc."', "Organization legalName");
assertIncludes(indexHtml, '"award"', "Organization OEDIT award");
assertIncludes(principlesHtml, 'href="/frames/claim-level-source-grounding/"', "principles frame crosslink");
assertIncludes(llmsTxt, "Bast, Inc.", "llms.txt legal entity");
assertIncludes(llmsTxt, "/platform/", "llms.txt Platform entry");
for (const route of ["architecture", "delivery", "evidence", "demo"]) {
  assertExcludes(llmsTxt, `/platform/${route}/`, `removed Platform ${route} llms.txt entry`);
}
assertIncludes(llmsTxt, "ten languages", "llms.txt BastCare languages");
assertIncludes(llmsTxt, bastcareAppStoreUrl, "llms.txt main App Store listing");
assertExcludes(llmsTxt, "Not a medical device", "llms.txt medical-device marketing line");
assertIncludes(llmsTxt, "/demos/", "llms.txt Demos entry");
assertIncludes(llmsTxt, "/frames/claim-level-source-grounding/", "llms.txt frame entry");
assertIncludes(llmsTxt, "not affiliated with Vast.ai", "llms.txt Vast.ai disambiguation");
assertIncludes(faqHtml, "Is Bast AI affiliated with Vast.ai?", "FAQ Vast.ai disambiguation question");
assertIncludes(faqHtml, '"FAQPage"', "FAQ structured data");
assertExcludes(sitemapXml, "/team/</loc>", "retired team URL stays out of the sitemap");
assertIncludes(teamHtml, 'content="noindex, nofollow"', "team stub stays out of the index");
assertIncludes(teamHtml, 'content="0; url=/about/"', "team stub redirects to about");
assertIncludes(teamHtml, 'href="/about/">Continue reading here</a>', "team stub link to about");
assertExcludes(teamHtml, "#team", "team stub does not target a team anchor");
assertExcludes(teamHtml, '"Person"', "team stub has no person schema");
assertExcludes(teamHtml, "CEO &amp; Chair", "retired Chair title on the team stub");
const aboutHtml = await readFile(path.join(distDir, "about/index.html"), "utf8");
assertGlobalHeader(aboutHtml, "about");
assertIncludes(aboutHtml, "How Bast got here.", "about page timeline heading");
assertIncludes(aboutHtml, "October 2022", "about page incorporation year");
assertIncludes(aboutHtml, "Bast AI is incorporated.", "about page incorporation");
assertIncludes(aboutHtml, "Client pilots and the infrastructure build.", "about page 2023");
assertIncludes(aboutHtml, "70+ Python packages, 15+ APIs, and 19 pipelines", "about page developer tools");
assertExcludes(aboutHtml, "33 Python libraries", "retired Python library count on the about page");
assertExcludes(indexHtml, "33 Python libraries", "retired Python library count on the homepage");
assertIncludes(
  platformHtml,
  "BastCare is the application families use. Bast is the horizontal platform organizations run. Bast has 5 patents.",
  "platform glance intro",
);
assertExcludes(
  indexHtml,
  "BastCare is the application families use. Bast is the horizontal platform organizations run. Bast has 5 patents.",
  "glance intro left the homepage",
);
assertIncludes(
  indexHtml,
  "Bast is the platform. Agents and tools connect over MCP, with context, scope, and the route back to the source on every call.",
  "homepage MCP description",
);
assertExcludes(indexHtml, "Agents call tools over MCP.", "squished MCP line on the homepage");
assertExcludes(platformHtml, "Agents call tools over MCP.", "squished MCP line on the platform page");
const glanceRows = [
  ["API Services", "15+", "CAT, Cat-Runtime, Platform, Security, Analytics, Org-Services"],
  ["AI Models", "13", "Intent, QA, Context, Greeting, Early Exit, OpenAI Assistant"],
  ["Pipelines", "19", "PDF, MongoDB, OpenAI, Bedrock, Azure Index, Agno, Analytics ETL"],
  ["Python Packages", "70+", "Power the platform"],
  ["Agent Configs", "30+", "Ready-to-run agent configurations"],
  ["Frontend Apps", "7", "Admin UI, BFF, Bast UX, Chat UI, Staff tool, Staff tool BFF, Patient journey"],
  ["Capability Specs", "175+", "Specifications for platform behavior"],
  ["Automated Tests", "3,500+", "Tests across the platform"],
];
for (const [category, count, highlights] of glanceRows) {
  const match = platformHtml.match(
    new RegExp(`<th scope="row">${category}</th>\\s*<td>([^<]*)</td>\\s*<td>([^<]*)</td>`),
  );
  const foundCount = match?.[1]?.trim();
  const foundHighlights = match?.[2]?.trim();
  if (foundCount !== count || foundHighlights !== highlights) {
    throw new Error(
      `platform glance table: expected ${category} at ${count} (${highlights}), found ${foundCount ?? "no row"} (${foundHighlights ?? "no highlights"})`,
    );
  }
}
const packagesRow = platformHtml.match(/<th scope="row">Python Packages<\/th>\s*<td>[^<]*<\/td>\s*<td>([^<]*)<\/td>/);
if (packagesRow && /\b(26|33)\b/.test(packagesRow[1])) {
  throw new Error("platform glance Python packages row shows a core-library count");
}
function retiredGlanceCount(category, count) {
  return new RegExp(`${category}[\\s\\S]{0,180}?<td>\\s*${count}\\s*</td>`, "i");
}
for (const [page, label] of [[platformHtml, "platform"], [indexHtml, "homepage"]]) {
  if (retiredGlanceCount("Core Libraries", "33").test(page)) {
    throw new Error(`${label} platform table brought back Core Libraries counted at 33`);
  }
  if (retiredGlanceCount("Core Libraries", "26").test(page)) {
    throw new Error(`${label} platform table brought back Core Libraries counted at 26`);
  }
  if (retiredGlanceCount("MCP Servers", "3").test(page)) {
    throw new Error(`${label} platform table brought back MCP Servers counted at 3`);
  }
  assertExcludes(page, ">Core Libraries<", `Core Libraries row on the ${label} table`);
  assertExcludes(page, ">MCP Servers<", `MCP Servers row on the ${label} table`);
}
assertIncludes(aboutHtml, "Lurie Cancer Center", "about page Lurie Cancer Center");
assertIncludes(aboutHtml, "Medic Copilot", "about page Medic Copilot");
assertIncludes(aboutHtml, 'href="/assets/bast-maryville-case-study.pdf"', "about page Maryville client story");
assertIncludes(aboutHtml, "nursing attrition was down 12%", "about page Maryville result");
assertIncludes(aboutHtml, "BastCare did not exist then.", "about page Craig pilot is the platform");
assertIncludes(aboutHtml, "Bast has 5 patents.", "about page patents");
assertExcludes(aboutHtml, "2 of 5", "retired 2 of 5 patent count on the about page");
assertIncludes(faqHtml, "Bast has 5 patents.", "FAQ patents answer");
assertExcludes(faqHtml, "patents filed", "FAQ patent filing qualifier");
assertExcludes(faqHtml, "2 of 5", "retired 2 of 5 patent count in the FAQ");
assertIncludes(llmsTxt, "- 5 patents covering", "llms.txt patents fact");
assertExcludes(llmsTxt, "patents filed", "llms.txt patent filing qualifier");
assertExcludes(llmsTxt, "2 of 5", "retired 2 of 5 patent count in llms.txt");
{
  let investorsPublished = true;
  try { await exists("investors.html"); } catch { investorsPublished = false; }
  if (investorsPublished) throw new Error("investors.html is still published");
}
assertExcludes(sitemapXml, "investors.html", "investors page stays out of the sitemap");
assertExcludes(llmsTxt, "investors.html", "llms.txt does not list the investors page");
assertIncludes(aboutHtml, "BastCare alpha released.", "about page BastCare alpha");
assertIncludes(aboutHtml, "31 October 2026", "about page evidence library date");
assertIncludes(aboutHtml, 'href="/evidence/"', "about page evidence library link");
assertIncludes(aboutHtml, 'href="/pilot/"', "about page care-team pilots");
assertExcludes(aboutHtml, "Milestones we can date", "retired timeline heading");
assertExcludes(aboutHtml, "4 October 2022", "retired formation anniversary date");
assertExcludes(aboutHtml, "MSU Denver", "MSU Denver stays off the timeline");
assertExcludes(aboutHtml, "Metropolitan University", "Metropolitan University stays off the timeline");
{
  const manifestoAt = aboutHtml.indexOf("Data is a belonging of a human experience.");
  const knowledgeAt = aboutHtml.indexOf('id="knowledge"');
  const timelineAt = aboutHtml.indexOf("How Bast got here.");
  if (manifestoAt < 0 || knowledgeAt < 0 || timelineAt < 0 || manifestoAt > knowledgeAt || knowledgeAt > timelineAt) {
    throw new Error("about page must lead with the manifesto, then the seven knowledge principles");
  }
}
for (const principle of [
  "Knowledge can only be volunteered; it cannot be conscripted.",
  "We only know what we know when we need to know it.",
  "We always know more than we can say, and we will always say more than we can write down.",
  "In the context of real need few people will withhold their knowledge.",
  "Everything is fragmented.",
  "Tolerated failure imprints learning better than success.",
  "The way we know things is not the way we report we know things.",
]) {
  assertIncludes(aboutHtml, principle, `about knowledge principle: ${principle}`);
}
assertIncludes(aboutHtml, "https://cynefin.io/wiki/Principles_for_managing_knowledge", "about page Cynefin knowledge principles link");
assertIncludes(aboutHtml, "Dave Snowden", "about page Cynefin attribution");
assertIncludes(aboutHtml, 'href="/manifesto/"', "about page manifesto link");
assertIncludes(aboutHtml, "/assets/manifesto/data-belonging-periwinkle-organic.png", "about page manifesto artwork");

// Manifesto Part II (Beth Rudden, 2026-12-06): linked from the opening's
// publication history, in the sitemap, sources anchored, images credited.
// Beth's original essay lives at /manifesto/part-ii/original/ (Beth, 2026-12-15:
// /manifesto/part-ii/ now carries Robert W. Beth's retelling, linked to her original).
{
  const openingHtml = await readFile(path.join(distDir, "manifesto/index.html"), "utf8");
  const retoldHtml = await readFile(path.join(distDir, "manifesto/part-ii/index.html"), "utf8");
  const partTwoHtml = await readFile(path.join(distDir, "manifesto/part-ii/original/index.html"), "utf8");
  assertIncludes(openingHtml, 'href="/manifesto/part-ii/"', "opening manifesto link to Part II");
  assertIncludes(sitemapXml, "/manifesto/part-ii/</loc>", "manifesto Part II sitemap route");
  assertIncludes(sitemapXml, "/manifesto/part-ii/original/</loc>", "manifesto Part II original sitemap route");
  assertIncludes(partTwoHtml, 'href="/manifesto/"', "Part II link to the opening");
  assertIncludes(partTwoHtml, 'manifesto/part-ii/original/">', "Part II original canonical URL");
  // The retelling keeps the Part II URL, title and share image, and links Beth's original.
  assertIncludes(retoldHtml, "<title>The Ontological Rosetta Stone, Part II \u2013 Beth Rudden", "Part II title kept on the retelling");
  assertIncludes(retoldHtml, "/assets/manifesto/part-ii/rosetta-stone-share.jpg", "Part II share image kept on the retelling");
  assertIncludes(retoldHtml, 'class="manifesto-choice"', "Beth's statement at the top of the retelling");
  assertIncludes(retoldHtml, '<a href="/manifesto/part-ii/original/">Read my original version here</a>', "retelling link to Beth's original");
  assertIncludes(retoldHtml, '<details class="manifesto-note manifesto-lineage">', "retelling editorial lineage note");
  assertIncludes(retoldHtml, 'href="/manifesto/part-ii/original/#sources-and-lineage"', "retelling link to Beth's numbered sources");
  assertIncludes(retoldHtml, 'href="/manifesto/"', "retelling link to the opening");
  assertIncludes(retoldHtml, 'class="manifesto-series"', "retelling series block");
  assertIncludes(retoldHtml, '"name": "Robert W. Beth"', "retelling author in structured data");
  assertExcludes(retoldHtml, "\u2014", "em dash in the Part II retelling");
  if ((retoldHtml.match(/<table class="manifesto-table/g) || []).length !== 2) throw new Error("Part II retelling needs the patents table and the who's who table");
  const choiceAt = retoldHtml.indexOf('class="manifesto-choice"');
  const textAt = retoldHtml.indexOf('class="manifesto-text"');
  if (choiceAt < 0 || textAt < 0 || choiceAt > textAt) throw new Error("Beth's statement must come before the retelling text");
  for (const [, anchor] of retoldHtml.matchAll(/href="\/manifesto\/part-ii\/original\/#([^"]+)"/g)) {
    assertIncludes(partTwoHtml, 'id="' + anchor + '"', "retelling anchor into the original: " + anchor);
  }
  for (let n = 1; n <= 10; n += 1) assertIncludes(partTwoHtml, `id="source-${n}"`, `Part II source ${n}`);
  for (const [, n] of partTwoHtml.matchAll(/href="#source-(\d+)"/g)) {
    assertIncludes(partTwoHtml, `id="source-${n}"`, `Part II citation target ${n}`);
  }
  if ((partTwoHtml.match(/via <a href="https:\/\/commons\.wikimedia\.org\//g) || []).length !== 6) {
    throw new Error("Part II must credit all six Wikimedia Commons images");
  }
  assertExcludes(partTwoHtml, "\u2014", "em dash in manifesto Part II");
  assertExcludes(partTwoHtml, 'id="source-11"', "Part II has ten sources");
  assertIncludes(partTwoHtml, 'id="changelog"', "Part II changelog");
  assertIncludes(partTwoHtml, "<title>The Ontological Rosetta Stone, Part II, original essay \u2013 Beth Rudden", "Part II original title en dash");
  assertIncludes(partTwoHtml, "Bast holds 5 patents", "Part II five-patent count");
  assertExcludes(openingHtml, "\u2014", "em dash in the opening manifesto");
  // Editorial pull quotes: aria-hidden asides that repeat Beth's exact sentences.
  const quoteBlocks = [...partTwoHtml.matchAll(/<aside class="manifesto-pullquote"([^>]*)>([\s\S]*?)<\/aside>/g)];
  if (quoteBlocks.length < 4) throw new Error("Part II needs at least four pull quotes");
  const asText = (h) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const bodyOnly = asText(partTwoHtml.replace(/<aside class="manifesto-pullquote"[\s\S]*?<\/aside>/g, ""));
  for (const [, attrs, inner] of quoteBlocks) {
    if (!attrs.includes('aria-hidden="true"')) throw new Error("Pull quote must be aria-hidden");
    const q = asText(inner);
    if (!bodyOnly.includes(q)) throw new Error(`Pull quote is not verbatim body text: ${q.slice(0, 60)}`);
  }
  assertIncludes(bodyOnly, "Ontologies belong to those who have done the work to have the intelligence to choose what matters to them and their business. Someone else\u2019s ontology is none of your business any more than their thoughts are.", "Part II ontologies passage, first two sentences");
}
assertIncludes(aboutHtml, 'href="/principles.html"', "about page principles from nature link");
assertExcludes(aboutHtml, 'id="team"', "about page has no team section");
assertExcludes(aboutHtml, "Thanh Lam", "about page does not feature the team");
assertExcludes(aboutHtml, "wider team of contributors", "about page contributor line removed with the team section");
assertExcludes(aboutHtml, "Confusion, also called disorder", "about page Cynefin domain blurb removed");
assertExcludes(aboutHtml, '"Person"', "about page has no person schema for a team section");
assertExcludes(aboutHtml, '"jobTitle": "CEO"', "about page schema does not list a team title");
assertExcludes(aboutHtml, "CEO &amp; Chair", "retired Chair title on the about page");
assertExcludes(aboutHtml, 'href="/team/"', "about page does not link to the team stub");
assertIncludes(platformHtml, 'id="platform-glance"', "platform glance section");
assertExcludes(indexHtml, 'id="about"', "homepage about anchor left with the glance section");
assertExcludes(indexHtml, 'href="/about/#team"', "homepage does not link to a team section");
assertIncludes(indexHtml, 'href="/about/"', "homepage link to the story");
assertExcludes(indexHtml, 'href="/team/"', "homepage does not link to the team stub");
assertIncludes(indexHtml, '"jobTitle": "CEO"', "Beth Rudden title on the homepage");
assertExcludes(indexHtml, "CEO &amp; Chair", "retired Chair title on the homepage");
assertIncludes(llmsTxt, "/about/", "llms.txt About entry");
assertExcludes(llmsTxt, "/team/", "llms.txt does not list the retired team URL");
assertIncludes(indexHtml, 'href="/platform/"', "homepage platform link");
assertIncludes(frameHtml, '"DefinedTerm"', "frame DefinedTerm structured data");
assertIncludes(frameHtml, "Claim-Level Source Grounding", "frame page title copy");
assertIncludes(bastcareHome, '"operatingSystem": "iOS"', "BastCare SoftwareApplication schema");
assertIncludes(bastcareArchitecture, '"BreadcrumbList"', "architecture BreadcrumbList schema");

// GEO layer, second drop (2026-09-05): frame 02 + verified identity additions.
const frame2Path = 'href="/frames/zero-tolerance-ai-output-architecture/"';
assertIncludes(frame2Html, '"DefinedTerm"', "frame 02 DefinedTerm structured data");
assertIncludes(frame2Html, '"FAQPage"', "frame 02 FAQPage structured data");
assertIncludes(frame2Html, "Zero-Tolerance AI Output Architecture", "frame 02 title copy");
assertIncludes(frame2Html, "Tier 3 – Output Interception", "frame 02 tier taxonomy");
assertIncludes(frame2Html, 'href="/frames/claim-level-source-grounding/"', "frame 02 companion link");
assertIncludes(frameHtml, frame2Path, "frame 01 companion link");
assertIncludes(framesIndexHtml, frame2Path, "frames index card for frame 02");
assertIncludes(framesIndexHtml, '"name": "Zero-Tolerance AI Output Architecture"', "frames index DefinedTermSet entry");
assertIncludes(principlesHtml, frame2Path, "principles frame 02 crosslink");
assertIncludes(faqHtml, frame2Path, "FAQ frame 02 crosslink");
assertIncludes(faqHtml, "bast.ai/frames/zero-tolerance-ai-output-architecture/", "FAQ schema frame 02 reference");
assertIncludes(llmsTxt, "/frames/zero-tolerance-ai-output-architecture/", "llms.txt frame 02 entry");
assertIncludes(llmsTxt, "https://github.com/bast-ai", "llms.txt GitHub profile");
assertIncludes(indexHtml, '"https://github.com/bast-ai"', "Organization GitHub sameAs");
assertIncludes(indexHtml, '"name": "Bast Platform"', "Organization Bast Platform offer");
// Gate B1 (2026-09-05; review notes in private bast-ai/ai-workspace website/): no named customer deployment claim until Beth approves the wording.
assertExcludes(frame2Html, "Lucid Therapeutics", "unapproved customer claim on frame 02");
// Policy (decision 2026-08-28): frames define categories without naming other vendors.
for (const vendor of ["OpenAI", "Anthropic", "Galileo", "Arthur AI", "Guardrails AI", "Fiddler", "Arize", "Patronus", "LangChain"]) {
  assertExcludes(frameHtml, vendor, `vendor name on frame 01: ${vendor}`);
  assertExcludes(frame2Html, vendor, `vendor name on frame 02: ${vendor}`);
}

const requiredPrinciplesSnippets = [
  "Nature runs on sunlight.",
  "Nature uses only the energy it needs.",
  "Nature fits form to function.",
  "Nature recycles everything.",
  "Nature rewards cooperation.",
  "Nature banks on diversity.",
  "Nature demands local expertise.",
  "Nature curbs excesses from within.",
  "Nature taps the power of limits.",
  "A group of butterflies is called a kaleidoscope.",
  "The intrinsic structure-containing universe is very small",
  "Five relevant examples, intact with context",
  "neuro-symbolic graphs",
  "Knowledge emerges in use.",
  "Nora Bateson",
  "Dave Snowden",
  "François Chollet",
  "Janine M. Benyus",
];
for (const snippet of requiredPrinciplesSnippets) {
  assertIncludes(principlesHtml, snippet, `principles copy: ${snippet}`);
}
assertExcludes(principlesHtml, "Priority stack", "old principles priority stack");

// Share previews (decision 2026-10-18): every sitemap page carries static
// Open Graph and Twitter tags with an absolute image URL.
{
  const siteUrlForShare = process.env.SITE_URL || "https://www.bast.ai";
  const shareImageBytes = await readFile(path.join(distDir, "assets/og/bast-share.png"));
  if (shareImageBytes.readUInt32BE(16) !== 1200 || shareImageBytes.readUInt32BE(20) !== 630) {
    throw new Error("Default share image must be 1200x630");
  }
  if (shareImageBytes.length > 300 * 1024) throw new Error("Default share image is over 300 KB");
  const metaContent = (html, key) =>
    html.match(new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`))?.[1];
  for (const [, loc] of sitemapXml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const route = loc.slice(siteUrlForShare.length);
    const file = route.endsWith("/") ? path.join(route, "index.html") : route;
    const html = await readFile(path.join(distDir, file), "utf8");
    for (const key of ["og:title", "og:description", "og:type", "og:url", "og:image",
      "og:image:width", "og:image:height", "twitter:card", "twitter:title",
      "twitter:description", "twitter:image"]) {
      if (!metaContent(html, key)) throw new Error(`Missing ${key} on ${route}`);
    }
    for (const key of ["og:image", "twitter:image", "og:url"]) {
      if (!metaContent(html, key).startsWith(`${siteUrlForShare}/`)) {
        throw new Error(`${key} on ${route} is not an absolute site URL`);
      }
    }
    if (metaContent(html, "twitter:card") !== "summary_large_image") {
      throw new Error(`twitter:card on ${route} is not summary_large_image`);
    }
    if ((html.match(/<meta property="og:image" /g) || []).length !== 1) {
      throw new Error(`Expected one og:image on ${route}`);
    }
  }
  assertIncludes(indexHtml, `<meta property="og:image" content="${siteUrlForShare}/assets/og/bast-share.png">`, "default share image on home");
}

const files = await collectFiles(distDir);
for (const file of files) {
  const { size } = await stat(file);
  if (size === 0) {
    throw new Error(`Empty file: ${path.relative(root, file)}`);
  }

  // Patent count (Beth Rudden, 2026-11-03): "5 patents", with no granted,
  // accepted, issued, pending, or filed count. "Review 2 of 5" is the
  // BastCare carousel position, not a patent claim.
  const patentExt = path.extname(file).toLowerCase();
  if ([".html", ".js", ".css", ".xml", ".txt", ".json", ".pdf", ".md"].includes(patentExt)) {
    // Manifesto Part II quotes Beth's own sentence about the earlier IBM and
    // Kyndryl patents; the Bast count rule applies to Bast, Inc. patents.
    const patentText = (await readFile(file)).toString("latin1").replaceAll("Review 2 of 5", "Review")
      .replaceAll("more than a dozen patents granted at IBM and Kyndryl", "");
    if (patentText.includes("2 of 5")) {
      throw new Error(`Unexpected "2 of 5" in ${path.relative(root, file)}`);
    }
    const patentQualifier = patentText.match(/\bpatents?\s+(?:were\s+)?(?:filed|accepted|granted|issued|pending)\b/i);
    if (patentQualifier) {
      throw new Error(`Unexpected patent qualifier "${patentQualifier[0]}" in ${path.relative(root, file)}`);
    }
  }

  if (![".html", ".js", ".css", ".xml", ".txt", ".json"].includes(path.extname(file))) {
    continue;
  }

  const contents = await readFile(file, "utf8");
  if (path.extname(file) === ".html" &&
      path.relative(distDir, file) !== path.join("advisory", "index.html") &&
      /href="(?:https:\/\/www\.bast\.ai)?\/advisory\//.test(contents)) {
    throw new Error(`Link to archived /advisory/ found in ${path.relative(root, file)}`);
  }
  if (path.extname(file) === ".html" && contents.includes('href="index.html')) {
    throw new Error(`Legacy index.html link found in ${path.relative(root, file)}`);
  }
  if (path.extname(file) === ".html" && contents.includes('href="/team/"')) {
    throw new Error(`Link to retired /team/ page in ${path.relative(root, file)}`);
  }
  const rel = path.relative(distDir, file);
  for (const needle of ["Text us", "303-717-6099", "sms:303", "tel:+13037176099", "3037176099"]) {
    if (contents.includes(needle)) {
      throw new Error(`Unexpected "${needle}" in ${rel}`);
    }
  }
  if ([".html", ".txt"].includes(path.extname(file))) {
    if (/seven[- ]languages|seven-language|Seven summary languages/i.test(contents)) {
      throw new Error(`old seven-languages claim in ${rel}`);
    }
    for (const match of contents.matchAll(/https:\/\/apps\.apple\.com\/[^"'\s)<]+/g)) {
      const url = match[0].replace(/&amp;/g, "&");
      if (rel.split(path.sep).join("/") === "download/index.html") {
        if (!isValidDownloadTarget(url)) {
          throw new Error(`Invalid BastCare download URL in ${rel}: ${match[0]}`);
        }
        continue;
      }
      if (/eventid/i.test(decodeURIComponent(url.replace(/%(?![0-9a-f]{2})/gi, "%25")))) {
        throw new Error(`Ended App Store event link (eventid) in ${rel}: ${match[0]}`);
      }
      if (url !== "https://apps.apple.com/us/app/bastcare/id6789669565") {
        throw new Error(`App Store URL must be the main BastCare listing in ${rel}: ${match[0]}`);
      }
    }
  }
  if (path.extname(file) === ".html" && rel.split(path.sep).join("/") !== "bastcare/architecture/index.html") {
    if (contents.includes("/bastcare/architecture/")) {
      throw new Error(`public BastCare architecture link in ${rel}`);
    }
  }
  if (path.basename(file) === "llms.txt" && contents.includes("/bastcare/architecture/")) {
    throw new Error("public BastCare architecture link in llms.txt");
  }
  if (rel === "index.html") {
    for (const needle of ["fictional visit", "Years of paid", "paid R&D", "paid R&amp;D", "BastCare is not a medical device"]) {
      if (contents.includes(needle)) {
        throw new Error(`Unexpected homepage wording "${needle}" in ${rel}`);
      }
    }
  }
  if (path.extname(file) === ".html") {
    const footerBottom = contents.match(/<div class="footer-bottom">([\s\S]*?)<\/div>/);
    if (footerBottom) {
      const hasMedicalFooter = footerBottom[1].includes("BastCare is not a medical device");
      const medicalFooterAllowed = new Set([
        "bastcare/terms/index.html",
        "bastcare/support/index.html",
        "bastcare/privacy/index.html",
      ]).has(rel.split(path.sep).join("/"));
      if (hasMedicalFooter !== medicalFooterAllowed) {
        throw new Error(`${hasMedicalFooter ? "Unexpected" : "Missing"} medical-device footer line in ${rel}`);
      }
    }
    if (contents.includes('class="footer-nav"')) {
      if (!contents.includes('<p class="footer-head">Founding partners</p>')) {
        throw new Error(`Missing Founding partners footer column in ${rel}`);
      }
      if (!contents.includes('href="/pilot/#book">Start here</a>')) {
        throw new Error(`Missing Start here footer link in ${rel}`);
      }
      if (contents.includes('<p class="footer-head">Care teams</p>') || contents.includes("Pilot one-pager (PDF)")) {
        throw new Error(`Retired care-teams footer label in ${rel}`);
      }
    }
  }
  if (/\bfree(?: iPhone)? app\b/i.test(contents)) throw new Error(`free app wording in ${rel}`);
  if ([".html", ".txt", ".xml", ".json", ".js"].includes(path.extname(file)) &&
      /\bBastCare Plus\b|\bsubscription\b|in-app purchase|recorded hours|priceCurrency|No card required/i.test(contents)) {
    throw new Error(`BastCare pricing wording in ${rel}`);
  }
  if ([".html", ".txt"].includes(path.extname(file)) && /\b1\.0\.\d+\b/.test(contents)) {
    throw new Error(`BastCare version number in site copy: ${rel}`);
  }
  if (contents.includes("Lurie Children")) {
    throw new Error(`retired Lurie Children's name in ${rel}`);
  }
  if ([".html", ".txt"].includes(path.extname(file))) {
    if (/Recording starts once|everyone agrees/i.test(contents)) throw new Error(`recording-gate wording in ${rel}`);
  }
  if (path.extname(file) === ".html") {
    for (const match of contents.matchAll(/href=["']([^"']+)["']/g)) {
      const href = match[1];
      if (/^(?:https?:|mailto:|tel:|sms:|#|javascript:)/i.test(href)) continue;

      const cleanPath = href.split(/[?#]/, 1)[0];
      if (!cleanPath) continue;

      const target = cleanPath.startsWith("/")
        ? path.join(distDir, cleanPath)
        : path.resolve(path.dirname(file), cleanPath);
      const resolvedTarget = cleanPath.endsWith("/") ? path.join(target, "index.html") : target;
      try {
        await access(resolvedTarget);
      } catch {
        throw new Error(`Broken internal link "${href}" in ${path.relative(root, file)}`);
      }
    }
  }
  for (const needle of forbidden) {
    if (contents.includes(needle)) {
      throw new Error(`Forbidden token "${needle}" found in ${path.relative(root, file)}`);
    }
  }
}

// /pilot/ (2026-11-04): founding-partners teaser. QR still lands on #book.
// The page answers why this differs from the chart, and what vault analysis
// returns. No prices, seat or week counts, Craig Hospital claims, or the
// words trace, traces, traced, or tracing. The consumer audio-deleted line
// stays on /bastcare/privacy/.
const pilotHtml = await readFile(path.join(distDir, "pilot/index.html"), "utf8");
assertGlobalHeader(pilotHtml, "pilot");
{
  const audience = pilotHtml.match(/class="pilot-audience">([\s\S]*?)<\/p>/);
  if (!audience) throw new Error("missing pilot audience");
  const audienceText = audience[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (audienceText !== "Founding partners (hospitals, clinics and senior living)") {
    throw new Error(`pilot audience is "${audienceText}"`);
  }
}
assertExcludes(pilotHtml, "For care teams and health systems", "retired pilot audience");
assertExcludes(pilotHtml, "healthcare nonprofit", "retired pilot audience");
const notFoundHtml = await readFile(path.join(distDir, "404.html"), "utf8");
assertIncludes(notFoundHtml, 'href="/assets/styles.css?v=', "absolute 404 stylesheet");
assertIncludes(notFoundHtml, 'src="/assets/analytics-consent.js?v=', "absolute 404 analytics script");
assertIncludes(notFoundHtml, 'src="/assets/bast-logo.svg"', "absolute 404 logo");
assertExcludes(notFoundHtml, 'href="assets/', "relative 404 asset link");
assertExcludes(notFoundHtml, 'src="assets/', "relative 404 asset script");
const pilotBookHref = 'href="https://bookings.cloud.microsoft/book/MeetwithBethRudden@bast.ai/?ismsaljsauthenabled"';
assertIncludes(pilotHtml, '<section id="book" class="pilot-hero"', "pilot #book hero anchor");
const pilotHeroCta = pilotHtml.indexOf(`<a class="pilot-cta" ${pilotBookHref} data-lead-type="founding_partner" data-lead-placement="pilot-hero">Book a 30-minute call</a>`);
if (pilotHeroCta < pilotHtml.indexOf('id="book"') || pilotHeroCta > pilotHtml.indexOf("pilot-photo")) {
  throw new Error("pilot booking CTA must sit in the #book hero, before the photo");
}
if (pilotHtml.split(pilotBookHref).length - 1 < 2) throw new Error("pilot page needs a repeated booking CTA");
assertIncludes(bastcareHome, `${pilotBookHref} data-lead-type="bastcare_demo" data-lead-placement="bastcare-page">Book a demo</a>`, "BastCare page demo CTA");
assertIncludes(indexHtml, `${pilotBookHref} data-lead-type="bastcare_demo" data-lead-placement="home-demo"`, "homepage single demo button");
assertIncludes(indexHtml, `${pilotBookHref} data-lead-type="bastcare_demo" data-lead-placement="home-hero">Book a demo</a>`, "homepage hero demo button");
const demoLandingHtml = await readFile(path.join(distDir, "demo/index.html"), "utf8");
assertGlobalHeader(demoLandingHtml, "demo");
assertIncludes(demoLandingHtml, "<h1 id=\"demo-title\">See a demo on your own data.</h1>", "demo page headline");
assertIncludes(demoLandingHtml, `${pilotBookHref} data-lead-type="bastcare_demo" data-lead-placement="demo-page">Book a demo</a>`, "demo page button");
assertIncludes(demoLandingHtml, 'rel="canonical" href="https://www.bast.ai/demo/"', "demo page canonical");
assertExcludes(demoLandingHtml, "http-equiv=\"refresh\"", "demo page is a real page, not a redirect");
assertIncludes(demoLandingHtml, 'src="/assets/analytics-consent.js?v=', "demo page analytics after consent");
assertIncludes(sitemapXml, "/demo/</loc>", "demo page sitemap route");
const marketPageHtml = await readFile(path.join(distDir, "market/index.html"), "utf8");
// Dash guard (Dec 14, 2026): authored copy uses en dashes, never em dashes, and a
// hyphenated compound or number-unit never turns into an en dash (e.g. "30–minute").
{
  const srcDir = path.join(root, "src");
  const authored = (await collectFiles(srcDir)).filter((f) => /\.(html|txt|css)$/.test(f));
  for (const file of authored) {
    const text = await readFile(file, "utf8");
    const rel = path.relative(srcDir, file);
    if (text.includes("\u2014")) throw new Error(`Em dash (U+2014) in ${rel}; use an en dash (U+2013) outside verbatim quotes`);
    const joined = text.match(/.{0,20}[A-Za-z0-9]\u2013[a-z].{0,20}/);
    if (joined) throw new Error(`En dash joins a compound in ${rel}: "${joined[0]}" – restore the hyphen (U+002D)`);
  }
  for (const [html, needle, label] of [
    [marketPageHtml, "show-your-work", "market close kicker hyphens"],
    [marketPageHtml, "Book a 30-minute call.", "market close 30-minute hyphen"],
    [indexHtml, "Book a 30-minute call.", "homepage demo 30-minute hyphen"],
  ]) assertIncludes(html, needle, label);
}

// Proof strip: every tile must match its entry in library.json (strength, source, numbers).
{
  const proof = JSON.parse(await readFile(path.join(root, "src/assets/data/demo-proof.json"), "utf8"));
  const library = JSON.parse(await readFile(path.join(root, "src/assets/data/library.json"), "utf8"));
  if (proof.items.length < 3 || proof.items.length > 6) throw new Error("demo-proof.json needs 3 to 6 items");
  for (const item of [...proof.items, proof.market]) {
    const study = library.studies.find((entry) => entry.id === item.id);
    if (!study) throw new Error(`demo-proof.json: ${item.id} is not in library.json`);
    if (!Array.isArray(item.verify) || !item.verify.length) throw new Error(`demo-proof.json: ${item.id} needs verify strings`);
    for (const text of item.verify) {
      if (!study.finding.includes(text)) throw new Error(`demo-proof.json: "${text}" is not in the ${item.id} entry`);
    }
    for (const html of (item === proof.market ? [marketPageHtml] : [indexHtml, demoLandingHtml])) {
      assertIncludes(html, `href="/evidence/#library-${item.id}"`, `proof strip link to ${item.id}`);
      assertIncludes(html, `${study.strength} evidence &middot; ${study.source}`, `proof strip source line for ${item.id}`);
    }
  }
  assertIncludes(indexHtml, 'class="demo-proof"', "homepage step 3 proof strip");
  assertIncludes(demoLandingHtml, 'class="demo-proof"', "demo page proof strip");
  assertExcludes(indexHtml, "__DEMO_PROOF__", "proof strip placeholder resolved on home");
  assertExcludes(indexHtml, "__MARKET_PROOF__", "market proof placeholder resolved on home");
  assertExcludes(marketPageHtml, "__MARKET_PROOF__", "market proof placeholder resolved on the market page");
  assertIncludes(marketPageHtml, "demo-proof-market", "MedLog tile in the market page close");
}
// Ontology market section (Dec 11, 2026): homepage block, /market/ list, tracked CTAs, sitemap.
{
  const marketHtml = await readFile(path.join(distDir, "market/index.html"), "utf8");
  // First-impression pass (Dec 14, 2026): the market block left the homepage; one line links to /market/.
  assertExcludes(indexHtml, 'data-market-block', "market block left the homepage");
  for (const gone of ["Palantir", "Faro AI", "$37.3M", "market-tiles"]) assertExcludes(indexHtml, gone, `homepage market detail: ${gone}`);
  assertIncludes(indexHtml, '<a href="/market/">The market put $430.8M into ontology this year. Lurie Cancer Center runs ours in production.', "homepage market line");
  assertIncludes(marketHtml, 'href="/demo/" data-lead-type="bastcare_demo" data-lead-placement="market_close">Book a demo</a>', "market page close demo button");
  {
    const order = ["hero-title", "doors-title", "stories-title", "market-line", "helps-title", "demo-title", "home-manifesto-title"];
    const marks = ['id="hero-title"', 'aria-label="Choose your path"', 'id="stories-title"', 'class="home-market-line"', 'id="helps-title"', 'id="demo-title"', 'id="home-manifesto-title"'];
    let last = -1;
    marks.forEach((mark, i) => {
      const at = indexHtml.indexOf(mark);
      if (at < 0 || at < last) throw new Error(`homepage order broken at ${order[i]}`);
      last = at;
    });
    assertIncludes(indexHtml, "BastCare, free to try right now on iPhone.", "family door copy");
    assertExcludes(indexHtml, "free to download on iPhone", "homepage repeats download wording");
    assertIncludes(indexHtml, 'href="/pilot/">Become a founding partner', "hospital door link");
    assertIncludes(indexHtml, "Retain more of the conversation, so you can be present in the room.", "hero line");
    if ((indexHtml.match(/Lurie Cancer Center at Northwestern runs Bast in production\./g) || []).length !== 1) throw new Error("homepage repeats the Lurie line");
    if (indexHtml.includes("<p>Since 2024.</p>")) throw new Error("duplicate Since 2024 line is back");
    assertIncludes(indexHtml, "Nursing attrition down 26% across 764 students. Graduating nurses up 38%.", "Maryville fall proof wording");
    assertExcludes(indexHtml, "Book a demo with your own data", "second demo block merged");
    assertExcludes(indexHtml, 'id="since-2022"', "Since 2022 band folded into proof");
  }
  assertIncludes(marketHtml, `${pilotBookHref} data-lead-type="bastcare_demo" data-lead-placement="market-page"`, "market page demo CTA");
  assertIncludes(marketHtml, "Free to try right now", "market page try CTA");
  assertIncludes(sitemapXml, "/market/</loc>", "market sitemap route");
  assertIncludes(sitemapXml, "/2026/</loc>", "2026 wrapped sitemap route");
  const marketEntries = marketHtml.match(/<li class="card market-entry"/g) || [];
  if (marketEntries.length !== 45) throw new Error(`market page lists ${marketEntries.length} entries, expected 44 companies and 1 standard`);
  for (const entryHtml of marketHtml.split('<li class="card market-entry"').slice(1)) {
    if (!/href="https?:\/\/[^"]+" target="_blank" rel="noopener">Source/.test(entryHtml.split("</li>")[0])) throw new Error("every market entry needs a source link");
  }
  const roundCells = [...marketHtml.split("<tbody>")[1].split("</tbody>")[0].matchAll(/<tr><th scope="row">[^<]+<\/th><td>\$([0-9.]+)M<\/td>/g)].map((m) => Number(m[1]));
  const roundTotal = Math.round(roundCells.reduce((a, b) => a + b, 0) * 10) / 10;
  if (roundCells.length !== 15 || roundTotal !== 430.8) throw new Error(`market rounds add to ${roundTotal} over ${roundCells.length} rounds, expected 430.8 over 15`);
  assertIncludes(marketHtml, "In preview", "Microsoft ontology item marked in preview");
}
assertIncludes(privacyHtml, "The evidence library uses the same consent-based analytics as the rest of the site.", "privacy page evidence analytics line");
if (pilotHtml.split(`${pilotBookHref} data-lead-type="founding_partner"`).length - 1 < 2) throw new Error("every pilot booking CTA needs founding_partner lead tracking");
assertIncludes(pilotHtml, `href="${bastcareAppStoreUrl}"`, "pilot App Store link");
assertExcludes(pilotHtml, 'href="/assets/bastcare-pilot-one-pager.pdf"', "pilot page does not feature the one-pager");
assertIncludes(pilotHtml, 'alt="Beth Rudden with her sister"', "pilot photo alt text");
assertIncludes(pilotHtml, "Your pilot measures results with the Zarit caregiver survey.", "pilot Zarit measure");
assertIncludes(pilotHtml, "Levoy K, et al.", "pilot research citation");
assertExcludes(pilotHtml, "Audio is deleted once the summary is saved.", "consumer privacy line stays off the pilot page");
assertIncludes(pilotHtml, "Why this is different from the chart", "chart-vs-transcripts section");
assertIncludes(pilotHtml, "My mom told her doctor five times she didn", "Beth chart quote");
assertIncludes(pilotHtml, "<cite>Beth Rudden</cite>", "Beth attribution");
assertIncludes(pilotHtml, "Unasked questions", "unasked-questions point");
assertIncludes(pilotHtml, "One relative carries it", "one-relative point");
assertIncludes(pilotHtml, "The chart records the care team", "chart-version point");
assertIncludes(pilotHtml, "What you get from vault analysis", "vault analysis section");
assertIncludes(pilotHtml, "opts in to share", "consent step");
assertIncludes(pilotHtml, "stays on their phone", "phone-stays step");
assertIncludes(pilotHtml, "under a BAA", "vault BAA step");
assertIncludes(pilotHtml, "with your permission", "permission step");
assertIncludes(pilotHtml, "What people ask for most", "report: asks");
assertIncludes(pilotHtml, "Where follow-up breaks", "report: follow-up");
assertIncludes(pilotHtml, "What families carry at home", "report: home");
assertIncludes(pilotHtml, "your team can act on", "report: act");
assertIncludes(pilotHtml, "map to the words spoken", "report maps to spoken words");
assertIncludes(pilotHtml, "Your EHR tells you what was charted. The transcripts tell you what was said.", "vault closer");
assertIncludes(pilotHtml, 'href="/bastcare/privacy/"', "pilot links to the privacy policy");
assertIncludes(pilotHtml, ">Start here</h2>", "pilot end heading");
assertExcludes(pilotHtml, "303-717-6099", "pilot phone number");
assertExcludes(pilotHtml, "tel:+13037176099", "pilot phone link");
for (const banned of [/\$\s?\d/, /Craig/i, /\btrac(e|es|ed|ing)\b/i, /\bno audio or transcript\b/i, /\bfree (iPhone )?app\b/i, /\b\d+\s*(licenses|seats|weeks|months|days)\b/i, /\b(per|a) (month|year|license|seat)\b/i]) {
  if (banned.test(pilotHtml)) throw new Error(`pilot page contains banned wording: ${banned}`);
}
for (const [rel, maxBytes] of [["assets/pilot/beth-and-sister.webp", 250_000], ["assets/pilot/beth-and-sister.jpg", 250_000]]) {
  const { size } = await stat(path.join(distDir, rel));
  if (size > maxBytes) throw new Error(`${rel} is ${size} bytes; limit ${maxBytes}`);
}

// BastCare legal page keeps the approved privacy Q&A (Beth, 2026-10-25).
// The old /bastcare/privacy-faq/ URL redirects here.
for (const approved of [
  '<h2 id="privacy-qa-title">Your data. Your call.</h2>',
  "Here's how BastCare handles your data, in plain words.",
  "<p>Audio is deleted once the summary is saved. Bast's servers don't save the transcript unless you opt in under Settings. Summaries belong to the user. They stay on your phone until you delete them. We keep only basic technical data that holds no visit content.</p>",
  "<p>Yes. BastCare is safe for kids. A child's doctor visit should include an adult.</p>",
  'See the <a href="/bastcare/processors/">provider list</a>.',
  '<a href="/bastcare/delete-account/">Delete your account</a> anytime in Settings.',
  'Email <a href="mailto:community@bast.ai">community@bast.ai</a>.',
]) {
  assertIncludes(bastcarePrivacy, approved, `approved privacy Q&A copy: ${approved}`);
}
if ((bastcarePrivacy.match(/class="faq-item"/g) || []).length !== 11) {
  throw new Error("privacy Q&A must keep exactly the 11 approved questions");
}
assertIncludes(bastcarePrivacy, '"FAQPage"', "privacy Q&A FAQPage structured data");
assertIncludes(bastcarePrivacy, 'href="#privacy-qa"', "legal page link to privacy Q&A");
assertIncludes(bastcarePrivacy, 'id="terms"', "terms section on the legal page");
assertIncludes(bastcarePrivacy, 'id="processors"', "processors section on the legal page");
for (const [contents, label] of [[bastcarePrivacy, "BastCare legal page"]]) {
  for (const banned of [/\bno audio or transcript\b/i, /\bfree (iPhone )?app\b/i]) {
    if (banned.test(contents)) throw new Error(`${label} contains banned wording: ${banned}`);
  }
}

// /evidence/ (Beth, 2026-11-15): public preview plus the published library
// file on this site. The optional updates form posts to the forms API and
// does not hide the studies. No Brevo API host or key.
{
  const evidenceSiteUrl = process.env.SITE_URL || "https://www.bast.ai";
  const evidenceSiteEnv = process.env.SITE_ENV || "local";
  const evidenceRobots = process.env.ROBOTS_META || (evidenceSiteEnv === "production" ? "index, follow" : "noindex, nofollow");
  assertIncludes(sitemapXml, `${evidenceSiteUrl}/evidence/</loc>`, "evidence library sitemap route");
  assertIncludes(llmsTxt, `${evidenceSiteUrl}/evidence/`, "evidence library in llms.txt");
  assertIncludes(evidenceHtml, `<meta name="robots" content="${evidenceRobots}">`, "evidence robots follow the build setting");
  if ((evidenceHtml.match(/<meta name="robots"/g) || []).length !== 1) {
    throw new Error("evidence page must have exactly one robots meta");
  }
  assertIncludes(evidenceHtml, '<meta name="referrer" content="no-referrer">', "evidence referrer policy");
  assertIncludes(evidenceHtml, `<link rel="canonical" href="${evidenceSiteUrl}/evidence/">`, "evidence canonical URL");
  assertIncludes(evidenceHtml, '<time datetime="2026-12-27">December 27, 2026</time>', "evidence last-updated date");
  assertIncludes(evidenceHtml, '<span data-evidence-count>112</span> studies', "evidence header study count");
  assertIncludes(evidenceHtml, 'All <span data-evidence-count>112</span> studies', "evidence library study count");
  assertIncludes(evidenceHtml, "Updated when we add studies", "evidence updates when studies are added");
  assertExcludes(evidenceHtml, "weekly", "evidence page does not claim a weekly refresh");
  assertIncludes(evidenceHtml, "preliminary vendor report", "Kansas pilot vendor-report label");
  assertIncludes(evidenceJs, "Preliminary vendor report", "vendor-report badge in library");
  assertIncludes(evidenceHtml, "National Caregiving Month: the strongest evidence", "caregiving month featured heading");
  assertIncludes(evidenceHtml, "data-evidence-featured", "featured section hook");
  assertIncludes(evidenceHtml, "data-evidence-highlights", "five findings stay available when featured is empty");
  assertIncludes(evidenceJs, "whyItMatters", "optional why-it-matters field");
  assertIncludes(evidenceJs, "Why this matters:", "why-it-matters label");
  assertIncludes(evidenceJs, "study.published", "optional published date");
  assertIncludes(evidenceJs, "libraryData.featured", "featured ids come from the library file");
  assertIncludes(evidenceHtml, "Send me Bast updates", "updates checkbox label");
  assertIncludes(evidenceHtml, 'name="website"', "honeypot field");
  assertIncludes(evidenceHtml, 'class="evlib-hp"', "honeypot hidden from people");
  assertIncludes(evidenceJs, "updates", "updates flag in the sign-up body");
  assertIncludes(evidenceHtml, "The library on this page is open either way.", "updates form does not gate the library");
  assertIncludes(evidenceHtml, 'data-evidence-library', "library markup is on the page");
  assertExcludes(evidenceHtml, "data-evidence-library\" hidden", "library is not hidden behind the email form");
  assertExcludes(evidenceHtml, "data-evidence-gate", "email gate markup is gone");
  assertExcludes(evidenceHtml, "Email me the confirmation link", "confirmation link is not the way in");
  assertIncludes(evidenceJs, "history.replaceState", "leftover confirmation code removed from the address bar");
  assertIncludes(evidenceJs, 'referrerPolicy: "no-referrer"', "sign-up fetch sends no referrer");
  assertIncludes(evidenceJs, 'fetch("/assets/data/library.json"', "library loads from the static file");
  assertExcludes(evidenceJs, 'apiFetch("/library"', "page does not call the forms library route");
  assertExcludes(evidenceJs, "Authorization", "library request does not send a confirmation code");
  assertExcludes(evidenceJs, "Bearer", "library request does not send a bearer token");
  assertExcludes(evidenceJs, "This link expired", "expired-link message is gone");
  assertExcludes(evidenceJs, "Sign up again", "page does not ask the reader to sign up again for access");
  assertIncludes(evidenceJs, "Please wait", "kind rate-limit message");
  assertIncludes(evidenceJs, "The full library didn't load.", "failed library load does not ask for email");
  assertIncludes(privacyHtml, 'Contact form messages go from Bast\'s own server to Bast\'s inbox by email, sent through Brevo (Sendinblue SAS) under <a href="https://www.brevo.com/legal/privacypolicy/">Brevo\'s privacy policy</a>.', "contact form privacy sentence");
  assertIncludes(privacyHtml, 'If the visitor ticks the "Send me Bast updates" box, their name and email are kept in Brevo so Bast can send updates, and they can unsubscribe at any time.', "contact updates privacy sentence");
  assertExcludes(privacyHtml, "The visitor's email app opens if that send fails.", "contact form email-app fallback");
  assertIncludes(bastcarePrivacy, "Asked every time, before recording starts", "privacy comparison consent cell");
  assertIncludes(privacyHtml, "Last updated November 1, 2026.", "privacy page updated date");
  assertIncludes(privacyHtml, "Evidence-library sign-ups are handled by Brevo (Sendinblue SAS, EU) to send the confirmation link and any updates the person opted into.", "evidence library privacy sentence");
  assertIncludes(privacyHtml, "Every email has an unsubscribe link.", "evidence library unsubscribe sentence");
  const updatesInput = evidenceHtml.match(/<input\b[^>]*name="updates"[^>]*>/);
  if (!updatesInput) throw new Error("Missing updates checkbox");
  if (/\bchecked\b/.test(updatesInput[0])) throw new Error("updates checkbox must be unticked by default");
  assertExcludes(evidenceHtml, "fetch(", "fetch in evidence HTML");
  assertExcludes(evidenceHtml, "library.json", "library filename stays out of the evidence page");
  assertIncludes(evidenceJs, "/assets/data/library.json", "evidence script names the static library file");
  assertIncludes(evidenceJs, "Updated ${updated}", "unlocked library prints a plain updated date");
  assertIncludes(evidenceJs, "formatUpdated(libraryData.lastUpdated)", "updated line uses the file date");
  assertExcludes(evidenceJs, "This page does not save the confirmation link.", "page does not tell readers to keep a confirmation link");
  assertExcludes(evidenceJs, "localStorage", "evidence script does not store a browser pass");
  assertIncludes(bastcareHome, "the full library is open to everyone.", "BastCare page no longer asks for an email to open the library");
  assertExcludes(bastcareHome, "Confirm your email and the full library opens.", "BastCare page drops the email gate");
  assertIncludes(llmsTxt, "each with its source and caveat, open to everyone.", "llms.txt describes an open library");
  assertExcludes(llmsTxt, "email confirmation", "llms.txt does not describe an email gate");
  assertExcludes(evidenceJs, "libraryData.title", "library title is not shown");
  assertExcludes(evidenceJs, "libraryData.status", "library status is not shown");
  assertExcludes(evidenceJs, "libraryData.source", "library source note is not shown");
  assertExcludes(evidenceJs, "libraryData.schemaVersion", "library schema is not shown");
  if ((evidenceJs.match(/fetch\s*\(/g) || []).length !== 2) {
    throw new Error("evidence script must call fetch twice: the static library, then the updates form");
  }
  {
    const libraryFile = path.join(distDir, "assets/data/library.json");
    const libraryBytes = await readFile(libraryFile);
    if (libraryBytes.length !== 135847) {
      throw new Error(`library.json must be 135847 bytes, found ${libraryBytes.length}`);
    }
    const librarySha = createHash("sha256").update(libraryBytes).digest("hex");
    if (librarySha !== "e2532308d7c1f8f36714bf61e18f4e697e0137107d7d6ba1c97af3a46e8b3a82") {
      throw new Error(`library.json sha256 mismatch: ${librarySha}`);
    }
    const libraryJson = JSON.parse(libraryBytes.toString("utf8"));
    if (!Array.isArray(libraryJson.studies) || libraryJson.studies.length !== 112) {
      throw new Error("library.json must contain 112 studies");
    }
    if (libraryJson.studies.some((study) => study && study.id === "B12")) {
      throw new Error("retracted study B12 is still in the library");
    }
    if (libraryJson.lastUpdated !== "2026-12-27") {
      throw new Error(`library.json lastUpdated must be 2026-12-27, found ${libraryJson.lastUpdated}`);
    }
  }
  const evidenceUrls = evidenceJs.match(/https?:\/\/[^\s"'`)]+/g) || [];
  const evidenceOrigins = new Set(evidenceUrls.map((url) => {
    try { return new URL(url).origin; } catch { return "invalid"; }
  }));
  if (evidenceOrigins.size !== 1 || !evidenceOrigins.has("https://forms.aws.bast.ai")) {
    throw new Error(`evidence script must use exactly one fetch origin https://forms.aws.bast.ai; found ${[...evidenceOrigins].join(", ") || "none"}`);
  }
  const previewIds = new Set(["A1", "A19", "A5", "B2", "B8"]);
  const foundIds = new Set();
  for (const match of `${evidenceHtml}\n${evidenceJs}\n${evidenceCss}`.matchAll(/\b([A-C]\d+)\b/g)) {
    foundIds.add(match[1]);
  }
  for (const id of foundIds) {
    if (!previewIds.has(id)) throw new Error(`Study id ${id} is outside the five public previews`);
  }
  for (const id of previewIds) {
    assertIncludes(evidenceHtml, `id="${id}"`, `evidence preview card ${id}`);
  }
  const previews = [
    ["A1", ["94.9%", "34.5%"], ["https://doi.org/10.1038/s41591-025-04074-y"]],
    ["A19", ["48%", "17%", "127%"], ["https://pubmed.ncbi.nlm.nih.gov/40560616/"]],
    ["A5", ["19 percentage points", "84.5%", "70.6%", "12.2%", "25.1%"], [
      "https://www.hbs.edu/ris/Publication%20Files/dell-acqua-et-al-2026-navigating-the-jagged-technological-frontier_5c589c8c-fbb5-458f-b285-c944746cd717.pdf",
      "https://doi.org/10.1287/orsc.2025.21838",
    ]],
    ["B2", ["557 days", "28.3%"], ["https://pubmed.ncbi.nlm.nih.gov/17101889/"]],
    ["B8", ["25% at 90 days"], ["https://pubmed.ncbi.nlm.nih.gov/28369687/"]],
  ];
  for (const [id, numbers, links] of previews) {
    for (const number of numbers) assertIncludes(evidenceHtml, number, `${id} preview number ${number}`);
    for (const link of links) assertIncludes(evidenceHtml, `href="${link}"`, `${id} preview source link`);
  }
  for (const [contents, label] of [[evidenceHtml, "evidence page"], [evidenceJs, "evidence script"]]) {
    // Policy (Beth, Dec 10, 2026): the evidence library uses the site's consent flow. Nothing loads
    // Google before consent, so the page and script never load or call Google directly.
    for (const banned of ["googletagmanager", "gtag(", "document.cookie", "localStorage", "sessionStorage", "sendBeacon", "formspree", "hubspot", "mailchimp", "XMLHttpRequest"]) {
      assertExcludes(contents, banned, `tracking or storage on ${label}: ${banned}`);
    }
  }
  assertIncludes(evidenceHtml, 'src="/assets/analytics-consent.js?v=', "evidence page loads the consent-gated analytics script");
  assertIncludes(evidenceJs, 'window.bastTrack("generate_lead"', "evidence sign-up lead tracking");
  assertIncludes(evidenceJs, 'lead_type: "evidence_signup"', "evidence sign-up lead type");
  {
    const signupBody = evidenceJs.slice(evidenceJs.indexOf('apiFetch("/signup"'));
    const trackAt = signupBody.indexOf('window.bastTrack("generate_lead"');
    const okAt = signupBody.indexOf("if (!response.ok)");
    if (trackAt < 0 || okAt < 0 || trackAt < okAt) throw new Error("evidence sign-up lead must fire only after a confirmed successful response");
  }
  assertIncludes(analyticsConsentJs, "!hasAnalyticsConsent()", "analytics load waits for consent");
  assertExcludes(evidenceHtml.replace(/<script>window\.BAST_GA[^<]*<\/script>/, ""), "G-", "no hard-coded measurement id on the evidence page");
  const evidenceCopy = `${evidenceHtml}\n${evidenceJs}\n${evidenceCss}`;
  for (const banned of [/\bfree (iPhone )?app\b/i, /Craig/i, /acquir/i, /Van Westendorp/i, /Gabor-Granger/i, /How Beth can use/i, /40% higher quality/i, /43% vs 17%/]) {
    if (banned.test(evidenceCopy)) throw new Error(`evidence library contains banned wording: ${banned}`);
  }
  function assertNoSecrets(contents, label) {
    if (/api\.brevo\.com|api\.sendinblue\.com/i.test(contents)) {
      throw new Error(`Brevo API host in ${label}`);
    }
    if (/xkeysib-[A-Za-z0-9]|xsmtpsib-[A-Za-z0-9]/i.test(contents)) {
      throw new Error(`key-shaped string in ${label}`);
    }
    if (/\b(?:api[_-]?key|client[_-]?secret|secret[_-]?key)\b\s*[:=]\s*['"][A-Za-z0-9+/_=-]{12,}/i.test(contents)) {
      throw new Error(`key-shaped string in ${label}`);
    }
  }
  for (const file of files) {
    if (![".html", ".js", ".css", ".xml", ".txt", ".json", ".md"].includes(path.extname(file))) continue;
    assertNoSecrets(await readFile(file, "utf8"), path.relative(distDir, file));
  }
}

// Marketing confidence: visible rating counts and hedge words in built HTML
// text (including titles, descriptions, alt text, and labels) and llms.txt.
// JSON-LD stays out of this scan so ratingCount can remain there.
const marketingAllowlist = JSON.parse(await readFile(path.join(root, "scripts/marketing-allowlist.json"), "utf8"));
const hedgePatterns = [
  ["just", /\bjust\b/gi],
  ["only", /\bonly\b/gi],
  ["small", /\bsmall\b/gi],
  ["early", /\bearly\b/gi],
  ["first", /\bfirst\b/gi],
  ["still", /\bstill\b/gi],
  ["so far", /\bso far\b/gi],
  ["hope", /\bhope\b/gi],
  ["for now", /\bfor now\b/gi],
  ["currently", /\bcurrently\b/gi],
  ["temporarily", /\btemporarily\b/gi],
  ["coming soon", /\bcoming soon\b/gi],
  ["positioned for", /\bpositioned for\b/gi],
];
const ratingCountPatterns = [
  ["from N ratings", /from\s+\d+\s+ratings?\b/gi],
  ["N ratings", /\b\d+\s+ratings?\b/gi],
];

function decodePublicText(value) {
  return value
    .replace(/&rsquo;|&#8217;|&rsquo;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&#\d+;|&[a-z]+;/gi, " ");
}

function publicCopyText(html) {
  const bits = [];
  for (const tag of html.matchAll(/<meta\b[^>]*>/gi)) {
    const name = tag[0].match(/(?:name|property)="([^"]*)"/i)?.[1] || "";
    const content = tag[0].match(/content="([^"]*)"/i)?.[1] || "";
    if (["description", "og:description", "twitter:description"].includes(name)) bits.push(content);
  }
  const title = html.match(/<title>([^<]*)<\/title>/i);
  if (title) bits.push(title[1]);
  for (const attr of html.matchAll(/\b(?:alt|aria-label)="([^"]*)"/gi)) bits.push(attr[1]);
  const body = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  bits.push(body);
  return decodePublicText(bits.join("\n")).replace(/\s+/g, " ");
}

function allowlistCovers(rel, text, index, length) {
  return marketingAllowlist.some((entry) => {
    if (entry.file !== rel) return false;
    let from = 0;
    while (from <= text.length) {
      const at = text.indexOf(entry.phrase, from);
      if (at === -1) return false;
      const end = at + entry.phrase.length;
      if (index >= at && index + length <= end) return true;
      from = at + 1;
    }
    return false;
  });
}

const confidenceFailures = [];
for (const file of files) {
  const ext = path.extname(file);
  if (ext !== ".html" && path.basename(file) !== "llms.txt") continue;
  const rel = path.relative(distDir, file);
  const raw = await readFile(file, "utf8");
  const text = ext === ".txt" ? raw.replace(/\s+/g, " ") : publicCopyText(raw);
  const patterns = [
    ...hedgePatterns.map(([label, re]) => [label, re]),
    ...ratingCountPatterns,
  ];
  for (const [label, re] of patterns) {
    re.lastIndex = 0;
    let match;
    while ((match = re.exec(text))) {
      if (allowlistCovers(rel, text, match.index, match[0].length)) continue;
      const snippet = text.slice(Math.max(0, match.index - 40), match.index + match[0].length + 40).trim();
      confidenceFailures.push(`${rel}: ${label} in "${snippet}"`);
    }
  }
}
if (confidenceFailures.length) {
  throw new Error(`Marketing confidence check failed:\n${confidenceFailures.slice(0, 30).join("\n")}`);
}

// Footer removals (Beth, 2026-11-05): Agent OS, Claims and proof, Reliability
// frames, Team, and Investors leave the site footer. Overview, Architecture,
// and Demos stay. Care-teams / founding-partners wording is not asserted here.
const retiredFooterNeedles = [
  ['href="/platform/delivery/"', "Agent OS"],
  ['href="/platform/evidence/"', "Claims and proof"],
  ['href="/frames/"', "Reliability frames"],
  ['href="/about/#team"', "Team"],
  ['href="/investors.html"', "Investors"],
  [">Team<", "Team label"],
  [">Investors<", "Investors label"],
  [">Agent OS<", "Agent OS label"],
  [">Claims and proof<", "Claims and proof label"],
  [">Reliability frames<", "Reliability frames label"],
];
for (const file of files) {
  if (path.extname(file) !== ".html") continue;
  const contents = await readFile(file, "utf8");
  const rel = path.relative(distDir, file);
  if (contents.includes('href="/investors.html"')) {
    throw new Error(`Investors link remains in ${rel}`);
  }
  const footerNav = contents.match(/<nav class="footer-nav"[\s\S]*?<\/nav>/);
  if (!footerNav) continue;
  for (const needle of ['href="/platform/">Overview</a>', 'href="/demos/"']) {
    if (!footerNav[0].includes(needle)) throw new Error(`Missing ${needle} in the footer of ${rel}`);
  }
  for (const [needle, label] of retiredFooterNeedles) {
    if (footerNav[0].includes(needle)) throw new Error(`${label} remains in the footer of ${rel}`);
  }
}

for (const file of await collectFiles(distDir)) {
  const contents = await readFile(file, "utf8");
  for (const route of ["architecture", "delivery", "evidence", "demo"]) {
    if (contents.includes(`/platform/${route}`)) {
      throw new Error(`Link to removed /platform/${route}/ in ${path.relative(distDir, file)}`);
    }
  }
}

// /download/: canonical BastCare download link (data/download-redirect.json).
{
  const downloadConfig = validateDownloadRedirect(
    JSON.parse(await readFile(path.join(root, "data/download-redirect.json"), "utf8")),
  );
  const downloadHtml = await readFile(path.join(distDir, "download/index.html"), "utf8");
  const escapeDownload = (value) => String(value)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const defaultDownload = escapeDownload(downloadConfig.defaultTarget);
  assertIncludes(downloadHtml, `<meta http-equiv="refresh" content="0; url=${defaultDownload}">`, "download redirect fallback");
  assertIncludes(downloadHtml, `id="download-bastcare" href="${defaultDownload}"`, "download button");
  assertIncludes(downloadHtml, '<meta name="robots" content="noindex">', "download page stays out of the index");
  assertIncludes(downloadHtml, '<link rel="canonical" href="https://www.bast.ai/bastcare/">', "download page canonical");
  assertIncludes(downloadHtml, '<meta property="og:url" content="https://www.bast.ai/download/">', "download share URL");
  assertIncludes(downloadHtml, "window.location.replace(finalUrl)", "download script redirect");
  assertExcludes(downloadHtml, "__DOWNLOAD_", "download build tokens");
  assertExcludes(downloadHtml, "6830210433", "expired App Store event on download page");
  assertExcludes(downloadHtml, "https://apps.apple.com/app/bastcare", "incorrect App Store URL on download page");
  assertExcludes(downloadHtml, "googletagmanager", "analytics on download redirect");
  assertExcludes(downloadHtml, "analytics-consent", "analytics script on download redirect");
  assertExcludes(sitemapXml, "/download/", "download redirect stays out of the sitemap");
  const injected = downloadHtml.match(/const config = (.*);/);
  const published = injected ? JSON.parse(injected[1]) : null;
  validateDownloadRedirect(published);
  if (published.defaultTarget !== downloadConfig.defaultTarget ||
      JSON.stringify(published.campaigns) !== JSON.stringify(downloadConfig.campaigns)) {
    throw new Error("/download/ does not match data/download-redirect.json");
  }
  for (const file of await collectFiles(distDir)) {
    if (path.basename(file) === "download-redirect.json") {
      throw new Error("data/download-redirect.json must not be published");
    }
  }
}

// No browser code may load the metrics feed or render the removed counter panel.
for (const file of await collectFiles(distDir)) {
  if (!/\.(html|js)$/.test(file)) continue;
  const contents = await readFile(file, "utf8");
  for (const needle of ["bastcare-metrics.json", "initBastCareMetrics", "data-bastcare-metrics"]) {
    if (contents.includes(needle)) {
      throw new Error(`Browser-side BastCare metrics reference (${needle}) in ${path.relative(distDir, file)}`);
    }
  }
}

console.log("Static site checks passed");
