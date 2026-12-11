// Smoke test for the packed wysiwyg-editor-node-sdk package.
//
// Installs the packed tarball into a fresh app, the way a customer does, and
// checks on whichever Node runs this script that:
//   - npm installs it, including the better-sqlite3 native build,
//   - the app can load it (CommonJS require, or ESM import with --module esm),
//   - image upload, serving the upload back, and delete work,
//   - S3 signing returns a signature,
//   - the collaboration storage routes save and read a comment.
//
// npm 12 (Node 26) blocks dependency install scripts unless the app approves
// them, and better-sqlite3 needs its install script for the native build. The
// app here approves it the way the README tells customers to, through
// "allowScripts" in its own package.json.
//
// Usage:
//   npm pack --pack-destination /tmp/pkg
//   node .github/smoke/smoke.mjs --package /tmp/pkg/wysiwyg-editor-node-sdk-x.y.z.tgz \
//     [--module cjs|esm] [--work /tmp/smoke]
//
// --module esm fails at the first upload today: the SDK finds its upload folder
// through require.main, which an ESM app does not have. CI runs the CommonJS app.

import { execSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const EXPRESS_VERSION = '4.22.3';

function parseArgs(argv) {
  const args = { module: 'cjs' };
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--')) {
      throw new Error(`Unexpected argument: ${argv[i]}`);
    }
    args[argv[i].slice(2)] = argv[i + 1];
  }
  if (!args.package) {
    throw new Error('Missing --package');
  }
  if (!['cjs', 'esm'].includes(args.module)) {
    throw new Error('--module must be cjs or esm');
  }
  return args;
}

function run(command, cwd) {
  console.log(`\n$ ${command}`);
  // npm prints its warnings on stderr; keep them with the output so they can be checked.
  return execSync(`${command} 2>&1`, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

const SERVER_BODY = `
const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
fs.mkdirSync(path.join(__dirname, 'uploads'), { recursive: true });

app.post('/upload_image', (req, res) => {
  FroalaEditor.Image.upload(req, '/uploads/', (err, data) => {
    if (err) return res.status(500).send(String(err));
    res.send(data);
  });
});
app.post('/delete_image', (req, res) => {
  FroalaEditor.Image.delete(req.body.src, (err) => {
    if (err) return res.status(404).send(String(err));
    res.end();
  });
});
app.get('/get_amazon', (req, res) => {
  res.send(FroalaEditor.S3.getHash({
    bucket: 'smoke-bucket', region: 'eu-west-1', keyStart: 'uploads/', acl: 'public-read',
    accessKey: 'AKIDEXAMPLE', secretKey: 'secretEXAMPLE'
  }));
});
FroalaEditor.CollabPersistence.attachRoutes(app, { dbPath: path.join(__dirname, 'collab.db') });

const server = app.listen(0, '127.0.0.1', () => {
  console.log('LISTENING ' + server.address().port);
});
`;

const CJS_APP = `'use strict';
const path = require('path');
const fs = require('fs');
const express = require('express');
const FroalaEditor = require('wysiwyg-editor-node-sdk');
${SERVER_BODY}`;

const ESM_APP = `import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import FroalaEditor from 'wysiwyg-editor-node-sdk';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
${SERVER_BODY}`;

async function checkApp(appDir, entry) {
  const child = spawn(process.execPath, ['--trace-deprecation', entry], { cwd: appDir });
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  const fail = (msg) => {
    throw new Error(`${msg}\n--- app output ---\n${log}`);
  };

  try {
    for (let i = 0; i < 100 && !/LISTENING \d+/.test(log) && child.exitCode === null; i++) {
      await sleep(100);
    }
    const port = (log.match(/LISTENING (\d+)/) || [])[1];
    if (!port) fail('The app did not start.');
    const base = `http://127.0.0.1:${port}`;
    console.log('OK  app loads the package and starts');

    // A 1x1 PNG.
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
    const fd = new FormData();
    fd.append('file', new Blob([png], { type: 'image/png' }), 'pixel.png');
    const up = await fetch(`${base}/upload_image`, { method: 'POST', body: fd });
    const upBody = await up.text();
    if (up.status !== 200) fail(`Upload failed: ${up.status} ${upBody}`);
    const link = JSON.parse(upBody).link;
    if (!existsSync(join(appDir, link))) fail(`Upload reported ${link}, but the app has no such file.`);
    const served = await fetch(base + link);
    if (served.status !== 200) fail(`The uploaded image is not served back: ${served.status}`);
    console.log(`OK  image upload saved ${link} in the app and it is served back`);

    const del = await fetch(`${base}/delete_image`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ src: link })
    });
    if (del.status !== 200 || existsSync(join(appDir, link))) fail(`Delete failed: ${del.status} ${await del.text()}`);
    console.log('OK  image delete removed the file');

    const s3 = await (await fetch(`${base}/get_amazon`)).json();
    if (s3.region !== 's3-eu-west-1' || !/^[0-9a-f]{64}$/.test(s3.params['x-amz-signature'])) {
      fail(`Unexpected S3 signing result: ${JSON.stringify(s3)}`);
    }
    console.log('OK  S3 signing returned a signature');

    const comment = { id: 'smoke-1', authorName: 'Smoke', text: 'Saved through the packed package' };
    const post = await fetch(`${base}/collab/smoke-doc/comments`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(comment)
    });
    if (post.status >= 300) fail(`Saving a collaboration comment failed: ${post.status} ${await post.text()}`);
    const rows = await (await fetch(`${base}/collab/smoke-doc/comments`)).json();
    if (!Array.isArray(rows) || !rows.some((r) => r.id === 'smoke-1' && r.text === comment.text)) {
      fail(`The saved comment did not come back: ${JSON.stringify(rows)}`);
    }
    console.log('OK  collaboration storage saved and read a comment (better-sqlite3)');

    if (/DeprecationWarning|Error/.test(log)) {
      fail('The app printed a deprecation warning or an error.');
    }
    console.log('OK  no deprecation warnings or errors');
  } finally {
    child.kill();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const packageFile = resolve(args.package);
  const work = resolve(args.work || mkdtempSync(join(tmpdir(), 'froala-node-sdk-smoke-')));
  const appDir = join(work, `app-${args.module}`);
  rmSync(appDir, { recursive: true, force: true });
  mkdirSync(appDir, { recursive: true });

  const pkg = {
    name: `smoke-app-${args.module}`,
    private: true,
    type: args.module === 'esm' ? 'module' : 'commonjs',
    // What the README asks of apps on npm 12 or later. Older npm ignores it.
    allowScripts: { 'better-sqlite3': true }
  };
  writeFileSync(join(appDir, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');

  // No --force: an engines or peer mismatch should show up here.
  const out = run(`npm install --no-audit --no-fund express@${EXPRESS_VERSION} "${packageFile}"`, appDir);
  console.log(out.trim());
  if (/install scripts blocked|install-scripts/i.test(out)) {
    throw new Error('npm skipped an install script, so a native module is not built.');
  }
  console.log(run('npm ls wysiwyg-editor-node-sdk better-sqlite3 sharp express', appDir).trim());

  const entry = args.module === 'esm' ? 'app.mjs' : 'app.js';
  writeFileSync(join(appDir, entry), args.module === 'esm' ? ESM_APP : CJS_APP);

  console.log(`\nNode ${process.version}, npm ${run('npm -v', appDir).trim()}, ${args.module.toUpperCase()} app:`);
  await checkApp(appDir, entry);
  console.log(`\nNode ${process.version} (${args.module}): all checks passed.`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
