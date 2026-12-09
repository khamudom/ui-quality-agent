# Configuration

Use a JSON object with `schemaVersion: 1`. The schema rejects unknown keys and invalid paths. Run `init` for a small starter file or use this fixture configuration. From the toolkit repository, save it as `ui-quality.config.json` and run `node dist/cli/index.js audit --allow-commands --allow-interactions`. Port 4321 must be free.

```json
{
  "schemaVersion": 1,
  "project": "Fixture application",
  "baseUrl": "http://127.0.0.1:4321",
  "routes": ["/", "/issues"],
  "viewports": [{ "name": "mobile", "width": 390, "height": 844 }],
  "themes": [
    { "name": "light", "colorScheme": "light" },
    {
      "name": "windows-emulation",
      "forcedColors": "active",
      "reducedMotion": "reduce"
    }
  ],
  "audits": { "codeQuality": false },
  "server": {
    "start": {
      "executable": "node",
      "args": ["tests/fixtures/server.mjs", "4321"]
    },
    "startupTimeoutMs": 15000
  },
  "functional": {
    "linkLimit": 20,
    "scenarios": [
      {
        "name": "dialog",
        "route": "/",
        "focus": "#open",
        "visible": "#help",
        "dismiss": "Escape",
        "restoredFocus": "#open"
      }
    ]
  },
  "output": { "directory": ".ui-quality", "formats": ["json", "markdown"] },
  "mode": "report-only"
}
```

| Field                          | Behavior and defaults                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `baseUrl`, `authorizedOrigins` | Exact HTTP(S) origins without credentials. The base origin defaults to `http://localhost:4321`. Supply an explicit allowlist for additional top-level origins used during audits.                                                                                                                                                                                     |
| `routes`                       | Origin-relative routes. Defaults to `/`. Target query and fragment values are removed from reported URLs. Avoid secrets in config, paths, or route data.                                                                                                                                                                                                              |
| `viewports`, `themes`          | Visual and axe use the full matrix. Defaults are 390×844 and 1440×900 with light media. Functional uses the first viewport and first theme without an application adapter, or default light media.                                                                                                                                                                    |
| `themes[].application`         | Optional `click` selector or `localStorage` object with `key` and `value`. Activation requires `--allow-interactions`. A required `verify` object specifies a selector, a data/ARIA attribute `name`, and expected `value`. A verification-only adapter records an existing state. Storage is scoped to the original authorized page origin and a disposable context. |
| `timeoutMs`, `readySelector`   | Default browser check deadline of 15 seconds. Set the optional selector to a visible app-ready state. Checks wait for DOM content, fonts, and eager images within the deadline.                                                                                                                                                                                       |
| `visual.screenshots`           | `both` by default. Also accepts `viewport` and `full-page`.                                                                                                                                                                                                                                                                                                           |
| `accessibility`                | `rules` filters to specified axe rule IDs. `exclude` lists selectors. Defaults to axe rules and no exclusions. `keyboardSteps` defaults to 8. Use 0 to skip Tab tracing.                                                                                                                                                                                              |
| `functional`                   | Defaults to 20 links checked with HEAD per route. `ignoreRequestIncludes` and `ignoreConsoleIncludes` explicitly suppress matching observations, which remain in the evidence. Scenarios focus a selector, press Enter or Space, verify visible content, and optionally dismiss with Escape and verify focus restoration.                                             |
| `performance`                  | Defaults to one mobile run per route and 90 seconds per attempt. Configure `runs` and `formFactors` independently of Playwright viewports and themes. Budgets default to score ≥90, LCP ≤2500 ms, CLS ≤0.1, TBT ≤200 ms. Use a production preview.                                                                                                                    |
| `server`                       | Optional `build` and required `start`, each with `executable` and `args`. `cwd` defaults to the consuming project. `readinessUrl` defaults to the base URL and must be on an authorized origin. Startup requires 2xx. `requiredEnv` lists required variable names. The default startup and build deadline is 60 seconds each.                                         |
| `codeQuality.commands`         | Explicit executable and argument arrays. Use `node` plus a script path for portability, or use a native executable for that OS. Configure output through your own project tools if needed.                                                                                                                                                                            |
| `output`                       | A relative directory beneath the project root. Defaults to `.ui-quality` with both JSON and Markdown. Reading a run with `report` requires JSON.                                                                                                                                                                                                                      |

The process launcher uses executable and argument arrays. It recognizes `node` as the current runtime. On Windows, use a real executable or a Node script instead of a `.cmd` shim. Commands inherit the invoking environment. Paths and arguments can execute arbitrary local code, so opt in only after reviewing trusted configuration and any invoked scripts. For Vite or Astro, a project can use a local script or the installed framework entry point to run a build followed by production preview.

Application-specific theme verification is based on the configured DOM evidence. Media verification uses browser queries. Forced colors and reduced motion emulation are independently recorded. The [portfolio example](../examples/portfolio/README.md) shows the application storage adapter.
