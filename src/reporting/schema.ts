import { z } from 'zod';
import {
  auditorId,
  configSchema,
  performanceKeys,
  relativePath,
  themeSchema,
  viewportSchema,
} from '../config/schema.js';

export const status = z.enum([
  'passed',
  'failed',
  'warning',
  'skipped',
  'not-run',
  'manual-verification',
  'execution-error',
]);
export const severity = z.enum([
  'critical',
  'high',
  'medium',
  'low',
  'informational',
]);
export const evidenceSchema = z.object({
  kind: z.string(),
  path: relativePath,
});
const verifiedTheme = themeSchema
  .omit({ application: true })
  .extend({ applicationVerified: z.boolean() });
const coverage = z.object({
  viewport: viewportSchema.optional(),
  theme: verifiedTheme.optional(),
  formFactor: z.enum(['mobile', 'desktop']).optional(),
});
export const findingSchema = coverage.extend({
  id: z.string().min(1),
  category: auditorId,
  severity,
  title: z.string(),
  description: z.string(),
  route: z.string().optional(),
  source: z.string(),
  originalSeverity: z.string().nullable().optional(),
  confidence: z.enum(['observed', 'heuristic']),
  selectors: z.array(z.string()).optional(),
  standards: z.array(z.string()).optional(),
  remediation: z.string().optional(),
  verification: z.string().optional(),
  evidence: z.array(evidenceSchema).default([]),
});
export const measurementsSchema = z.partialRecord(
  z.enum(performanceKeys),
  z.number().nullable(),
);
export const resultSchema = coverage
  .extend({
    auditor: auditorId,
    status,
    route: z.string().optional(),
    label: z.string().optional(),
    durationMs: z.number().nonnegative(),
    evidence: z.array(evidenceSchema),
    findings: z.array(findingSchema),
    detail: z.string().optional(),
    measurements: measurementsSchema.optional(),
    error: z.object({ name: z.string(), message: z.string() }).optional(),
  })
  .superRefine((result, ctx) => {
    if ((result.status === 'execution-error') !== !!result.error) {
      ctx.addIssue({
        code: 'custom',
        path: ['error'],
        message: 'Execution errors require an error payload',
      });
    }
  });
const configSummary = z
  .object(configSchema.shape)
  .omit({ server: true, codeQuality: true, baseUrl: true }).shape;
export const reportSchema = z.object({
  schemaVersion: z.literal(1),
  runId: z.string(),
  startedAt: z.iso.datetime(),
  durationMs: z.number().nonnegative(),
  project: z.string(),
  target: z.string(),
  status,
  exitCode: z.union([
    z.literal(0),
    z.literal(1),
    z.literal(2),
    z.literal(130),
    z.literal(143),
  ]),
  environment: z.object({
    node: z.string(),
    os: z.string(),
    architecture: z.string(),
    tools: z.record(z.string(), z.string()),
  }),
  configuration: z.object({
    ...configSummary,
    themes: z.array(
      themeSchema
        .omit({ application: true })
        .extend({ applicationConfigured: z.boolean() }),
    ),
    managedServer: z.boolean(),
    codeQualityCommands: z.number().int(),
  }),
  results: z.array(resultSchema),
  setupErrors: z.array(z.string()),
  manual: z.object({
    status: z.literal('manual-verification'),
    checks: z.array(z.string()),
  }),
  evidence: z.array(evidenceSchema),
  visualReview: z.literal('not-run'),
  architectureReview: z.literal('not-run'),
});
export type AuditStatus = z.infer<typeof status>;
export type Evidence = z.infer<typeof evidenceSchema>;
export type Finding = z.infer<typeof findingSchema>;
export type AuditResult = z.infer<typeof resultSchema>;
export type AuditReport = z.infer<typeof reportSchema>;
export type Measurements = z.infer<typeof measurementsSchema>;
export type VerifiedTheme = z.infer<typeof verifiedTheme>;
