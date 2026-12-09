import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { z } from 'zod';
import {
  auditorIds,
  configSchema,
  type AuditConfig,
  type AuditorId,
} from './schema.js';

export const defaultConfigPath = 'ui-quality.config.json';

export interface Overrides {
  url?: string;
  route?: string[];
  only?: AuditorId[];
  output?: string;
  timeout?: number;
}

export function validateConfig(value: unknown): AuditConfig {
  const result = configSchema.safeParse(value);
  if (!result.success) throw new Error(z.prettifyError(result.error));
  return result.data;
}

export async function loadConfig(
  root: string,
  file: string,
  overrides: Overrides = {},
  allowMissing = false,
) {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(resolve(root, file), 'utf8'));
  } catch (error) {
    if (!(allowMissing && (error as NodeJS.ErrnoException).code === 'ENOENT'))
      throw error;
    raw = { schemaVersion: 1 };
  }
  const config = validateConfig(raw);
  return validateConfig({
    ...config,
    ...(overrides.url && { baseUrl: overrides.url }),
    ...(overrides.route && { routes: overrides.route }),
    ...(overrides.only && {
      audits: Object.fromEntries(
        auditorIds.map((id) => [id, overrides.only?.includes(id)]),
      ),
    }),
    output: {
      ...config.output,
      directory: overrides.output ?? config.output.directory,
    },
    timeoutMs: overrides.timeout ?? config.timeoutMs,
  });
}
