import lighthouse, { desktopConfig } from 'lighthouse';
import { writeFile } from 'node:fs/promises';

// Child-process isolation lets the runner stop Lighthouse even if Chrome/CDP stops responding.
const [, , url, port, formFactor, output] = process.argv;
if (!url || !port || !output)
  throw new Error('Missing Lighthouse worker arguments');
const result = await lighthouse(
  url,
  {
    port: Number(port),
    hostname: '127.0.0.1',
    logLevel: 'silent',
    onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
  },
  formFactor === 'desktop' ? desktopConfig : undefined,
);
if (!result) throw new Error('Lighthouse returned no result');
await writeFile(output, JSON.stringify(result.lhr), {
  flag: 'wx',
  mode: 0o600,
});
