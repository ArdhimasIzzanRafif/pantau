/* eslint-disable @typescript-eslint/no-require-imports -- Standalone Node CommonJS maintenance script. */
// Explicit one-off operation; no schema, application UI or audit-history changes.
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { Client } = require('pg');
const { parse } = require('dotenv');
const { reviewTriggersAndRules } = require('./remove-uji.cjs');
const quote = value => '"' + value.replaceAll('"', '""') + '"';
const literal = value => "'" + value.replaceAll("'", "''") + "'";

async function clearMenuMetadata(client, { schema = 'public', apply = false, backupFile } = {}) {
  await client.query('BEGIN');
  try {
    await client.query("SET LOCAL lock_timeout = '5s'; SET LOCAL statement_timeout = '120s'");
    const tables = (await client.query(`SELECT table_name FROM information_schema.tables
      WHERE table_schema = $1 AND table_type = 'BASE TABLE' ORDER BY table_name`, [schema])).rows.map(r => r.table_name);
    if (!tables.includes('InventoryItem')) throw new Error('InventoryItem table not found');
    await client.query(`LOCK TABLE ${tables.map(t => `${quote(schema)}.${quote(t)}`).join(', ')} IN SHARE ROW EXCLUSIVE MODE`);
    const reviewedTriggers = await reviewTriggersAndRules(client, schema);
    const selectRows = tables.map(table => `SELECT ${literal(table)} AS table_name, to_jsonb(t) AS data
      FROM ${quote(schema)}.${quote(table)} t`).join(' UNION ALL ');
    const selectExpected = tables.map(table => `SELECT ${literal(table)} AS table_name, to_jsonb(t) AS data,
      ${table === 'InventoryItem'
        ? `CASE WHEN t."isMenuItem" THEN to_jsonb(t) || '{"sku":null,"notes":null}'::jsonb ELSE to_jsonb(t) END`
        : 'to_jsonb(t)'} AS expected FROM ${quote(schema)}.${quote(table)} t`).join(' UNION ALL ');
    await client.query(`CREATE TEMP TABLE pantau_menu_before ON COMMIT DROP AS ${selectExpected}`);
    const counts = (await client.query(`SELECT count(*)::int AS menus,
      count(*) FILTER (WHERE sku IS NOT NULL)::int AS "skuToClear",
      count(*) FILTER (WHERE notes IS NOT NULL)::int AS "notesToClear"
      FROM ${quote(schema)}."InventoryItem" WHERE "isMenuItem"`)).rows[0];
    const totalRows = Number((await client.query('SELECT count(*) AS n FROM pantau_menu_before')).rows[0].n);
    if (apply && !backupFile) throw new Error('Apply requires a private backup file');
    if (backupFile) {
      const rows = (await client.query('SELECT table_name, data::text FROM pantau_menu_before ORDER BY table_name')).rows;
      fs.mkdirSync(path.dirname(backupFile), { recursive: true, mode: 0o700 });
      fs.writeFileSync(backupFile, rows.map(r => `{"table":${JSON.stringify(r.table_name)},"data":${r.data}}\n`).join(''),
        { flag: 'wx', mode: 0o600 });
    }
    const updated = await client.query(`UPDATE ${quote(schema)}."InventoryItem" SET sku = NULL, notes = NULL
      WHERE "isMenuItem" AND (sku IS NOT NULL OR notes IS NOT NULL)`);
    await client.query(`CREATE TEMP TABLE pantau_menu_after ON COMMIT DROP AS ${selectRows}`);
    const differences = Number((await client.query(`SELECT count(*) AS n FROM (
      (SELECT table_name, expected FROM pantau_menu_before EXCEPT ALL SELECT table_name, data FROM pantau_menu_after)
      UNION ALL
      (SELECT table_name, data FROM pantau_menu_after EXCEPT ALL SELECT table_name, expected FROM pantau_menu_before)
    ) differences`)).rows[0].n);
    if (differences) throw new Error(`Verification failed: ${differences} unexpected differences; rolling back`);
    await client.query(apply ? 'COMMIT' : 'ROLLBACK');
    return { mode: apply ? 'committed' : 'dry-run-rolled-back', tables: tables.length, totalRows,
      ...counts, changedRows: updated.rowCount, reviewedTriggers, unexpectedDifferences: differences, backupFile };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function main() {
  const { values } = parseArgs({ options: {
    'env-file': { type: 'string' }, 'expected-host': { type: 'string' },
    apply: { type: 'boolean', default: false }, backup: { type: 'string' },
  } });
  if (!values['env-file'] || !values['expected-host']) throw new Error('--env-file and --expected-host are required');
  const env = parse(fs.readFileSync(values['env-file']));
  const connectionString = env.DIRECT_URL || env.DATABASE_URL;
  const target = new URL(connectionString);
  if (target.hostname !== values['expected-host']) throw new Error('Database hostname does not match expected host');
  if (!['verify-full', 'verify-ca'].includes(target.searchParams.get('sslmode'))
      && !['localhost', '127.0.0.1'].includes(target.hostname)) throw new Error('Verified database TLS required');
  const client = new Client({ connectionString, connectionTimeoutMillis: 10000 });
  try {
    await client.connect();
    console.log(JSON.stringify(await clearMenuMetadata(client, {
      apply: values.apply, backupFile: values.backup && path.resolve(values.backup),
    }), null, 2));
  } finally { await client.end(); }
}

module.exports = { clearMenuMetadata };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
