# Critique refinements (proposal)

This contributor proposal focuses on the Today screen, capture safety, search freshness and map readability. It does not change existing note contents, branding, links or pricing.

- Keep the latest thought and recent notes visible. Place optional agenda items in an expandable More for today section; keep backup and update notices visible.
- Make group navigation distinct from notebook filtering and avoid repeating the latest thought in the main stream.
- Keep attachment and full editor controls available while typing. Persist the capture draft first, then insert the thought, search index and sync entry and clear the draft in one transaction. Lock concurrent submissions; preserve words if storage fails; confirm successful storage.
- Open the saved thought when expanding from a nonempty capture. Show recoverable error messages, label the map action, provide a list alternative and bind search results to their current request.

## Validation

- Capture rollback/retry, submission lock, current search request and unique latest thought regression checks passed with Node SQLite.
- One existing upstream autosave assertion fails on both the base and proposed branch in the local environment. All other Node checks pass when that assertion's test is skipped.
- Added Android smoke/autosave scenarios for the expanded Today section, map list and capture handoff. Full dependency installation, lint, typecheck, Android export and emulator validation remain pending.
- The before/after visual review is a browser concept using public sample data, not an Android build screenshot of the proposed branch.

This is an unmerged contributor proposal, not a release or maintainer-approved decision.
