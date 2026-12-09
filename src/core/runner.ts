import { release } from 'node:os';
import { createRequire } from 'node:module';
import type { Browser } from 'playwright';
import { accessibility } from '../auditors/accessibility.js';
import { codeQuality } from '../auditors/code-quality.js';
import { functional } from '../auditors/functional.js';
import { performance } from '../auditors/performance.js';
import { visual } from '../auditors/visual.js';
import { auditorIds, type AuditConfig } from '../config/schema.js';
import {
  manualMarkdown,
  screenReaderChecks,
  writeReports,
} from '../reporting/reports.js';
import {
  resultSchema,
  type AuditResult,
  type AuditStatus,
} from '../reporting/schema.js';
import { launchChromium } from './browser.js';
import type { AuditContext, Auditor } from './contracts.js';
import { EvidenceStore } from './evidence.js';
import { deadline } from './process.js';
import { probe, startServer } from './server.js';
import { errorInfo, safeUrl, targetOrigins } from './urls.js';

const builtInAuditors = [
  visual,
  accessibility,
  functional,
  performance,
  codeQuality,
];
const require = createRequire(import.meta.url);
const toolManifest = require('../../package.json') as {
  version: string;
  dependencies: Record<string, string>;
};
export const version = toolManifest.version;
export const supportedNode = () =>
  Number(process.versions.node.split('.')[0]) === 24;

export function outcome(
  results: AuditResult[],
  errors: string[],
  interrupted?: 130 | 143,
): { status: AuditStatus; exitCode: 0 | 1 | 2 | 130 | 143 } {
  if (
    interrupted ||
    errors.length ||
    results.some((result) => result.status === 'execution-error')
  ) {
    return { status: 'execution-error', exitCode: interrupted ?? 2 };
  }
  for (const status of [
    'failed',
    'warning',
    'manual-verification',
    'passed',
    'skipped',
    'not-run',
  ] as const) {
    if (results.some((result) => result.status === status))
      return { status, exitCode: status === 'failed' ? 1 : 0 };
  }
  return { status: 'not-run', exitCode: 0 };
}

interface Options {
  root: string;
  config: AuditConfig;
  allowCommands?: boolean;
  allowInteractions?: boolean;
  signal?: AbortSignal;
  progress?: (message: string) => void;
  auditors?: Auditor[];
  launchBrowser?: typeof launchChromium;
}

export async function runAudit(options: Options) {
  const { root, config, progress = () => {} } = options;
  const started = Date.now();
  const signal = options.signal ?? new AbortController().signal;
  const evidence = await EvidenceStore.create(root, config.output.directory);
  const results: AuditResult[] = [];
  const setupErrors: string[] = [];
  const origins = targetOrigins(config);
  let cleanupServer: (() => Promise<void>) | undefined;
  let browser: Promise<Browser> | undefined;
  let browserVersion: string | undefined;
  const context: AuditContext = {
    root,
    config,
    signal,
    evidence,
    origins,
    allowCommands: !!options.allowCommands,
    allowInteractions: !!options.allowInteractions,
    browser: () =>
      (browser ??= (options.launchBrowser ?? launchChromium)(
        config.timeoutMs,
      ).then((instance) => {
        browserVersion = instance.version();
        return instance;
      })),
  };
  let ready = true;
  try {
    if (auditorIds.some((id) => id !== 'codeQuality' && config.audits[id])) {
      if (config.server && !options.allowCommands)
        throw new Error(
          'Managed application startup requires --allow-commands, or run the app separately and supply --url.',
        );
      if (config.server)
        cleanupServer = await startServer(root, config, signal);
      const status = await probe(
        new URL(config.routes[0]!, config.baseUrl).href,
        deadline(signal, config.timeoutMs),
      );
      if (status < 100) throw new Error('Target returned no HTTP status');
    }
  } catch (error) {
    ready = false;
    setupErrors.push('Application readiness: ' + errorInfo(error).message);
  }

  const auditors = options.auditors ?? builtInAuditors;
  try {
    for (const auditor of auditors) {
      const base = {
        auditor: auditor.id,
        evidence: [],
        findings: [],
        durationMs: 0,
      };
      if (!config.audits[auditor.id]) {
        results.push({
          ...base,
          status: 'skipped',
          detail: 'Auditor disabled or excluded by selection.',
        });
        continue;
      }
      if ((!ready && auditor.id !== 'codeQuality') || signal.aborted) {
        results.push({
          ...base,
          status: 'not-run',
          detail: signal.aborted
            ? 'Run interrupted.'
            : 'Application readiness failed.',
        });
        continue;
      }
      let checks;
      try {
        checks = auditor.plan(context);
      } catch (error) {
        results.push({
          ...base,
          status: 'execution-error',
          error: errorInfo(error),
        });
        continue;
      }
      for (const check of checks) {
        const route = check.route && safeUrl(check.route);
        if (signal.aborted) {
          results.push({
            ...base,
            route,
            label: check.label,
            status: 'not-run',
            detail: 'Run interrupted.',
          });
          continue;
        }
        const start = Date.now();
        progress(
          auditor.id + ' ' + [route, check.label].filter(Boolean).join(' '),
        );
        try {
          const result = await check.execute();
          const status =
            result.status ??
            (result.findings.some(
              (finding) =>
                finding.confidence === 'observed' &&
                finding.severity !== 'informational',
            )
              ? 'failed'
              : result.findings.length
                ? 'warning'
                : 'passed');
          results.push(
            resultSchema.parse({
              ...result,
              auditor: auditor.id,
              route,
              label: check.label,
              durationMs: Date.now() - start,
              status,
              findings: result.findings.map((finding) => ({
                ...finding,
                route: finding.route && safeUrl(finding.route),
              })),
            }),
          );
        } catch (error) {
          results.push({
            ...base,
            route,
            label: check.label,
            durationMs: Date.now() - start,
            status: 'execution-error',
            error: errorInfo(error),
          });
        }
      }
    }
  } finally {
    if (browser) {
      await browser
        .then(
          (instance) => instance.close(),
          () => {},
        )
        .catch((error: unknown) => {
          setupErrors.push('Browser cleanup: ' + errorInfo(error).message);
        });
    }
    await cleanupServer?.().catch((error: unknown) =>
      setupErrors.push('Server cleanup: ' + errorInfo(error).message),
    );
  }

  const artifacts = [
    await evidence.write(
      'manual-verification.md',
      'manual-verification',
      manualMarkdown(),
    ),
  ];
  if (config.audits.visual) {
    artifacts.push(
      await evidence.json('visual-review.json', 'visual-review-manifest', {
        status: 'not-run',
        instructions: [
          'Inspect each screenshot at its recorded viewport and theme. Cite the file and affected UI when describing a concern.',
          'Evaluate hierarchy, alignment, spacing, typography, consistency, responsiveness, affordances, and usability. Use the browser observations to corroborate claims.',
        ],
        captures: results
          .filter(
            (result) => result.auditor === 'visual' && result.evidence.length,
          )
          .map(({ route, viewport, theme, evidence }) => ({
            route,
            viewport,
            theme,
            evidence,
          })),
      }),
    );
  }
  const { server, codeQuality: commands, baseUrl, ...reported } = config;
  const configuration = {
    ...reported,
    routes: config.routes.map(safeUrl),
    themes: config.themes.map(({ application, ...media }) => ({
      ...media,
      applicationConfigured: !!application,
    })),
    functional: {
      ...config.functional,
      scenarios: config.functional.scenarios.map((scenario) => ({
        ...scenario,
        route: safeUrl(scenario.route),
      })),
    },
    managedServer: !!server,
    codeQualityCommands: commands.commands.length,
  };
  const report = await writeReports(evidence, {
    ...outcome(
      results,
      setupErrors,
      signal.aborted ? (signal.reason === 'SIGTERM' ? 143 : 130) : undefined,
    ),
    schemaVersion: 1,
    runId: evidence.runId,
    startedAt: new Date(started).toISOString(),
    durationMs: Date.now() - started,
    project: config.project,
    target: new URL(baseUrl).origin,
    environment: {
      node: process.version,
      os: process.platform + ' ' + release(),
      architecture: process.arch,
      tools: {
        ...toolManifest.dependencies,
        'ui-quality-agent': version,
        ...(browserVersion && { chromium: browserVersion }),
      },
    },
    configuration,
    results,
    setupErrors,
    evidence: artifacts,
    manual: { status: 'manual-verification', checks: screenReaderChecks },
    visualReview: 'not-run',
    architectureReview: 'not-run',
  });
  return { report, directory: evidence.directory };
}
