import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { reportSchema } from '../../src/reporting/schema.js';
import { fixture } from '../fixtures/server.mjs';

let application: Awaited<ReturnType<typeof fixture>>;
let root: string;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'uiqa-performance-'));
  application = await fixture();
});
afterAll(async () => {
  await application?.close();
  if (root) await rm(root, { recursive: true, force: true });
});

it('collects genuine Lighthouse lab metrics and the original report structure', async () => {
  const execute = promisify(execFile);
  const args = [
    resolve('dist/cli/index.js'),
    'audit',
    '--url',
    application.url,
    '--only',
    'performance',
  ];
  await execute(process.execPath, args, { cwd: root, timeout: 110_000 }).catch(
    (error: { code?: number; stdout?: string; stderr?: string }) => {
      if (error.code !== 1)
        throw new Error((error.stdout ?? '') + '\n' + (error.stderr ?? ''));
    },
  );
  const runs = join(root, '.ui-quality', 'runs');
  const [run] = await readdir(runs);
  const directory = join(runs, run!);
  const report = reportSchema.parse(
    JSON.parse(await readFile(join(directory, 'report.json'), 'utf8')),
  );
  const performance = report.results.find(
    ({ auditor }) => auditor === 'performance',
  );
  expect(performance?.error).toBeUndefined();
  expect(performance?.measurements?.score).toEqual(expect.any(Number));
  expect(performance?.measurements?.lcpMs).toEqual(expect.any(Number));
  const raw = JSON.parse(
    await readFile(join(directory, 'lighthouse/r1-mobile-1.json'), 'utf8'),
  );
  expect(raw.lighthouseVersion).toMatch(/^\d+\./);
  expect(raw.categories.performance.score).toEqual(expect.any(Number));
  expect(raw.configSettings.formFactor).toBe('mobile');
  await expect(
    execute(
      process.execPath,
      [
        resolve('dist/cli/index.js'),
        'report',
        directory,
        '--markdown',
        'regenerated.md',
      ],
      { cwd: root },
    ),
  ).resolves.toMatchObject({ stderr: '' });
}, 120_000);
