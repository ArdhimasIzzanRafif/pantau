/* eslint-disable @typescript-eslint/no-require-imports -- Native Node test for a CommonJS maintenance script. */
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Client } = require('pg');
const { parse } = require('dotenv');
const { randomUUID } = require('node:crypto');
const { cleanDatabase } = require('../scripts/remove-uji.cjs');

// Uses a disposable schema in a LOCAL database; never accepts production URLs.
test('cleanup preserves every other value, dates, IDs, attachments and row counts', async () => {
  const env = parse(fs.readFileSync('.env'));
  const connectionString = env.DATABASE_URL;
  assert.ok(['localhost', '127.0.0.1'].includes(new URL(connectionString).hostname));
  const client = new Client({ connectionString });
  const schema = 'text_cleanup_' + randomUUID().replaceAll('-', '');
  const backupFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pantau-cleanup-test-')), 'before.jsonl');
  await client.connect();
  try {
    await client.query(`CREATE SCHEMA "${schema}";
      CREATE TABLE "${schema}"."Sample" (
        id text PRIMARY KEY, name text, notes text, "orderNumber" text UNIQUE,
        "createdAt" timestamp, "receivedAt" timestamp, "periodStart" timestamp,
        "periodEnd" timestamp, "imageUrl" text, "updatedAt" timestamp, quantity numeric, payload jsonb);
      CREATE TABLE "${schema}"."Untouched" (id text PRIMARY KEY, amount numeric)`);
    const payload = { name: 'UjI produk', sourceOrganizationName: '[UJI] Bisnis',
      id: 'uji-record', created_at: '2020-01-02T03:04:05.123456Z',
      sourceFiles: ['UJI.csv', '[].csv'], attachmentName: 'UJI.pdf', imageUrl: '/uploads/[]UJI.png',
      email: 'uji@example.com', assumptions: ['asumsi UJI'],
      nested: { notes: 'uji', quantity: 12.25, emptyList: [], literalMarker: '[]' } };
    await client.query(`INSERT INTO "${schema}"."Sample" VALUES
      ($1,$2,$3,$4,'2020-01-02 03:04:05.123456','2020-02-03 00:00:00.654321',
       '2020-01-01','2020-03-01',$5,'2020-01-02',123456789012345678.123456789,$6)`,
    ['uji-record', '[UjI] Produk', 'uji UJI Uji uJi\n pengujian menguji diuji Fuji uji_1 uji2 éuji ujié; https://example.com/uji/[] uji@example.com []',
      'UJI-001', '/uploads/UJI.png', payload]);
    await client.query(`INSERT INTO "${schema}"."Untouched" VALUES ('keep', 123456789012345678.123456789)`);
    const snapshot = () => client.query(`SELECT to_jsonb(t)::text AS data FROM "${schema}"."Sample" t`);
    const original = (await snapshot()).rows[0].data;
    const dry = await cleanDatabase(client, { schema });
    assert.equal(dry.mode, 'dry-run-rolled-back');
    assert.equal(dry.changedRows, 1);
    assert.equal((await snapshot()).rows[0].data, original);
    const result = await cleanDatabase(client, { schema, apply: true, backupFile });
    assert.equal(result.unexpectedDifferences, 0);
    assert.equal(result.totalRows, 2);
    assert.equal(result.changedRows, 1);
    assert.equal(fs.statSync(backupFile).mode & 0o777, 0o600);
    assert.ok(fs.readFileSync(backupFile, 'utf8').includes('123456789012345678.123456789'));
    const cleanedRaw = (await snapshot()).rows[0].data;
    const cleaned = JSON.parse(cleanedRaw);
    assert.equal(cleaned.id, 'uji-record');
    assert.equal(cleaned.name, ' Produk');
    assert.equal(cleaned.orderNumber, '-001');
    assert.equal(cleaned.notes, '   \n pengujian menguji diuji Fuji uji_1 uji2 éuji ujié; https://example.com/uji/[] uji@example.com ');
    assert.equal(cleaned.payload.name, ' produk');
    assert.equal(cleaned.payload.sourceOrganizationName, ' Bisnis');
    assert.deepEqual(cleaned.payload.nested.emptyList, []);
    assert.equal(cleaned.payload.nested.literalMarker, '');
    assert.deepEqual(cleaned.payload.assumptions, ['asumsi ']);
    for (const key of ['id', 'created_at', 'sourceFiles', 'attachmentName', 'imageUrl', 'email']) {
      assert.deepEqual(cleaned.payload[key], payload[key]);
    }
    const second = await cleanDatabase(client, { schema });
    assert.equal(second.changedRows, 0, 'idempotent');
    await client.query(`INSERT INTO "${schema}"."Sample" (id, "orderNumber") VALUES ('collision', 'UJI-001')`);
    await assert.rejects(cleanDatabase(client, { schema }), /duplicate key/);
    assert.equal((await client.query(`SELECT count(*)::int AS n FROM "${schema}"."Sample" WHERE "orderNumber" = 'UJI-001'`)).rows[0].n, 1);
    await client.query(`DELETE FROM "${schema}"."Sample" WHERE id = 'collision'`);
    await client.query(`CREATE FUNCTION "${schema}".tamper() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN NEW."createdAt" := now(); RETURN NEW; END $$;
      CREATE TRIGGER tamper BEFORE UPDATE ON "${schema}"."Sample" FOR EACH ROW EXECUTE FUNCTION "${schema}".tamper()`);
    await assert.rejects(cleanDatabase(client, { schema }), /Unreviewed trigger/);
    assert.equal((await snapshot()).rows[0].data, cleanedRaw);
  } finally {
    await client.query(`DROP SCHEMA "${schema}" CASCADE`);
    await client.end();
  }
});

test('every application text source is free of the standalone word', () => {
  const matches = [];
  function scan(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory() && !['generated', 'uploads'].includes(entry.name)) scan(file);
      else if (/\.(tsx?|jsx?|html|json|svg|dart)$/.test(entry.name)) {
        // Comments are outside the text presented by the application.
        const source = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
        if (/(?<![\p{L}\p{N}_])uji(?![\p{L}\p{N}_])/iu.test(source)) matches.push(file);
      }
    }
  }
  for (const directory of ['src', 'public', 'mobile/lib']) scan(directory);
  assert.deepEqual(matches, []);
});
