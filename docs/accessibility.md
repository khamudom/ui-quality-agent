# Accessibility testing

Review axe findings by rule ID, original impact, selector, standards tags, and remediation link. Project rules and exclusions are recorded in both the report and axe evidence. Reproduce failures in the same viewport and theme. Check incomplete rules manually and remember that application states outside the configured routes and scenarios have no automated coverage.

ARIA snapshots expose Playwright's view of selected rendered roles, names, and structure. They are useful for spotting missing names and verifying semantic structure. Closed shadow DOM and browser-specific accessibility mappings can limit what the snapshots and tools expose. Check custom controls and Web Components using real assistive technology.

Use the Tab trace to inspect focus order, candidates for skip links, viewport visibility, and styling hints. The trace alone cannot establish that focus is visibly clear or diagnose every focus trap. Explicit keyboard scenarios can verify activation, dismissal, and restoration for specific controls. The configured scenario must use a test interaction approved for the target environment.

Manually test VoiceOver on macOS, Narrator and NVDA on Windows, and JAWS where available. Use the report checklist to record titles, landmarks, headings, names, labels, control states, announcements, dynamic updates, error handling, and focus. Test actual forced colors and motion settings on relevant systems. Establishing WCAG conformance requires a broader accessibility evaluation, including manual checks.

[Playwright ARIA snapshots](https://playwright.dev/docs/aria-snapshots) · [Playwright media emulation](https://playwright.dev/docs/emulation) · [W3C WAI evaluation overview](https://www.w3.org/WAI/test-evaluate/)
