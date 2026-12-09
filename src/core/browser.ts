import { chromium, type BrowserContext, type Page } from 'playwright';
import type { Theme, Viewport } from '../config/schema.js';
import type { VerifiedTheme } from '../reporting/schema.js';
import type { AuditContext } from './contracts.js';
import { abortable, deadline } from './process.js';
import { allowedUrl, safeText, safeUrl } from './urls.js';

export interface Observation {
  type: 'exception' | 'console' | 'request' | 'http';
  detail: string;
  url?: string;
  ignored: boolean;
}

export function launchChromium(timeout: number) {
  return chromium.launch({ timeout, channel: 'chromium' });
}

export async function restrictNavigation(
  context: BrowserContext,
  origins: ReadonlySet<string>,
) {
  await context.route('**/*', async (route) => {
    const request = route.request();
    if (request.isNavigationRequest() && !allowedUrl(request.url(), origins)) {
      const topLevel = (() => {
        try {
          return !request.frame().parentFrame();
        } catch {
          return true;
        }
      })();
      if (topLevel) return route.abort('blockedbyclient');
    }
    await route.continue();
  });
}

export async function withPage<T>(
  context: AuditContext,
  path: string,
  viewport: Viewport,
  theme: Theme,
  run: (
    page: Page,
    observations: Observation[],
    verified: VerifiedTheme,
    responseStatus: number | undefined,
  ) => Promise<T>,
) {
  const signal = deadline(context.signal, context.config.timeoutMs);
  const browser = await abortable(context.browser(), signal);
  const pending = browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    serviceWorkers: 'block',
    colorScheme: theme.colorScheme,
    forcedColors: theme.forcedColors,
    reducedMotion: theme.reducedMotion,
  });
  let session: BrowserContext;
  try {
    session = await abortable(pending, signal);
  } catch (error) {
    void pending.then((lateContext) => lateContext.close()).catch(() => {});
    throw error;
  }
  try {
    return await abortable(
      (async () => {
        await restrictNavigation(session, context.origins);
        const { application, ...media } = theme;
        const url = new URL(path, context.config.baseUrl);
        const storage = application?.localStorage;
        if (application?.click || storage) {
          if (!context.allowInteractions)
            throw new Error('Theme activation requires --allow-interactions');
        }
        if (storage) {
          await session.addInitScript(
            ({ origin, key, value }) => {
              if (window === window.top && location.origin === origin)
                localStorage.setItem(key, value);
            },
            { origin: url.origin, ...storage },
          );
        }
        const page = await session.newPage();
        page.setDefaultTimeout(context.config.timeoutMs);
        const observations: Observation[] = [];
        function record(
          type: Observation['type'],
          detail: string,
          url?: string,
        ) {
          if (observations.length >= 500) return;
          const exclusions =
            type === 'console'
              ? context.config.functional.ignoreConsoleIncludes
              : type === 'request' || type === 'http'
                ? context.config.functional.ignoreRequestIncludes
                : [];
          observations.push({
            type,
            detail: safeText(detail),
            url: url && safeUrl(url),
            ignored: exclusions.some((term) => (url ?? detail).includes(term)),
          });
        }
        page.on('pageerror', (error) => record('exception', error.message));
        page.on('console', (message) => {
          if (message.type() === 'error') record('console', message.text());
        });
        page.on('requestfailed', (request) =>
          record(
            'request',
            request.failure()?.errorText ?? 'Request failed',
            request.url(),
          ),
        );
        page.on('response', (response) => {
          if (
            response.status() >= 400 &&
            !response.request().isNavigationRequest()
          ) {
            record('http', 'HTTP ' + response.status(), response.url());
          }
        });
        if (!allowedUrl(url.href, context.origins))
          throw new Error('Route is outside the authorized origins');
        const response = await page.goto(url.href, {
          waitUntil: 'domcontentloaded',
        });
        if (!allowedUrl(page.url(), context.origins))
          throw new Error('Navigation ended outside the authorized origins');
        const failed = (response?.status() ?? 0) >= 400;
        if (failed)
          return run(
            page,
            observations,
            {
              name: theme.name,
              colorScheme: theme.colorScheme,
              reducedMotion: theme.reducedMotion,
              forcedColors: theme.forcedColors,
              applicationVerified: false,
            },
            response?.status(),
          );
        if (context.config.readySelector)
          await page.locator(context.config.readySelector).waitFor();
        await page.evaluate(async () => {
          await document.fonts.ready;
          await Promise.all(
            [...document.images]
              .filter((image) => image.loading !== 'lazy')
              .map((image) => image.decode().catch(() => {})),
          );
        });
        const emulated = await page.evaluate(
          (settings) =>
            matchMedia('(prefers-color-scheme: ' + settings.colorScheme + ')')
              .matches &&
            matchMedia('(forced-colors: ' + settings.forcedColors + ')')
              .matches &&
            matchMedia(
              '(prefers-reduced-motion: ' + settings.reducedMotion + ')',
            ).matches,
          media,
        );
        if (!emulated)
          throw new Error('Browser media settings could not be verified');
        if (application) {
          if (application.click) await page.locator(application.click).click();
          const { selector, name, value } = application.verify;
          await page.waitForFunction(
            ({ selector, name, value }) =>
              document.querySelector(selector)?.getAttribute(name) === value,
            { selector, name, value },
            { timeout: context.config.timeoutMs },
          );
          if (!allowedUrl(page.url(), context.origins))
            throw new Error(
              'Theme activation changed to an unauthorized origin',
            );
        }
        return run(
          page,
          observations,
          { ...media, applicationVerified: !!application },
          response?.status(),
        );
      })(),
      signal,
    );
  } finally {
    await session.close();
  }
}

export function browserMatrix(config: AuditContext['config']) {
  return config.routes.flatMap((route, index) =>
    config.viewports.flatMap((viewport) =>
      config.themes.map((theme) => ({
        route,
        viewport,
        theme,
        key: 'r' + (index + 1) + '-' + viewport.name + '-' + theme.name,
      })),
    ),
  );
}

export function requireRendered(status: number | undefined) {
  if (status === undefined || status >= 400)
    throw new Error(
      'Unable to audit the rendered route. Navigation returned ' +
        (status ?? 'no response'),
    );
}
