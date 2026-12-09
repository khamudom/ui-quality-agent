import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { access } from 'node:fs/promises';
import { constants } from 'node:fs';
import { delimiter, resolve } from 'node:path';

export interface Command {
  executable: string;
  args: string[];
}

export function startOwned(command: Command, cwd: string) {
  const child = spawn(
    command.executable === 'node' ? process.execPath : command.executable,
    command.args,
    {
      cwd,
      detached: process.platform !== 'win32',
      stdio: 'ignore',
      windowsHide: true,
    },
  );
  const exited = new Promise<number>((resolveExit, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) =>
      code === null
        ? reject(new Error('Process terminated by ' + signal))
        : resolveExit(code),
    );
  });
  void exited.catch(() => {});
  return { child, exited };
}

export async function stopOwned(child: ChildProcess) {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    if (child.exitCode !== null || child.signalCode !== null) return;
    await new Promise<void>((resolveExit) => {
      execFile(
        'taskkill.exe',
        ['/PID', String(child.pid), '/T', '/F'],
        { windowsHide: true, timeout: 5000 },
        (error) => {
          if (error) child.kill();
          resolveExit();
        },
      );
    });
    return;
  }
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
  }
}

export function deadline(signal: AbortSignal, timeout: number) {
  return AbortSignal.any([signal, AbortSignal.timeout(timeout)]);
}

export function abortable<T>(
  work: Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  return new Promise((resolveWork, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();
    void work
      .then(resolveWork, reject)
      .finally(() => signal.removeEventListener('abort', onAbort));
  });
}

export async function runOwned(
  command: Command,
  cwd: string,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const { child, exited } = startOwned(command, cwd);
  try {
    return await abortable(exited, signal);
  } finally {
    await stopOwned(child);
  }
}

export async function executableAvailable(executable: string, cwd: string) {
  const candidates =
    executable === 'node'
      ? [process.execPath]
      : /[\\/]/.test(executable)
        ? [resolve(cwd, executable)]
        : (process.env.PATH ?? '')
            .split(delimiter)
            .map((dir) => resolve(dir, executable));
  return (
    await Promise.all(
      candidates.map(async (path) => {
        try {
          await access(path, constants.X_OK);
          return true;
        } catch {
          if (
            process.platform !== 'win32' ||
            path.toLowerCase().endsWith('.exe')
          )
            return false;
          return access(path + '.exe').then(
            () => true,
            () => false,
          );
        }
      }),
    )
  ).some(Boolean);
}
