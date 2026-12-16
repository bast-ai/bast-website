# BastCare links use the main App Store listing

Date: 2026-12-15
Owner: Beth
Status: Approved by Beth Rudden on December 15, 2026

## Decision

The BastCare Caregivers App Store event has ended. Per Beth Rudden's approval on December 15, 2026, every BastCare download link on bast.ai uses the main App Store listing `https://apps.apple.com/us/app/bastcare/id6789669565`.

This supersedes the November 5, 2026 decision in [BastCare page nits from 4 November](2026-11-05-bastcare-page-nits.md), which set every download CTA to the App Store event install link. `scripts/check.mjs` now requires the main listing and fails on any App Store event parameter in an App Store link.
