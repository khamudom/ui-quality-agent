import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { validateConfig } from '../../src/config/loader.js';
import { runAudit } from '../../src/core/runner.js';
import { fixture } from '../fixtures/server.mjs';

const execute = promisify(execFile);
const cli = resolve('dist/cli/index.js');
let application: Awaited<ReturnType<typeof fixture>>;
let root: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'uiqa-browser-'));
  application = await fixture();
});
afterAll(async () => {
  await application?.close();
  if (root) await rm(root, { recursive: true, force: true });
});

function options() {
  return validateConfig({
    schemaVersion: 1,
    baseUrl: application.url,
    routes: ['/', '/issues'],
    timeoutMs: 12_000,
    audits: { performance: false },
    viewports: [{ name: 'mobile', width: 390, height: 844 }],
    functional: {
      scenarios: [
        {
          name: 'dialog',
          route: '/',
          focus: '#open',
          visible: '#help',
          dismiss: 'Escape',
          restoredFocus: '#open',
        },
      ],
    },
  });
}

it('captures real screenshots, axe findings, browser failures, and keyboard scenario evidence', async () => {
  const { report, directory } = await runAudit({
    root,
    config: options(),
    allowInteractions: true,
  });
  expect(report.setupErrors).toEqual([]);
  expect(
    report.results.filter(({ status }) => status === 'execution-error'),
  ).toEqual([]);
  expect(report.exitCode).toBe(1);
  const clean = report.results.filter(({ route }) => route === '/');
  expect(
    clean.every(({ status }) => status === 'passed' || status === 'warning'),
  ).toBe(true);
  expect(clean.find(({ label }) => label === 'dialog')?.status).toBe('passed');
  const failures = report.results
    .filter(({ route }) => route === '/issues')
    .flatMap(({ findings }) => findings);
  expect(failures.map(({ title }) => title)).toEqual(
    expect.arrayContaining([
      'Horizontal page overflow',
      'Image failed to load',
      'Buttons must have discernible text',
      'Unhandled JavaScript error',
      'Broken internal link',
    ]),
  );
  const screenshot = await readFile(
    join(directory, 'screenshots/r1-mobile-light-viewport.png'),
  );
  expect(screenshot.subarray(1, 4).toString()).toBe('PNG');
  expect(
    await readFile(
      join(directory, 'accessibility/r1-mobile-light-aria.yaml'),
      'utf8',
    ),
  ).toContain('Open help');
  expect(
    await readFile(join(directory, 'visual-review.json'), 'utf8'),
  ).toContain('not-run');
});

it('reports browser startup failures independently and skips unapproved interactions', async () => {
  const { report } = await runAudit({
    root,
    config: options(),
    launchBrowser: async () => {
      throw new Error('Chromium unavailable');
    },
  });
  expect(report.exitCode).toBe(2);
  expect(report.results.find(({ label }) => label === 'dialog')?.status).toBe(
    'skipped',
  );
  expect(
    report.results.find(({ auditor }) => auditor === 'visual')?.error?.message,
  ).toBe('Chromium unavailable');
});

it('emits a report for readiness timeout', async () => {
  const config = validateConfig({
    ...options(),
    routes: ['/slow'],
    timeoutMs: 50,
  });
  const { report } = await runAudit({ root, config });
  expect(report.exitCode).toBe(2);
  expect(report.setupErrors[0]).toContain('readiness');
  expect(
    report.results.find(({ auditor }) => auditor === 'visual')?.status,
  ).toBe('not-run');
});

it('runs init and doctor and rejects invalid CLI arguments', async () => {
  const args = (args: string[]) =>
    execute(process.execPath, [cli, ...args], { cwd: root });
  expect((await args(['init'])).stdout).toContain('Created');
  expect((await args(['init'])).stdout).toContain('already exists');
  expect((await args(['doctor', '--url', application.url])).stdout).toContain(
    '[ok] Chromium',
  );
  await expect(args(['audit', '--only', 'typo'])).rejects.toMatchObject({
    code: 2,
  });
  await expect(args(['audit', '--timeout', '8seconds'])).rejects.toMatchObject({
    code: 2,
  });
  expect((await args(['report'])).stdout).toContain('Findings:');
});

it('stops an explicitly owned fixture after interruption', async () => {
  const fresh = await fixture();
  const url = fresh.url;
  await fresh.close();
  const controller = new AbortController();
  const config = validateConfig({
    schemaVersion: 1,
    baseUrl: url,
    readySelector: '#never-appears',
    timeoutMs: 8000,
    audits: { accessibility: false, functional: false, performance: false },
    server: {
      start: {
        executable: 'node',
        args: [resolve('tests/fixtures/server.mjs'), new URL(url).port],
      },
    },
  });
  const { report } = await runAudit({
    root,
    config,
    allowCommands: true,
    signal: controller.signal,
    progress: () => {
      controller.abort('SIGINT');
    },
  });
  expect(report.exitCode).toBe(130);
  await expect(
    fetch(url, { signal: AbortSignal.timeout(2000) }),
  ).rejects.toThrow();
});

it('records verified app theme, forced colors and reduced motion', async () => {
  const config = validateConfig({
    ...options(),
    routes: ['/'],
    audits: {
      visual: true,
      accessibility: false,
      functional: false,
      performance: false,
    },
    themes: [
      {
        name: 'fixture-contrast',
        forcedColors: 'active',
        reducedMotion: 'reduce',
        application: {
          localStorage: { key: 'fixture-theme', value: 'contrast' },
          verify: {
            selector: 'html',
            name: 'data-fixture-theme',
            value: 'contrast',
          },
        },
      },
    ],
  });
  const { report } = await runAudit({ root, config, allowInteractions: true });
  expect(
    report.results.find(({ auditor }) => auditor === 'visual'),
  ).toMatchObject({
    status: 'passed',
    theme: {
      name: 'fixture-contrast',
      forcedColors: 'active',
      reducedMotion: 'reduce',
      applicationVerified: true,
    },
  });
  expect(JSON.stringify(report.configuration)).not.toContain('fixture-theme');
});

it('fails readiness cleanly when a target has stopped listening', async () => {
  const offline = await fixture();
  await offline.close();
  const config = validateConfig({ ...options(), baseUrl: offline.url });
  const { report } = await runAudit({ root, config });
  expect(report.exitCode).toBe(2);
  expect(
    report.results.find(({ auditor }) => auditor === 'visual')?.status,
  ).toBe('not-run');
});

it('reports a browser readiness selector timeout as an execution error', async () => {
  const config = validateConfig({
    ...options(),
    routes: ['/'],
    timeoutMs: 2500,
    readySelector: '#never-appears',
    audits: {
      visual: true,
      accessibility: false,
      functional: false,
      performance: false,
    },
  });
  const { report } = await runAudit({ root, config });
  expect(report.exitCode).toBe(2);
  expect(
    report.results.find(({ auditor }) => auditor === 'visual')?.error?.name,
  ).toBe('TimeoutError');
});
