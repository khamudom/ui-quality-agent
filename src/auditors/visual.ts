import { browserMatrix, requireRendered, withPage } from '../core/browser.js';
import type { Auditor } from '../core/contracts.js';
import { finding } from './finding.js';

export const visual: Auditor = {
  id: 'visual',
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
            async (page, observations, verified, status) => {
              requireRendered(status);
              const evidence = [];
              const mode = context.config.visual.screenshots;
              for (const capture of mode === 'both'
                ? ['viewport', 'full-page']
                : [mode]) {
                const png = await page.screenshot({
                  fullPage: capture === 'full-page',
                  animations: 'disabled',
                  caret: 'hide',
                });
                evidence.push(
                  await context.evidence.write(
                    'screenshots/' + key + '-' + capture + '.png',
                    capture,
                    png,
                  ),
                );
              }
              const dimensions = await page.evaluate(() => ({
                viewportWidth: document.documentElement.clientWidth,
                documentWidth: document.documentElement.scrollWidth,
                documentHeight: document.documentElement.scrollHeight,
                failedImages: [...document.images].filter(
                  (image) =>
                    image.currentSrc &&
                    image.complete &&
                    image.naturalWidth === 0,
                ).length,
                outside: [...document.querySelectorAll('body *')].filter(
                  (element) => {
                    const rect = element.getBoundingClientRect();
                    return (
                      rect.width &&
                      (rect.left < -1 ||
                        rect.right > document.documentElement.clientWidth + 1)
                    );
                  },
                ).length,
              }));
              const log = await context.evidence.json(
                'screenshots/' + key + '.json',
                'visual-observations',
                {
                  route,
                  viewport,
                  theme: verified,
                  dimensions,
                  observations,
                  screenshots: evidence,
                },
              );
              evidence.push(log);
              const fields = { route, viewport, theme: verified, evidence };
              const findings = [];
              if (dimensions.documentWidth > dimensions.viewportWidth + 1) {
                findings.push(
                  finding(
                    'visual',
                    key + '-overflow',
                    'Playwright',
                    'Horizontal page overflow',
                    dimensions.documentWidth +
                      ' CSS px document at ' +
                      dimensions.viewportWidth +
                      ' CSS px viewport width.',
                    {
                      ...fields,
                      confidence: 'heuristic',
                      severity: 'low',
                      verification:
                        'Review whether horizontal scrolling is intended at this width.',
                    },
                  ),
                );
              }
              if (dimensions.failedImages) {
                findings.push(
                  finding(
                    'visual',
                    key + '-images',
                    'Playwright',
                    'Image failed to load',
                    dimensions.failedImages +
                      ' rendered image elements have an empty intrinsic width after loading.',
                    fields,
                  ),
                );
              }
              return { evidence, findings, viewport, theme: verified };
            },
          ),
      }),
    );
  },
};
