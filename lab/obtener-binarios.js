'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const runtime = path.join(__dirname, '.runtime');
async function main () {
  fs.mkdirSync(runtime, { recursive: true });
  const ver = '16.16.0-beta.19';
  const pm = await fetch(`https://registry.npmjs.org/@embedded-postgres%2fwindows-x64/${ver}`);
  if (!pm.ok) throw Error(`npm: HTTP ${pm.status}`);
  const pg = (await pm.json()).dist;
  const specs = [
    ['postgres.tgz', pg.tarball, 'sha512', pg.integrity.replace(/^sha512-/, ''), 'base64'],
    ['k6.zip', 'https://github.com/grafana/k6/releases/download/v2.4.0/k6-v2.4.0-windows-amd64.zip', 'sha256', 'aaa90b3afc336faf90172c7addf45c4f41305f6f188e3d564f79466e80ac68e3', 'hex'],
    ['nginx.zip', 'https://nginx.org/download/nginx-1.28.2.zip'],
  ];
  await Promise.all(specs.map(async ([name, url, algorithm, expected, encoding]) => {
    const result = await fetch(url);
    if (!result.ok) throw Error(`${name}: HTTP ${result.status}`);
    const contents = Buffer.from(await result.arrayBuffer());
    if (algorithm && crypto.createHash(algorithm).update(contents).digest(encoding) !== expected) throw Error(`${name}: integrity mismatch`);
    fs.writeFileSync(path.join(runtime, name), contents);
    console.log(name, contents.length, crypto.createHash('sha256').update(contents).digest('hex'));
  }));
}
main().catch((err) => { console.error(err); process.exitCode = 1; });
