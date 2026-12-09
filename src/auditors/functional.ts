import { withPage } from '../core/browser.js';
import type { Auditor } from '../core/contracts.js';
import { allowedUrl, safeUrl } from '../core/urls.js';
import { finding } from './finding.js';

export const functional: Auditor = {
  id: 'functional',
  plan(context) {
    const config = context.config.functional;
    const viewport = context.config.viewports[0]!;
    const theme =
      context.config.themes.find((theme) => !theme.application) ??
      ({
        name: 'default',
        colorScheme: 'light',
        forcedColors: 'none',
        reducedMotion: 'no-preference',
      } as const);
    return context.config.routes.flatMap((route, index) => {
      const key = 'r' + (index + 1);
      return [
        {
          route,
          label: key,
          execute: () =>
            withPage(
              context,
              route,
              viewport,
              theme,
              async (page, observations, verified, status) => {
                const expected = new URL(route, context.config.baseUrl);
                const finalUrl = new URL(page.url());
                const redirected =
                  expected.origin + expected.pathname + expected.search !==
                  finalUrl.origin + finalUrl.pathname + finalUrl.search;
                const links: {
                  url: string;
                  status?: number;
                  error?: string;
                }[] = [];
                const originalLinks =
                  status !== undefined && status < 400
                    ? await page
                        .locator('a[href]')
                        .evaluateAll((anchors) =>
                          anchors.map(
                            (anchor) => (anchor as HTMLAnchorElement).href,
                          ),
                        )
                    : [];
                const internal = [
                  ...new Set(originalLinks.map((url) => url.split('#')[0]!)),
                ].filter(
                  (url) =>
                    allowedUrl(url, new Set([expected.origin])) &&
                    !new URL(url).search &&
                    url !== finalUrl.href,
                );
                for (const url of internal.slice(0, config.linkLimit)) {
                  try {
                    const response = await page.request.head(url, {
                      timeout: context.config.timeoutMs,
                      maxRedirects: 0,
                    });
                    links.push({
                      url: safeUrl(url),
                      status: response.status(),
                    });
                    await response.dispose();
                  } catch {
                    links.push({
                      url: safeUrl(url),
                      error: 'HEAD request failed',
                    });
                  }
                }
                const log = await context.evidence.json(
                  'logs/' + key + '-functional.json',
                  'functional-observations',
                  {
                    route: safeUrl(expected.href),
                    status,
                    finalUrl: safeUrl(finalUrl.href),
                    redirected,
                    observations,
                    links,
                    eligibleLinks: internal.length,
                    exclusions: {
                      requests: config.ignoreRequestIncludes,
                      console: config.ignoreConsoleIncludes,
                    },
                  },
                );
                const fields = {
                  route,
                  viewport,
                  theme: verified,
                  evidence: [log],
                };
                const findings = [];
                if (status === undefined || status >= 400)
                  findings.push(
                    finding(
                      'functional',
                      key + '-navigation',
                      'Playwright',
                      'Route failed to load',
                      'Navigation returned ' + (status ?? 'no response'),
                      { ...fields, severity: 'high' },
                    ),
                  );
                if (redirected)
                  findings.push(
                    finding(
                      'functional',
                      key + '-redirect',
                      'Playwright',
                      'Route redirected',
                      'Final URL: ' + safeUrl(finalUrl.href),
                      { ...fields, confidence: 'heuristic', severity: 'low' },
                    ),
                  );
                observations
                  .filter(
                    (observation) =>
                      !observation.ignored &&
                      observation.detail !== 'net::ERR_ABORTED',
                  )
                  .forEach((observation, number) => {
                    findings.push(
                      finding(
                        'functional',
                        key + '-observation-' + number,
                        'Playwright',
                        {
                          exception: 'Unhandled JavaScript error',
                          console: 'Browser console error',
                          request: 'Resource request failed',
                          http: 'Resource HTTP error',
                        }[observation.type],
                        [observation.detail, observation.url]
                          .filter(Boolean)
                          .join(' '),
                        {
                          ...fields,
                          ...(observation.type === 'console' && {
                            severity: 'low',
                            confidence: 'heuristic' as const,
                          }),
                        },
                      ),
                    );
                  });
                for (const [number, link] of links.entries()) {
                  if ((link.status ?? 0) < 400 && !link.error) continue;
                  const uncertain =
                    !!link.error || [405, 501].includes(link.status ?? 0);
                  findings.push(
                    finding(
                      'functional',
                      key + '-link-' + number,
                      'HTTP HEAD',
                      uncertain
                        ? 'Internal link needs verification'
                        : 'Broken internal link',
                      link.url + ' returned ' + (link.status ?? link.error),
                      {
                        ...fields,
                        confidence: uncertain ? 'heuristic' : 'observed',
                        severity: uncertain ? 'low' : 'medium',
                      },
                    ),
                  );
                }
                return {
                  evidence: [log],
                  findings,
                  viewport,
                  ...(status && status < 400 && { theme: verified }),
                };
              },
            ),
        },
        ...config.scenarios
          .filter((scenario) => scenario.route === route)
          .map((scenario) => ({
            route,
            label: scenario.name,
            async execute() {
              if (!context.allowInteractions)
                return {
                  findings: [],
                  evidence: [],
                  status: 'skipped' as const,
                  detail: 'Scenario requires --allow-interactions.',
                };
              return withPage(
                context,
                route,
                viewport,
                theme,
                async (page, _observations, verified) => {
                  const { focus, activate, visible, dismiss, restoredFocus } =
                    scenario;
                  const checks: { step: string; passed: boolean }[] = [];
                  async function check(
                    step: string,
                    action: () => Promise<void | boolean>,
                  ) {
                    try {
                      checks.push({ step, passed: (await action()) !== false });
                    } catch {
                      checks.push({ step, passed: false });
                    }
                    return checks.at(-1)?.passed;
                  }
                  const timeout = Math.min(
                    2000,
                    Math.max(1, Math.floor(context.config.timeoutMs / 6)),
                  );
                  const focused = await check(
                    'Focus configured control',
                    async () => {
                      await page.locator(focus).focus({ timeout });
                      return page
                        .locator(focus)
                        .evaluate((element) => element.matches(':focus'));
                    },
                  );
                  if (focused) {
                    await check('Activate using ' + activate, () =>
                      page.keyboard.press(activate),
                    );
                    await check('Wait for expected content', () =>
                      page.locator(visible).waitFor({ timeout }),
                    );
                    if (dismiss) {
                      await check('Dismiss using Escape', async () => {
                        await page.keyboard.press(dismiss);
                        await page
                          .locator(visible)
                          .waitFor({ state: 'hidden', timeout });
                      });
                    }
                    if (restoredFocus)
                      await check('Restore focus', () =>
                        page
                          .locator(restoredFocus)
                          .evaluate(
                            (element) => element.matches(':focus'),
                            undefined,
                            { timeout },
                          ),
                      );
                  }
                  const log = await context.evidence.json(
                    'logs/' + key + '-scenario-' + scenario.name + '.json',
                    'keyboard-scenario',
                    { checks },
                  );
                  const failed = checks.filter((entry) => !entry.passed);
                  return {
                    evidence: [log],
                    viewport,
                    theme: verified,
                    findings: failed.map(({ step }, number) =>
                      finding(
                        'functional',
                        key + '-' + scenario.name + '-' + number,
                        'Playwright',
                        'Keyboard scenario failed',
                        step,
                        { route, viewport, theme: verified, evidence: [log] },
                      ),
                    ),
                  };
                },
              );
            },
          })),
      ];
    });
  },
};
