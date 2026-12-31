export const mainAppStoreUrl = "https://apps.apple.com/us/app/bastcare/id6789669565";

// /download/ is the one link Beth can switch to a new App Store In-App Event
// or campaign. Every destination must still be the main BastCare listing.
export function isValidDownloadTarget(value) {
  if (typeof value !== "string") return false;
  if (value !== mainAppStoreUrl && !value.startsWith(mainAppStoreUrl + "?")) return false;
  if (/[\s\\<>\x00-\x1f\x7f#]/.test(value)) return false;
  try {
    const url = new URL(value);
    if (url.origin !== "https://apps.apple.com" ||
        url.pathname !== "/us/app/bastcare/id6789669565" ||
        url.username || url.password) return false;
    let decoded = value;
    for (let i = 0; i < 3; i++) {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    }
    if (decoded.includes("6830210433")) return false;
    for (const [key, param] of url.searchParams) {
      if (key.toLowerCase() === "eventid" && !/^[0-9]+$/.test(param)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function validateDownloadRedirect(config) {
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    throw new Error("data/download-redirect.json must be an object");
  }
  if (!config.campaigns || typeof config.campaigns !== "object" || Array.isArray(config.campaigns)) {
    throw new Error("data/download-redirect.json campaigns must be an object");
  }
  const targets = [["defaultTarget", config.defaultTarget]];
  for (const [name, target] of Object.entries(config.campaigns)) {
    if (!/^[A-Za-z0-9_-]+$/.test(name)) {
      throw new Error("data/download-redirect.json campaign names use letters, numbers, hyphens, and underscores: " + name);
    }
    targets.push(["campaigns." + name, target]);
  }
  for (const [name, target] of targets) {
    if (!isValidDownloadTarget(target)) {
      throw new Error("data/download-redirect.json " + name + " must be the main BastCare App Store listing: " + mainAppStoreUrl);
    }
  }
  return config;
}
