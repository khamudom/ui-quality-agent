import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import type { Result as LighthouseResult } from 'lighthouse';
import type { AuditConfig } from '../config/schema.js';
import { performanceKeys } from '../config/schema.js';
import { restrictNavigation } from '../core/browser.js';
import type { AuditContext, Auditor } from '../core/contracts.js';
import { abortable, deadline, runOwned } from '../core/process.js';
import { allowedUrl, errorInfo, safeText } from '../core/urls.js';
import type { Evidence, Measurements } from '../reporting/schema.js';
import { finding } from './finding.js';

export function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (!sorted.length) return null;
  return sorted.length % 2
    ? sorted[mid]!
    : (sorted[mid]! + sorted[mid - 1]!) / 2;
}

export function budgets(
  metrics: Measurements,
  config: AuditConfig['performance'],
) {
  return [
    ['score', 'minimum', config.minimumScore],
    ['lcpMs', 'maximum', config.maxLcpMs],
    ['cls', 'maximum', config.maxCls],
    ['tbtMs', 'maximum', config.maxTbtMs],
  ].map(([key, direction, budget]) => {
    const value = metrics[key as keyof Measurements];
    return {
      key: key as string,
      budget: budget as number,
      value,
      direction,
      exceeded:
        value != null &&
        (direction === 'minimum'
          ? value < Number(budget)
          : value > Number(budget)),
    };
  });
}

function extract(result: LighthouseResult): Measurements {
  const score = (category: string) => {
    const value = result.categories[category]?.score;
    return value == null ? null : value * 100;
  };
  const metric = (audit: string) => result.audits[audit]?.numericValue ?? null;
  return {
    score: score('performance'),
    lcpMs: metric('largest-contentful-paint'),
    cls: metric('cumulative-layout-shift'),
    tbtMs: metric('total-blocking-time'),
    fcpMs: metric('first-contentful-paint'),
    speedIndexMs: metric('speed-index'),
    accessibility: score('accessibility'),
    bestPractices: score('best-practices'),
    seo: score('seo'),
  };
}

async function runLighthouse(
  context: AuditContext,
  url: string,
  factor: string,
  path: string,
) {
  const signal = deadline(context.signal, context.config.performance.timeoutMs);
  const temp = await mkdtemp(join(tmpdir(), 'ui-quality-lighthouse-'));
  try {
    // Chromium assigns a loopback debugging port and writes it into its private profile.
    const launching = chromium.launchPersistentContext(join(temp, 'profile'), {
      channel: 'chromium',
      args: ['--remote-debugging-port=0'],
      serviceWorkers: 'block',
      timeout: context.config.performance.timeoutMs,
    });
    const browser = await abortable(launching, signal).catch(
      async (error: unknown) => {
        const lateBrowser = await launching.catch(() => undefined);
        await lateBrowser?.close();
        throw error;
      },
    );
    try {
      await restrictNavigation(browser, context.origins);
      const port = (
        await readFile(join(temp, 'profile', 'DevToolsActivePort'), 'utf8')
      ).split(/\r?\n/)[0]!;
      if (!/^\d+$/.test(port))
        throw new Error('Chromium did not provide a debugging port');
      const raw = join(temp, 'lhr.json');
      const worker = fileURLToPath(
        new URL('./lighthouse-worker.js', import.meta.url),
      );
      const code = await runOwned(
        { executable: 'node', args: [worker, url, port, factor, raw] },
        context.root,
        signal,
      );
      if (code !== 0)
        throw new Error('Lighthouse worker exited with code ' + code);
      const lhr = JSON.parse(await readFile(raw, 'utf8')) as LighthouseResult;
      const filtered = JSON.stringify(lhr, (key, value: unknown) => {
        if (
          /^(cookies?|headers|requestHeaders|responseHeaders|networkRequestHeaders|extraHeaders|authorization|password)$/i.test(
            key,
          )
        )
          return undefined;
        return typeof value === 'string' && !value.startsWith('data:image/')
          ? safeText(value)
          : value;
      });
      const evidence = await context.evidence.json(
        path,
        'lighthouse-result',
        JSON.parse(filtered),
      );
      if (lhr.runtimeError)
        return {
          evidence,
          error: errorInfo(new Error(lhr.runtimeError.message)),
        };
      if (!allowedUrl(lhr.finalDisplayedUrl, context.origins))
        return {
          evidence,
          error: errorInfo(
            new Error('Lighthouse finished outside authorized origins'),
          ),
        };
      return { evidence, measurements: extract(lhr) };
    } finally {
      await browser.close();
    }
  } finally {
    await rm(temp, { recursive: true, force: true, maxRetries: 3 });
  }
}

export const performance: Auditor = {
  id: 'performance',
  plan(context) {
    return context.config.routes.flatMap((route, index) =>
      context.config.performance.formFactors.map((formFactor) => ({
        route,
        label: formFactor,
        async execute() {
          const config = context.config.performance;
          const evidence: Evidence[] = [];
          const results: Measurements[] = [];
          const failures: string[] = [];
          for (
            let run = 1;
            run <= config.runs && !context.signal.aborted;
            run++
          ) {
            try {
              const result = await runLighthouse(
                context,
                new URL(route, context.config.baseUrl).href,
                formFactor,
                'lighthouse/r' +
                  (index + 1) +
                  '-' +
                  formFactor +
                  '-' +
                  run +
                  '.json',
              );
              evidence.push(result.evidence);
              if (result.measurements) results.push(result.measurements);
              if (result.error)
                failures.push('Run ' + run + ': ' + result.error.message);
            } catch (error) {
              failures.push('Run ' + run + ': ' + errorInfo(error).message);
            }
          }
          const measurements: Measurements = Object.fromEntries(
            performanceKeys.map((key) => [
              key,
              median(
                results.flatMap((result) =>
                  result[key] == null ? [] : [result[key]],
                ),
              ),
            ]),
          );
          const findings = budgets(measurements, config).flatMap(
            ({ key, budget, value, direction, exceeded }) => {
              const fields = { route, formFactor, evidence };
              if (value == null)
                return [
                  finding(
                    'performance',
                    'r' + (index + 1) + '-' + formFactor + '-' + key,
                    'Lighthouse',
                    'Budget metric unavailable',
                    key,
                    {
                      ...fields,
                      severity: 'informational',
                      confidence: 'heuristic',
                    },
                  ),
                ];
              if (!exceeded) return [];
              return [
                finding(
                  'performance',
                  'r' + (index + 1) + '-' + formFactor + '-' + key,
                  'Lighthouse',
                  'Performance budget exceeded',
                  key +
                    ' median ' +
                    value +
                    ' violated ' +
                    direction +
                    ' ' +
                    budget +
                    '.',
                  {
                    ...fields,
                    verification:
                      'Re-run the same Lighthouse profile against a production build.',
                  },
                ),
              ];
            },
          );
          const detail =
            results.length +
            '/' +
            config.runs +
            ' Lighthouse lab runs completed.';
          return {
            evidence,
            findings,
            measurements,
            formFactor,
            detail,
            ...(results.length !== config.runs && {
              status: 'execution-error' as const,
              error: {
                name: 'LighthouseError',
                message: failures.join(' | ') || 'Run interrupted',
              },
            }),
          };
        },
      })),
    );
  },
};
