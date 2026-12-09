import { clearTimeout, setTimeout } from 'node:timers';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

const shell = (title, contents, extra = '') => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>
<style>body {font: 1rem system-ui; margin: 1.5rem} :focus-visible {outline: 3px solid #1042bb} @media (prefers-color-scheme: dark) {body {color: white; background: #171717}}</style>${extra}</head>
<body><main><h1>${title}</h1>${contents}</main></body></html>`;

const good = shell(
  'Accessible fixture',
  `<p>A small local page used to verify browser audits.</p>
<button type="button" id="open">Open help</button>
<dialog id="help" aria-labelledby="heading"><h2 id="heading">Help</h2><button type="button" id="close">Close help</button></dialog>
<script>
document.documentElement.dataset.fixtureTheme = localStorage.getItem('fixture-theme') || 'light';
const opener = document.getElementById('open');
const dialog = document.getElementById('help');
opener.onclick = () => dialog.showModal();
document.getElementById('close').onclick = () => dialog.close();
dialog.addEventListener('close', () => opener.focus());
</script>`,
);
const bad = shell(
  'Fixture with issues',
  `<img src="/missing.png"><button type="button"></button>
<div style="width:720px">This block exceeds the mobile viewport.</div>
<a href="/missing">Broken internal link</a>
<script>throw new Error('Fixture application exception');</script>`,
);

export async function fixture(port = 0) {
  const server = createServer((request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    if (pathname === '/redirect') {
      response.writeHead(302, { location: '/' }).end();
    } else if (pathname === '/' || pathname === '/issues') {
      response
        .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        .end(pathname === '/' ? good : bad);
    } else if (pathname === '/slow') {
      const timer = setTimeout(() => response.end('late'), 15_000);
      response.on('close', () => clearTimeout(timer));
    } else {
      response.writeHead(404).end('Fixture resource missing');
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  const url = 'http://127.0.0.1:' + server.address().port;
  return {
    url,
    close: () =>
      new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const application = await fixture(Number(process.argv[2] ?? 4321));
  console.log(application.url);
}
