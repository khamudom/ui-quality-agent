# UI Quality Agent

UI Quality Agent is a reusable, agent-friendly frontend quality assurance toolkit combining browser automation, accessibility testing, performance auditing, visual evidence, and structured engineering reports. It runs against an authorized HTTP preview of any framework and stores evidence locally. Coding agents can interpret the results without an AI API key.

## Quick start

Use [Node.js 24 LTS](https://nodejs.org/en/about/previous-releases). From this repository, install and build the toolkit.

```bash
npm ci
npx playwright install chromium
npm run build
npm run fixture
```

The fixture listens on port 4321. Run the audit from a second terminal in the same directory.

```bash
node dist/cli/index.js init
node dist/cli/index.js doctor --url http://127.0.0.1:4321
node dist/cli/index.js audit --url http://127.0.0.1:4321 --route / /issues
node dist/cli/index.js report
```

The `/issues` page intentionally fails several checks. The CLI prints the evidence directory even when the audit exits with findings. Stop the fixture with Ctrl+C.

On Debian or Ubuntu, use `npx playwright install --with-deps chromium` if system libraries are missing. For workspaces with multiple Playwright versions, install Chromium with the version used by this package. [Playwright browser installation](https://playwright.dev/docs/browsers)

### Local package installation

The package is prepared for future npm distribution. To try the current release, run `npm pack` here and install the resulting tarball from another project.

```bash
npm install -D /absolute/path/to/khamudom-ui-quality-agent-0.1.0.tgz
npx playwright install chromium
npx ui-quality-agent init
npx ui-quality-agent audit --url http://localhost:4321 --only accessibility
```

Start the consuming application's preview before auditing. To use the programmatic API, import `runAudit`, `validateConfig`, and the report schemas from `@khamudom/ui-quality-agent`. TypeScript declarations are included.

## Commands

| Command                                                         | Behavior                                                                                                                       |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `init`                                                          | Creates a starter config and keeps any existing file.                                                                          |
| `doctor [--url <origin>]`                                       | Checks Node, config, Chromium, Lighthouse, output permissions, application reachability, and applicable external executables.  |
| `audit`                                                         | Runs enabled auditors using the current configuration.                                                                         |
| `audit --only accessibility visual --route / /work/charm`       | Replaces configured auditor and route selections.                                                                              |
| `audit --url <origin>`                                          | Uses an existing application and disables managed startup for this run. An explicit URL also permits a missing default config. |
| `audit --output <directory> --timeout <ms>`                     | Overrides the output directory and browser check timeout.                                                                      |
| `audit --allow-commands --allow-interactions`                   | Enables reviewed managed startup, project commands, and declarative UI interactions.                                           |
| `report [run-directory-or-report.json] [--markdown <new-file>]` | Summarizes saved JSON. With no path, reads the newest JSON report in configured output.                                        |

Use `--config <file>` for a different configuration. See [configuration](docs/configuration.md) for a complete example.

### Audit exit codes

| Code      | Meaning                                                                                                                             |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 0         | No observed failing check or execution error. Check the report for warnings, skips, and incomplete coverage.                        |
| 1         | One or more observed product checks failed, including an exceeded performance budget.                                               |
| 2         | Invalid invocation or configuration, setup or cleanup failure, or an auditor execution error. Other checks may still have evidence. |
| 130 / 143 | Interrupted by SIGINT or SIGTERM. The runner cleans up and attempts to save completed evidence.                                     |

## Evidence and architecture

```mermaid
flowchart LR
    CLI["CLI or TypeScript API"] --> Config["Zod configuration"]
    Config --> Runner["Audit runner"]
    Runner --> Server["Existing or explicitly managed preview"]
    Runner --> Auditors["Independent auditors"]
    Server --> Auditors
    Auditors --> Browser["Chromium, Playwright, axe, Lighthouse"]
    Auditors --> Project["Project inventory and optional checks"]
    Browser --> Evidence["Run-local evidence"]
    Project --> Evidence
    Evidence --> Reports["Validated JSON, Markdown, manual checklist"]
    Reports --> Review["Developer or coding agent"]
```

Each run has a unique directory under `.ui-quality/runs/` with optional `report.json` and `report.md`, screenshots, axe results, ARIA snapshots, keyboard traces, Lighthouse reports, and functional observations. The visual manifest links images to their exact viewport and verified state. Reported coverage includes per-check status. Use the reports to inspect coverage and prioritize changes.

| Auditor       | Implemented                                                                                                                                              |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Visual        | Viewport and full-page screenshots, dimensions, horizontal overflow, failed image checks, evidence manifest for visual review.                           |
| Accessibility | axe rules and exclusions, ARIA snapshots, a bounded Tab trace, emulated media states, and a manual checklist for native assistive technology.            |
| Performance   | Sequential mobile and desktop Lighthouse lab profiles, repeated runs, metric medians, budgets, and original Lighthouse report structure with redactions. |
| Functional    | Navigation, resource and JavaScript failures, bounded same-origin HEAD checks, redirects, and explicitly enabled keyboard scenarios.                     |
| Code quality  | Package and configuration inventory and exit status from explicitly enabled project commands. Architecture review is a separate human or agent task.     |

Screen-reader testing requires real assistive technology. A passing axe scan establishes only the coverage of the rules that ran. Lighthouse profiles provide lab measurements. Screenshots, ARIA snapshots, and browser diagnostics can contain sensitive application information. Keep artifacts private, add any custom output directory to Git ignores, and review evidence before sharing.

See [architecture](docs/architecture.md), [accessibility](docs/accessibility.md), [agent integration](docs/agent-integration.md), [the portfolio example](examples/portfolio/README.md), and [roadmap](docs/roadmap.md).

## Developing and contributing

Run `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`, and `npm run build`. After installing Chromium, run `npm run test:browser` and then `npm run test:lighthouse` so their browser workloads do not compete. Open an issue or propose a focused patch with fixture evidence. Keep sensitive reports out of pull requests.

[Node.js release schedule](https://github.com/nodejs/Release) · [Playwright accessibility guide](https://playwright.dev/docs/accessibility-testing) · [Lighthouse Node API](https://github.com/GoogleChrome/lighthouse/blob/main/docs/readme.md)
