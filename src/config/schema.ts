import { z } from 'zod';

export const auditorIds = [
  'visual',
  'accessibility',
  'performance',
  'functional',
  'codeQuality',
] as const;
export const auditorId = z.enum(auditorIds);
export const browserAudits = [
  'visual',
  'accessibility',
  'functional',
  'performance',
] as const;
export const duration = z.number().int().min(1).max(600_000);
const name = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,49}$/);
export const httpUrl = z.url({ protocol: /^https?$/ }).refine((value) => {
  const url = new URL(value);
  return !url.username && !url.password;
}, 'URLs must not include credentials');
export const routeSchema = z
  .string()
  .regex(/^\/(?!\/)[^\\\s]*$/)
  .refine(
    (value) =>
      !Array.from(value).some(
        (character) =>
          character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
      ),
    'Route contains a control character',
  );
export const relativePath = z
  .string()
  .min(1)
  .refine((value) => {
    return value
      .split('/')
      .every(
        (part) =>
          /^[\w.@ -]+$/.test(part) &&
          !['.', '..', '.git', 'node_modules'].includes(part.toLowerCase()) &&
          !/^[ .]|[ .]$/.test(part.replace(/^\.(?=\w)/, '')) &&
          !/^(con|aux|nul|prn|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part),
      );
  }, 'Use a safe relative path with forward slashes');
const selector = z.string().min(1);
const attribute = z
  .object({
    selector,
    name: z.string().regex(/^(data-|aria-)[\w-]+$/),
    value: z.string(),
  })
  .strict();
export const mediaSchema = z
  .object({
    colorScheme: z.enum(['light', 'dark']).default('light'),
    forcedColors: z.enum(['active', 'none']).default('none'),
    reducedMotion: z.enum(['reduce', 'no-preference']).default('no-preference'),
  })
  .strict();
export const themeSchema = mediaSchema.extend({
  name,
  application: z
    .object({
      click: selector.optional(),
      localStorage: z
        .object({
          key: z.string().min(1).max(100),
          value: z.string().max(1000),
        })
        .strict()
        .optional(),
      verify: attribute,
    })
    .strict()
    .optional(),
});
export const viewportSchema = z
  .object({
    name,
    width: z.number().int().min(200).max(3840),
    height: z.number().int().min(200).max(3840),
  })
  .strict();
const command = z
  .object({
    executable: z.string().min(1),
    args: z.array(z.string()).default([]),
  })
  .strict();
const scenario = z
  .object({
    name,
    route: routeSchema,
    focus: selector,
    activate: z.enum(['Enter', 'Space']).default('Enter'),
    visible: selector,
    dismiss: z.literal('Escape').optional(),
    restoredFocus: selector.optional(),
  })
  .strict()
  .refine(
    (value) => !value.restoredFocus || !!value.dismiss,
    'Focus restoration requires dismissal',
  );
export const performanceKeys = [
  'score',
  'lcpMs',
  'cls',
  'tbtMs',
  'fcpMs',
  'speedIndexMs',
  'accessibility',
  'bestPractices',
  'seo',
] as const;
export const configSchema = z
  .object({
    schemaVersion: z.literal(1),
    project: z.string().trim().min(1).max(120).default('Frontend application'),
    baseUrl: httpUrl
      .refine((value) => {
        const url = new URL(value);
        return url.pathname === '/' && !url.search && !url.hash;
      }, 'baseUrl must be an HTTP(S) origin')
      .default('http://localhost:4321'),
    authorizedOrigins: z
      .array(
        httpUrl.refine(
          (value) => value === new URL(value).origin,
          'Use an exact origin with no path or trailing slash',
        ),
      )
      .default([]),
    routes: z.array(routeSchema).min(1).max(100).default(['/']),
    viewports: z
      .array(viewportSchema)
      .min(1)
      .max(12)
      .default([
        { name: 'mobile', width: 390, height: 844 },
        { name: 'desktop', width: 1440, height: 900 },
      ]),
    themes: z
      .array(themeSchema)
      .min(1)
      .max(12)
      .default([{ name: 'light', ...mediaSchema.parse({}) }]),
    audits: z
      .object({
        visual: z.boolean().default(true),
        accessibility: z.boolean().default(true),
        performance: z.boolean().default(true),
        functional: z.boolean().default(true),
        codeQuality: z.boolean().default(false),
      })
      .strict()
      .prefault({}),
    timeoutMs: duration.default(15_000),
    readySelector: selector.optional(),
    visual: z
      .object({
        screenshots: z.enum(['viewport', 'full-page', 'both']).default('both'),
      })
      .strict()
      .prefault({}),
    accessibility: z
      .object({
        rules: z.array(name).default([]),
        exclude: z.array(selector).default([]),
        keyboardSteps: z.number().int().min(0).max(50).default(8),
      })
      .strict()
      .prefault({}),
    functional: z
      .object({
        linkLimit: z.number().int().min(0).max(100).default(20),
        ignoreRequestIncludes: z.array(z.string().min(1)).default([]),
        ignoreConsoleIncludes: z.array(z.string().min(1)).default([]),
        scenarios: z.array(scenario).default([]),
      })
      .strict()
      .prefault({}),
    performance: z
      .object({
        runs: z.number().int().min(1).max(9).default(1),
        formFactors: z
          .array(z.enum(['mobile', 'desktop']))
          .min(1)
          .max(2)
          .default(['mobile']),
        timeoutMs: duration.default(90_000),
        minimumScore: z.number().min(0).max(100).default(90),
        maxLcpMs: z.number().nonnegative().default(2500),
        maxCls: z.number().nonnegative().default(0.1),
        maxTbtMs: z.number().nonnegative().default(200),
      })
      .strict()
      .prefault({}),
    server: z
      .object({
        build: command.optional(),
        start: command,
        cwd: z.union([z.literal('.'), relativePath]).default('.'),
        readinessUrl: httpUrl.optional(),
        startupTimeoutMs: duration.default(60_000),
        requiredEnv: z
          .array(z.string().regex(/^[A-Za-z_][A-Za-z_0-9]*$/))
          .default([]),
      })
      .strict()
      .optional(),
    codeQuality: z
      .object({ commands: z.array(command).default([]) })
      .strict()
      .prefault({}),
    output: z
      .object({
        directory: relativePath.default('.ui-quality'),
        formats: z
          .array(z.enum(['json', 'markdown']))
          .min(1)
          .max(2)
          .default(['json', 'markdown']),
      })
      .strict()
      .prefault({}),
    mode: z.literal('report-only').default('report-only'),
  })
  .strict()
  .superRefine((config, ctx) => {
    const fields = {
      routes: config.routes,
      viewports: config.viewports.map(({ name }) => name),
      themes: config.themes.map(({ name }) => name),
      'performance.formFactors': config.performance.formFactors,
      'functional.scenarios': config.functional.scenarios.map(
        ({ name }) => name,
      ),
      'output.formats': config.output.formats,
    };
    for (const [key, values] of Object.entries(fields)) {
      if (
        new Set(
          values.map((value) =>
            key === 'routes' ? value : value.toLowerCase(),
          ),
        ).size !== values.length
      ) {
        ctx.addIssue({
          code: 'custom',
          path: key.split('.'),
          message: 'Items must be unique',
        });
      }
    }
  });
export type AuditConfig = z.infer<typeof configSchema>;
export type AuditorId = z.infer<typeof auditorId>;
export type Viewport = z.infer<typeof viewportSchema>;
export type Theme = z.infer<typeof themeSchema>;
