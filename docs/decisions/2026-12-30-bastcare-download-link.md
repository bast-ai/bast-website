# Download link supports App Store events and campaigns

Date: 2026-12-30
Owner: Beth

The canonical download link `https://www.bast.ai/download/` opens the main
BastCare App Store listing. Beth approved this shared link so its destination
can change when a new App Store In-App Event banner or campaign goes live.

`data/download-redirect.json` controls `/download/`. This page alone permits
new event and campaign parameters on the main BastCare listing, and the build
rejects the broken `/app/bastcare` address and the expired event
`6830210433`. Every other page continues to use the main listing as decided in
[BastCare links use the main App Store listing](2026-12-15-bastcare-main-app-store-listing.md).
