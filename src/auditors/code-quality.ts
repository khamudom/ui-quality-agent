import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Auditor } from '../core/contracts.js';
import { deadline, runOwned } from '../core/process.js';
import { finding } from './finding.js';

export const codeQuality: Auditor = {
  id: 'codeQuality',
  plan(context) {
    return [
      {
        label: 'project-inventory',
        async execute() {
          const entries = await readdir(context.root);
          let manifest: Record<string, unknown> = {};
          if (entries.includes('package.json'))
            manifest = JSON.parse(
              await readFile(join(context.root, 'package.json'), 'utf8'),
            );
          const keys = (value: unknown) =>
            value && typeof value === 'object' ? Object.keys(value) : [];
          const evidence = await context.evidence.json(
            'logs/project-inventory.json',
            'project-inventory',
            {
              files: entries.filter(
                (entry) =>
                  [
                    'src',
                    'app',
                    'pages',
                    'components',
                    'test',
                    'tests',
                  ].includes(entry) ||
                  /^(package\.json|tsconfig.*\.json|[\w.-]+\.config\.[jt]s)$/.test(
                    entry,
                  ),
              ),
              dependencies: keys(manifest.dependencies),
              devDependencies: keys(manifest.devDependencies),
              scriptNames: keys(manifest.scripts),
              architectureReview: 'not-run',
            },
          );
          return {
            findings: [],
            evidence: [evidence],
            detail:
              'Project inventory collected. Architecture review awaits an agent or human.',
          };
        },
      },
      ...context.config.codeQuality.commands.map((command, index) => ({
        label: 'command-' + (index + 1),
        async execute() {
          if (!context.allowCommands)
            return {
              findings: [],
              evidence: [],
              status: 'skipped' as const,
              detail: 'Command requires --allow-commands.',
            };
          const code = await runOwned(
            command,
            context.root,
            deadline(context.signal, context.config.timeoutMs),
          );
          return {
            findings:
              code === 0
                ? []
                : [
                    finding(
                      'codeQuality',
                      'command-' + (index + 1),
                      'Configured command',
                      'Project check failed',
                      'Exit code ' + code + '.',
                    ),
                  ],
            evidence: [],
          };
        },
      })),
    ];
  },
};
