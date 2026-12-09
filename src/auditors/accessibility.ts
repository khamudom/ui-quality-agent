import AxeBuilder from '@axe-core/playwright';
import type { Page } from 'playwright';
import { browserMatrix, requireRendered, withPage } from '../core/browser.js';
import type { Auditor } from '../core/contracts.js';
import type { Finding } from '../reporting/schema.js';
import { safeText } from '../core/urls.js';
import { finding } from './finding.js';

export const axeSeverity: Record<string, Finding['severity']> = {
  critical: 'high',
  serious: 'high',
  moderate: 'medium',
  minor: 'low',
};

async function keyboardTrace(page: Page, steps: number) {
  const trace = [];
  for (let step = 1; step <= steps; step++) {
    await page.keyboard.press('Tab');
    trace.push(
      await page.evaluate((step) => {
        let element = document.activeElement;
        while (element?.shadowRoot?.activeElement)
          element = element.shadowRoot.activeElement;
        if (!element) return { step };
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return {
          step,
          tag: element.tagName,
          id: element.id,
          role: element.getAttribute('role'),
          skipLinkCandidate:
            element.getAttribute('href')?.startsWith('#') ?? false,
          focusVisible: element.matches(':focus-visible'),
          outlineStyle: style.outlineStyle,
          hasBoxShadow: style.boxShadow !== 'none',
          inViewport: rect.bottom > 0 && rect.top < innerHeight,
        };
      }, step),
    );
  }
  return trace;
}

export const accessibility: Auditor = {
  id: 'accessibility',
  plan(context) {
    return browserMatrix(context.config).map(
      ({ route, viewport, theme, key }) => ({
        route,
        label: key,
        execute: () =>
          withPage(
            context,
            route,
            viewport,
            theme,
            async (page, _observations, verified, status) => {
              requireRendered(status);
              const config = context.config.accessibility;
              let builder = new AxeBuilder({ page });
              if (config.rules.length)
                builder = builder.withRules(config.rules);
              for (const selector of config.exclude)
                builder = builder.exclude(selector);
              const result = await builder.analyze();
              const projectRule = (
                rule: (typeof result.violations)[number],
              ) => ({
                id: rule.id,
                impact: rule.impact,
                description: rule.description,
                help: rule.help,
                helpUrl: rule.helpUrl,
                tags: rule.tags,
                nodes: rule.nodes.map(({ impact, target, failureSummary }) => ({
                  impact,
                  target,
                  failureSummary: failureSummary && safeText(failureSummary),
                })),
              });
              const axe = await context.evidence.json(
                'accessibility/' + key + '-axe.json',
                'axe',
                {
                  tool: result.testEngine,
                  rules: config.rules,
                  exclusions: config.exclude,
                  violations: result.violations.map(projectRule),
                  incomplete: result.incomplete.map(projectRule),
                  passedRuleIds: result.passes.map(({ id }) => id),
                  inapplicableRuleIds: result.inapplicable.map(({ id }) => id),
                },
              );
              const semantic = await context.evidence.write(
                'accessibility/' + key + '-aria.yaml',
                'aria-snapshot',
                await page.locator('body').ariaSnapshot(),
              );
              const trace = await keyboardTrace(page, config.keyboardSteps);
              const keyboard = await context.evidence.json(
                'accessibility/' + key + '-keyboard.json',
                'keyboard-trace',
                {
                  steps: trace,
                  status: config.keyboardSteps ? 'recorded' : 'not-run',
                },
              );
              const fields = {
                route,
                viewport,
                theme: verified,
                evidence: [axe],
              };
              const findings = result.violations.map((rule) =>
                finding(
                  'accessibility',
                  key + '-' + rule.id,
                  'axe-core',
                  rule.help,
                  rule.description +
                    ' Affected nodes: ' +
                    rule.nodes.length +
                    '.',
                  {
                    ...fields,
                    severity: axeSeverity[rule.impact ?? ''] ?? 'medium',
                    originalSeverity: rule.impact,
                    selectors: rule.nodes.map(({ target }) =>
                      JSON.stringify(target),
                    ),
                    standards: rule.tags,
                    remediation: rule.helpUrl,
                    verification:
                      'Re-run axe and verify affected interactions with assistive technology.',
                  },
                ),
              );
              if (result.incomplete.length) {
                findings.push(
                  finding(
                    'accessibility',
                    key + '-incomplete',
                    'axe-core',
                    'Rules require manual review',
                    result.incomplete.map(({ id }) => id).join(', '),
                    {
                      ...fields,
                      severity: 'informational',
                      confidence: 'heuristic',
                    },
                  ),
                );
              }
              return {
                findings,
                evidence: [axe, semantic, keyboard],
                viewport,
                theme: verified,
              };
            },
          ),
      }),
    );
  },
};
