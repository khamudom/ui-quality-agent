# Architecture

- `src/cli/` exposes initialization, diagnostics, audit selection, and saved report rendering.
- `src/config/` loads versioned configuration and validates effective overrides.
- `src/core/` owns readiness, tool lifetimes, bounded execution, and run-local evidence. It dispatches checks sequentially and can continue after one check fails.
- `src/auditors/` implements visual, accessibility, functional, code quality, and performance checks.
- `src/reporting/` validates and renders the evidence inventory and check outcomes.

An auditor implements the exported `Auditor` contract. Its `plan` receives a validated context and declares individual checks. Each check returns findings and evidence references. The runner derives the default outcome from certainty and severity, records thrown errors separately, and gives execution errors precedence over product failures for the exit code. Programmatic callers can supply auditor implementations for the registered categories. A new category needs a schema and selection entry.

The visual, accessibility, and functional auditors share one lazily launched browser and use a disposable context per check. Lighthouse uses a dedicated Chromium profile and a child process for every run. The child is bounded by a deadline and the profile is disposed after browser cleanup. Lighthouse runs sequentially before later auditable tasks. Saved reports retain detailed Lighthouse output with common header fields and URL secrets redacted. Temporary intermediate results live in a private directory and are removed afterward.

The server manager accepts explicit commands only with caller consent. It checks for an existing listener before starting a managed preview. Cleanup targets the child process group on POSIX systems and uses Windows process-tree termination where available. Use foreground commands that keep their children attached to the managed process. A forcibly killed runner or a server that deliberately detaches can require manual cleanup.

## Security model

Use the toolkit on trusted previews you have permission to test. The navigation guard checks top-level request origins and the final URL. Standard Chromium connections, page scripts, browser redirects, and third-party resources remain part of normal rendering. The allowlist is a target check. Run in a suitably network-isolated environment when the page itself is untrusted. Internal link checks limit their scope to the original route origin, skip query-bearing links, use HEAD, and never follow redirects.

Artifacts are local, with new files and directories created using restrictive permissions where supported. The evidence store rejects traversal, symlink directory components, and overwrites. The runner omits command lines, environment values, application storage values, and raw browser headers from its structured report. Page-generated content, URLs, ARIA snapshots, selectors, screenshots, and even redacted diagnostics may still contain sensitive information. Use non-production test accounts and avoid including secrets in configuration or paths.

The CLI never sends evidence to an AI API. Consume the evidence as data and review it before sharing or granting a coding agent authorization to change the application.
