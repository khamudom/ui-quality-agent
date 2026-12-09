#!/usr/bin/env node
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  Command,
  InvalidArgumentError,
  Option,
  CommanderError,
} from 'commander';
import { defaultConfigPath, loadConfig } from '../config/loader.js';
import { auditorIds, type AuditorId } from '../config/schema.js';
import { runAudit, supportedNode, version } from '../core/runner.js';
import { errorInfo } from '../core/urls.js';
import { markdown, summary } from '../reporting/reports.js';
import { reportSchema } from '../reporting/schema.js';
import { doctor } from './doctor.js';

const root = process.cwd();
const controller = new AbortController();
const onInterrupt = () => controller.abort('SIGINT');
const onTerminate = () => controller.abort('SIGTERM');
process.on('SIGINT', onInterrupt);
process.on('SIGTERM', onTerminate);

const program = new Command()
  .name('ui-quality-agent')
  .version(version)
  .description('Collect browser-based frontend quality evidence.')
  .option(
    '-c, --config <file>',
    'Path to a version 1 configuration',
    defaultConfigPath,
  )
  .showHelpAfterError()
  .exitOverride();

function options(command: string) {
  return program.commands.find((candidate) => candidate.name() === command)!;
}

async function configFor(command: 'doctor' | 'audit') {
  const { config, url, route, only, output, timeout } = options(
    command,
  ).optsWithGlobals<{
    config: string;
    url?: string;
    route?: string[];
    only?: AuditorId[];
    output?: string;
    timeout?: number;
  }>();
  const allowMissing =
    !!url && program.getOptionValueSource('config') === 'default';
  const result = await loadConfig(
    root,
    config,
    { url, route, only, output, timeout },
    allowMissing,
  );
  if (url) delete result.server;
  return result;
}

program
  .command('init')
  .description('Create a starter configuration')
  .action(async () => {
    const file = resolve(root, program.opts<{ config: string }>().config);
    const template = await readFile(
      new URL('../../templates/audit-config.json', import.meta.url),
    );
    try {
      await writeFile(file, template, { flag: 'wx', mode: 0o600 });
      console.log('Created ' + file + '.');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      console.log('Configuration already exists at ' + file + '.');
    }
    console.log(
      'Edit baseUrl and routes, start the application, then run npx playwright install chromium and ui-quality-agent doctor.',
    );
  });

program
  .command('doctor')
  .description('Check tool and application readiness')
  .option('--url <origin>', 'Check an already-running application')
  .action(async () => {
    process.exitCode = await doctor(
      root,
      await configFor('doctor'),
      controller.signal,
    );
  });

program
  .command('audit')
  .description('Run selected audits and write a new evidence directory')
  .option('--url <origin>', 'Audit an already-running application')
  .option('--route <path...>', 'Replace configured routes')
  .addOption(
    new Option(
      '--only <auditor...>',
      'Replace configured auditor selection',
    ).choices(auditorIds),
  )
  .option('--output <directory>', 'Relative evidence output directory')
  .option(
    '--timeout <ms>',
    'Browser check and operation timeout in milliseconds',
    (value: string) => {
      if (!/^\d+$/.test(value))
        throw new InvalidArgumentError(
          'Expected a positive integer in milliseconds',
        );
      return Number(value);
    },
  )
  .option(
    '--allow-commands',
    'Run explicitly configured server or project commands',
  )
  .option(
    '--allow-interactions',
    'Allow explicitly configured theme controls and scenarios',
  )
  .action(async ({ allowCommands, allowInteractions }) => {
    if (!supportedNode())
      throw new Error(
        'Audit requires Node.js 24 LTS. Found ' + process.version,
      );
    const { report, directory } = await runAudit({
      root,
      config: await configFor('audit'),
      allowCommands,
      allowInteractions,
      signal: controller.signal,
      progress: console.log,
    });
    console.log(summary(report) + '\nEvidence: ' + directory);
    process.exitCode = report.exitCode;
  });

program
  .command('report')
  .description('Summarize a saved JSON report')
  .argument('[file]', 'Path to an existing report.json or a run directory')
  .option('--markdown <file>', 'Write Markdown to a new file')
  .action(async (file: string | undefined, flags: { markdown?: string }) => {
    if (!file) {
      const configPath = program.opts<{ config: string }>().config;
      const config = await loadConfig(
        root,
        configPath,
        {},
        program.getOptionValueSource('config') === 'default',
      );
      const parent = join(root, config.output.directory, 'runs');
      const runs = (await readdir(parent, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory())
        .map(({ name }) => name)
        .sort()
        .reverse();
      for (const run of runs) {
        const candidate = join(parent, run, 'report.json');
        try {
          await readFile(candidate);
          file = candidate;
          break;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
      }
      if (!file)
        throw new Error(
          'No saved JSON report found. Run audit with JSON enabled.',
        );
    }
    const path = resolve(root, file);
    const input = (await stat(path)).isDirectory()
      ? join(path, 'report.json')
      : path;
    const content = await readFile(input, 'utf8');
    const report = reportSchema.parse(JSON.parse(content));
    if (flags.markdown)
      await writeFile(resolve(root, flags.markdown), markdown(report), {
        flag: 'wx',
        mode: 0o600,
      });
    console.log(summary(report));
  });

try {
  await program.parseAsync();
} catch (error) {
  if (!(error instanceof CommanderError))
    console.error(errorInfo(error).message);
  process.exitCode =
    error instanceof CommanderError && error.exitCode === 0 ? 0 : 2;
} finally {
  if (controller.signal.aborted)
    process.exitCode = controller.signal.reason === 'SIGTERM' ? 143 : 130;
  process.off('SIGINT', onInterrupt);
  process.off('SIGTERM', onTerminate);
}
