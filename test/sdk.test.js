// S3 signing, delete and the collaboration database, on whichever Node runs the suite.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const os = require('os');

const FroalaEditor = require('../lib/froalaEditor.js');
const collabDb = require('../lib/collab_db.js');

const warnings = [];
process.on('warning', (w) => warnings.push(`${w.name}: ${w.message}`));

// Delete resolves paths against require.main, which is this file under node --test.
const DEL = path.join(__dirname, 'uploads-delete');
fs.mkdirSync(DEL, { recursive: true });
after(() => fs.rmSync(DEL, { recursive: true, force: true }));

const CONFIG = {
  bucket: 'froala-bucket',
  region: 'eu-west-1',
  keyStart: 'uploads/',
  acl: 'public-read',
  accessKey: 'AKIDEXAMPLE',
  secretKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY'
};

test('S3.getHash signs the policy with AWS Signature V4', () => {
  const hash = FroalaEditor.S3.getHash(Object.assign({}, CONFIG));
  const p = hash.params;

  assert.strictEqual(hash.bucket, 'froala-bucket');
  assert.strictEqual(hash.region, 's3-eu-west-1');
  assert.strictEqual(hash.keyStart, 'uploads/');
  assert.strictEqual(p.acl, 'public-read');
  assert.strictEqual(p['x-amz-algorithm'], 'AWS4-HMAC-SHA256');

  const day = p['x-amz-date'].slice(0, 8);
  assert.match(p['x-amz-date'], /^\d{8}T000000Z$/);
  assert.strictEqual(p['x-amz-credential'], `AKIDEXAMPLE/${day}/eu-west-1/s3/aws4_request`);

  const policy = JSON.parse(Buffer.from(p.policy, 'base64').toString('utf8'));
  const expires = Date.parse(policy.expiration) - Date.now();
  assert.ok(expires > 4 * 60 * 1000 && expires <= 5 * 60 * 1000, `policy expires in ${expires} ms`);
  assert.deepStrictEqual(policy.conditions[0], { bucket: 'froala-bucket' });
  assert.deepStrictEqual(policy.conditions[7], ['starts-with', '$key', 'uploads/']);

  // Recompute the signature independently of lib/s3.js.
  const sign = (key, data) => crypto.createHmac('sha256', key).update(data).digest();
  let key = sign('AWS4' + CONFIG.secretKey, day);
  for (const part of ['eu-west-1', 's3', 'aws4_request']) {
    key = sign(key, part);
  }
  assert.strictEqual(p['x-amz-signature'], sign(key, p.policy).toString('hex'));
});

test("S3.getHash maps the default region to 's3'", () => {
  for (const region of [undefined, 's3', 'us-east-1']) {
    const hash = FroalaEditor.S3.getHash(Object.assign({}, CONFIG, { region }));
    assert.strictEqual(hash.region, 's3');
    assert.match(hash.params['x-amz-credential'], /\/us-east-1\/s3\/aws4_request$/);
  }
});

for (const kind of ['File', 'Image', 'Video']) {
  test(`${kind}.delete removes the file`, async () => {
    const file = path.join(DEL, `${kind}.bin`);
    fs.writeFileSync(file, 'x');
    const err = await new Promise((done) => FroalaEditor[kind].delete(`/uploads-delete/${kind}.bin`, done));
    assert.ifError(err);
    assert.strictEqual(fs.existsSync(file), false);
  });
}

test('delete of a missing file reports the error', async () => {
  const err = await new Promise((done) => FroalaEditor.File.delete('/uploads-delete/missing.bin', done));
  assert.strictEqual(err && err.code, 'ENOENT');
});

test('the collaboration database opens (better-sqlite3 native build)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'froala-collab-'));
  const db = collabDb.getDb(path.join(dir, 'collab.db'));
  assert.strictEqual(db.pragma('journal_mode', { simple: true }), 'wal');
  assert.match(db.prepare('select sqlite_version() as v').get().v, /^3\./);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('nothing above raised a Node deprecation warning', () => {
  assert.deepStrictEqual(warnings, []);
});
