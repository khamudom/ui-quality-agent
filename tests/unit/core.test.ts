import { mkdtemp, mkdir, readFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { budgets, median } from '../../src/auditors/performance.js';
import { axeSeverity } from '../../src/auditors/accessibility.js';
import { validateConfig, loadConfig } from '../../src/config/loader.js';
import { EvidenceStore } from '../../src/core/evidence.js';
import { outcome, runAudit } from '../../src/core/runner.js';
import { allowedUrl, safeText, safeUrl } from '../../src/core/urls.js';
import { markdown } from '../../src/reporting/reports.js';
import { reportSchema, resultSchema } from '../../src/reporting/schema.js';

const roots: string[] = [];
async function temp() {
  const root = await mkdtemp(join(tmpdir(), 'uiqa-unit-'));
  roots.push(root);
  return root;
}
afterEach(async () =>
  Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  ),
);

describe('configuration', () => {
  it('fills defaults and applies overrides with an explicitly absent config', async () => {
    const config = await loadConfig(
      await temp(),
      'missing.json',
      { url: 'http://localhost:9999', route: ['/demo'], only: ['visual'] },
      true,
    );
    expect(config.viewports.map(({ name }) => name)).toEqual([
      'mobile',
      'desktop',
    ]);
    expect(config.audits).toEqual({
      visual: true,
      accessibility: false,
      performance: false,
      functional: false,
      codeQuality: false,
    });
    expect(config.routes).toEqual(['/demo']);
  });

  it.each([
    { schemaVersion: 2 },
    { routes: ['//outside.example'] },
    { routes: ['/\\outside.example'] },
    { baseUrl: 'http://user:pass@localhost' },
    { baseUrl: 'https://example.org/nested' },
    { output: { directory: '../elsewhere' } },
    { output: { directory: 'C:/outside' } },
    { output: { directory: 'a/NUL.json' } },
    { themes: [{ name: 'Dark' }, { name: 'dark' }] },
  ])('rejects invalid config %o', (override) => {
    expect(() => validateConfig({ schemaVersion: 1, ...override })).toThrow();
  });
});

it('allows only exact credential-free HTTP target origins and redacts URL secrets', () => {
  const origins = new Set(['https://example.org']);
  expect(allowedUrl('https://example.org/a', origins)).toBe(true);
  expect(allowedUrl('https://example.org.evil.test/a', origins)).toBe(false);
  expect(allowedUrl('https://private@example.org/', origins)).toBe(false);
  expect(allowedUrl('blob:https://example.org/a', origins)).toBe(false);
  expect(safeUrl('https://private@example.org/a?token=password#frag')).toBe(
    'https://example.org/a',
  );
  expect(safeText('authorization: Bearer secret')).not.toContain('secret');
});

it('writes run-local evidence once and rejects traversal and directory symlinks', async () => {
  const root = await temp();
  const outside = await temp();
  const store = await EvidenceStore.create(root, '.ui-quality');
  await expect(store.write('../unsafe.txt', 'test', 'one')).rejects.toThrow();
  await store.write('logs/test.txt', 'test', 'one');
  await expect(
    store.write('logs/test.txt', 'test', 'two'),
  ).rejects.toMatchObject({ code: 'EEXIST' });
  expect(await readFile(join(store.directory, 'logs/test.txt'), 'utf8')).toBe(
    'one',
  );
  await mkdir(join(root, 'safe'));
  await symlink(outside, join(root, 'safe', 'linked'), 'junction');
  await expect(EvidenceStore.create(root, 'safe/linked')).rejects.toThrow(
    'real directory',
  );
});

it('preserves original severity and handles missing Lighthouse measurements', () => {
  expect(axeSeverity.critical).toBe('high');
  expect(median([5, 1, 3, 2])).toBe(2.5);
  expect(median([])).toBeNull();
  const config = validateConfig({ schemaVersion: 1 }).performance;
  expect(
    budgets({ score: 89, lcpMs: 2500, cls: null }, config).map(
      ({ exceeded }) => exceeded,
    ),
  ).toEqual([true, false, false, false]);
});

it('keeps skipped, failed and infrastructure statuses distinct', () => {
  const base = {
    auditor: 'visual' as const,
    durationMs: 0,
    findings: [],
    evidence: [],
  };
  const results = [resultSchema.parse({ ...base, status: 'failed' })];
  expect(outcome(results, []).exitCode).toBe(1);
  expect(outcome(results, ['setup']).exitCode).toBe(2);
  expect(outcome(results, [], 130).exitCode).toBe(130);
  expect(outcome([{ ...base, status: 'skipped' }], []).status).toBe('skipped');
  expect(
    resultSchema.safeParse({ ...base, status: 'execution-error' }).success,
  ).toBe(false);
});

it('continues after an auditor failure and renders a valid report', async () => {
  const root = await temp();
  const config = validateConfig({
    schemaVersion: 1,
    project: 'Project <b>',
    audits: {
      visual: false,
      accessibility: false,
      performance: false,
      functional: false,
      codeQuality: true,
    },
  });
  const { report, directory } = await runAudit({
    root,
    config,
    auditors: [
      {
        id: 'codeQuality',
        plan: () => [
          {
            label: 'breaks',
            execute: async () => {
              throw new Error('Unable to execute');
            },
          },
          {
            label: 'works',
            execute: async () => ({ findings: [], evidence: [] }),
          },
        ],
      },
    ],
  });
  expect(report.results.map(({ status }) => status)).toEqual([
    'execution-error',
    'passed',
  ]);
  expect(report.exitCode).toBe(2);
  expect(
    reportSchema.parse(
      JSON.parse(await readFile(join(directory, 'report.json'), 'utf8')),
    ),
  ).toEqual(report);
  expect(markdown(report)).toContain('Manual accessibility checklist');
  expect(markdown(report)).not.toContain('<b>');
});
