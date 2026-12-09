/* eslint-disable @typescript-eslint/no-require-imports -- Native Node test for a CommonJS maintenance script. */
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { Client } = require('pg');
const { parse } = require('dotenv');
const { clearMenuMetadata } = require('../scripts/clear-menu-metadata.cjs');

test('clear only current menu SKU/notes; preserve inventory, history, dates, recipe, prices and photos', async () => {
  const { DATABASE_URL: connectionString } = parse(fs.readFileSync('.env'));
  assert.ok(['localhost', '127.0.0.1'].includes(new URL(connectionString).hostname));
  const client = new Client({ connectionString });
  const schema = 'menu_cleanup_' + randomUUID().replaceAll('-', '');
  const backupFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pantau-menu-test-')), 'before.jsonl');
  await client.connect();
  try {
    await client.query(`CREATE SCHEMA "${schema}";
      CREATE TABLE "${schema}"."InventoryItem" (id text PRIMARY KEY, "organizationId" text,
        "isMenuItem" boolean, name text, sku text, notes text, "createdAt" timestamp,
        "updatedAt" timestamp, "imageUrl" text, "sellPrice" numeric);
      CREATE TABLE "${schema}"."RecipeItem" (id text PRIMARY KEY, "parentItemId" text, quantity numeric);
      CREATE TABLE "${schema}"."AuditLog" (id text PRIMARY KEY, after jsonb);
      INSERT INTO "${schema}"."InventoryItem" VALUES
        ('menu-a','org-a',true,'Burger','SKU-1','internal note','2020-01-01 00:00:00.123456','2020-02-01','/uploads/photo.png',60000.1256789),
        ('menu-b','org-b',true,'Tea','SKU-2','another note','2020-01-01','2020-02-01',NULL,10000),
        ('already-empty','org-a',true,'Water',NULL,NULL,'2020-01-01','2020-02-01',NULL,5000),
        ('ingredient','org-a',false,'Patty','KEEP-SKU','keep ingredient note','2020-01-01','2020-02-01','/uploads/ingredient.png',NULL);
      INSERT INTO "${schema}"."RecipeItem" VALUES ('recipe','menu-a',0.123456789012345678);
      INSERT INTO "${schema}"."AuditLog" VALUES ('audit','{"sku":"SKU-1","notes":"original history"}');`);
    const snapshot = async () => (await client.query(`SELECT jsonb_agg(to_jsonb(t) ORDER BY id)::text AS data FROM "${schema}"."InventoryItem" t`)).rows[0].data;
    const before = await snapshot();
    const dry = await clearMenuMetadata(client, { schema });
    assert.equal(dry.changedRows, 2);
    assert.equal(await snapshot(), before, 'dry run rolls back');
    const applied = await clearMenuMetadata(client, { schema, apply: true, backupFile });
    assert.deepEqual([applied.menus, applied.skuToClear, applied.notesToClear, applied.changedRows, applied.unexpectedDifferences], [3, 2, 2, 2, 0]);
    const rows = JSON.parse(await snapshot());
    const expected = JSON.parse(before).map(row => row.isMenuItem ? { ...row, sku: null, notes: null } : row);
    assert.deepEqual(rows, expected);
    assert.equal(fs.statSync(backupFile).mode & 0o777, 0o600);
    assert.ok(fs.readFileSync(backupFile, 'utf8').includes('0.123456789012345678'));
    assert.equal((await clearMenuMetadata(client, { schema })).changedRows, 0, 'idempotent');
    await assert.rejects(clearMenuMetadata(client, { schema, apply: true }), /requires a private backup/);
    assert.deepEqual(JSON.parse(await snapshot()), expected);
  } finally {
    await client.query(`DROP SCHEMA "${schema}" CASCADE`);
    await client.end();
  }
});
