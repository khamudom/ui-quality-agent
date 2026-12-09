import {
  lstat,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { relativePath } from '../config/schema.js';
import type { Evidence } from '../reporting/schema.js';

export function within(root: string, path: string) {
  const delta = relative(root, path);
  return delta !== '..' && !delta.startsWith('..' + sep) && !isAbsolute(delta);
}

async function safeDirectory(root: string, path: string) {
  let current = root;
  for (const segment of relativePath.parse(path).split('/')) {
    current = join(current, segment);
    await mkdir(current, { mode: 0o700 }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== 'EEXIST') throw error;
      },
    );
    const stat = await lstat(current);
    if (!stat.isDirectory() || stat.isSymbolicLink())
      throw new Error(
        'Output path must be a real directory inside the project',
      );
  }
  return current;
}

export async function checkOutput(root: string, directory: string) {
  const parent = await safeDirectory(await realpath(root), directory);
  const probe = await mkdtemp(join(parent, 'write-check-'));
  try {
    await writeFile(join(probe, 'probe'), '', { flag: 'wx', mode: 0o600 });
  } finally {
    await rm(probe, { recursive: true, force: true });
  }
}

export class EvidenceStore {
  private constructor(
    readonly directory: string,
    readonly runId: string,
  ) {}

  static async create(root: string, output: string) {
    const parent = await safeDirectory(await realpath(root), output + '/runs');
    const runId =
      new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID();
    const directory = join(parent, runId);
    await mkdir(directory, { mode: 0o700 });
    return new EvidenceStore(directory, runId);
  }

  async write(
    path: string,
    kind: string,
    content: string | Uint8Array,
  ): Promise<Evidence> {
    const parts = relativePath.parse(path).split('/');
    const file = parts.pop()!;
    const parent = parts.length
      ? await safeDirectory(this.directory, parts.join('/'))
      : this.directory;
    await writeFile(resolve(parent, file), content, {
      flag: 'wx',
      mode: 0o600,
    });
    return { kind, path };
  }

  json(path: string, kind: string, value: unknown) {
    return this.write(path, kind, JSON.stringify(value, null, 2) + '\n');
  }
}
