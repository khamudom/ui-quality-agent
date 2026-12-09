import { realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { AuditConfig } from '../config/schema.js';
import { within } from './evidence.js';
import { deadline, runOwned, startOwned, stopOwned } from './process.js';
import { allowedUrl, targetOrigins } from './urls.js';

export async function probe(url: string, signal: AbortSignal) {
  const result = await fetch(url, { redirect: 'manual', signal });
  await result.body?.cancel();
  return result.status;
}

export async function serverCwd(
  root: string,
  config: NonNullable<AuditConfig['server']>,
) {
  const project = await realpath(root);
  const cwd = await realpath(resolve(project, config.cwd));
  if (!within(project, cwd))
    throw new Error('Server working directory escapes the project');
  return cwd;
}

export async function startServer(
  root: string,
  config: AuditConfig,
  signal: AbortSignal,
) {
  const server = config.server;
  if (!server) return async () => {};
  const url = server.readinessUrl ?? config.baseUrl;
  if (!allowedUrl(url, targetOrigins(config)))
    throw new Error('Readiness URL is outside the authorized origins');
  const missing = server.requiredEnv.filter((key) => !process.env[key]);
  if (missing.length)
    throw new Error('Missing required environment keys: ' + missing.join(', '));
  const cwd = await serverCwd(root, server);
  let occupied = false;
  try {
    await probe(url, deadline(signal, Math.min(config.timeoutMs, 2000)));
    occupied = true;
  } catch {
    signal.throwIfAborted();
  }
  if (occupied)
    throw new Error(
      'Readiness URL already responds. Use existing application mode or configure an unused port.',
    );
  if (server.build) {
    const code = await runOwned(
      server.build,
      cwd,
      deadline(signal, server.startupTimeoutMs),
    );
    if (code !== 0) throw new Error('Build exited with code ' + code);
  }
  signal.throwIfAborted();
  const child = startOwned(server.start, cwd);
  const cleanup = () => stopOwned(child.child);
  const readiness = new AbortController();
  const readySignal = deadline(
    AbortSignal.any([signal, readiness.signal]),
    server.startupTimeoutMs,
  );
  async function waitUntilReady() {
    while (!readySignal.aborted) {
      try {
        const status = await probe(url, deadline(readySignal, 1000));
        if (status >= 200 && status < 300) return;
      } catch {
        readySignal.throwIfAborted();
      }
      await delay(250, undefined, { signal: readySignal });
    }
    readySignal.throwIfAborted();
  }
  try {
    await Promise.race([
      waitUntilReady(),
      child.exited.then((code) => {
        throw new Error(
          'Application exited before readiness with code ' + code,
        );
      }),
    ]);
    return cleanup;
  } catch (error) {
    await cleanup();
    if (readySignal.aborted && !signal.aborted)
      throw new Error(
        'Application did not become ready before the startup timeout',
        { cause: error },
      );
    throw error;
  } finally {
    readiness.abort();
  }
}
