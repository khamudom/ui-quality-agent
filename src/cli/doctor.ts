import { chromium } from 'playwright';
import { browserAudits, type AuditConfig } from '../config/schema.js';
import { launchChromium } from '../core/browser.js';
import { checkOutput } from '../core/evidence.js';
import { deadline, executableAvailable } from '../core/process.js';
import { supportedNode } from '../core/runner.js';
import { probe, serverCwd } from '../core/server.js';
import { errorInfo } from '../core/urls.js';

export async function doctor(
  root: string,
  config: AuditConfig,
  signal: AbortSignal,
) {
  let failed = false;
  async function check(label: string, action: () => Promise<string> | string) {
    try {
      console.log('[ok] ' + label + ' — ' + (await action()));
    } catch (error) {
      failed = true;
      console.error('[error] ' + label + ' — ' + errorInfo(error).message);
    }
  }
  await check('Node.js', () => {
    if (!supportedNode())
      throw new Error('Install Node 24 LTS. Found ' + process.version);
    return process.version;
  });
  await check('Configuration', () => 'Schema v' + config.schemaVersion);
  await check('Output directory', async () => {
    await checkOutput(root, config.output.directory);
    return config.output.directory;
  });
  if (browserAudits.some((id) => config.audits[id])) {
    await check('Playwright', () => chromium.name());
    await check('Chromium', async () => {
      try {
        const browser = await launchChromium(config.timeoutMs);
        try {
          return browser.version();
        } finally {
          await browser.close();
        }
      } catch (error) {
        throw new Error(
          'Run npx playwright install chromium. ' + errorInfo(error).message,
          { cause: error },
        );
      }
    });
  }
  if (config.audits.performance) {
    await check('Lighthouse', async () => {
      const lighthouse = await import('lighthouse');
      return lighthouse.getAuditList().length + ' audit definitions loaded';
    });
  }
  if (config.server) {
    await check('Managed server prerequisites', async () => {
      const cwd = await serverCwd(root, config.server!);
      const missing = config.server!.requiredEnv.filter(
        (key) => !process.env[key],
      );
      if (missing.length)
        throw new Error('Set environment keys: ' + missing.join(', '));
      for (const command of [config.server!.build, config.server!.start]) {
        if (command && !(await executableAvailable(command.executable, cwd)))
          throw new Error('Configured build/start executable is unavailable');
      }
      return 'Commands are available. Run audit --allow-commands to start the app.';
    });
  }
  if (config.audits.codeQuality) {
    await check('Code quality prerequisites', async () => {
      for (const command of config.codeQuality.commands) {
        if (!(await executableAvailable(command.executable, root)))
          throw new Error('Configured project check executable is unavailable');
      }
      return (
        config.codeQuality.commands.length + ' configured commands available'
      );
    });
  }
  if (
    process.platform === 'win32' &&
    (config.server || config.audits.codeQuality)
  ) {
    await check('Windows process cleanup', async () => {
      if (!(await executableAvailable('taskkill.exe', root)))
        throw new Error('Add taskkill.exe to PATH');
      return 'taskkill.exe available';
    });
  }
  if (browserAudits.some((id) => config.audits[id])) {
    if (config.server)
      console.log(
        '[skip] Application URL — managed server is started by audit.',
      );
    else
      await check('Application URL', async () => {
        const status = await probe(
          new URL(config.routes[0]!, config.baseUrl).href,
          deadline(signal, config.timeoutMs),
        );
        if (status >= 400)
          throw new Error('Target responded with HTTP ' + status);
        return 'HTTP ' + status;
      });
  }
  return failed ? 2 : 0;
}
