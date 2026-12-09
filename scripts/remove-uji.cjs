/* eslint-disable @typescript-eslint/no-require-imports -- Standalone Node CommonJS maintenance script. */
// Explicit, one-off maintenance. Never imported by the app or run during deploy.
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const { parse } = require('dotenv');
const { parseArgs } = require('node:util');

const quote = value => '"' + value.replaceAll('"', '""') + '"';
const literal = value => "'" + value.replaceAll("'", "''") + "'";
const textFields = new Set([
  'name', 'category', 'unit', 'packUnit', 'description', 'notes', 'note', 'title',
  'message', 'address', 'supplier', 'contactPerson', 'receiptWifiName',
  'receiptFooterText', 'outputName', 'outputUnit', 'withoutConfirmationReason',
  'supplierItemName', 'purchaseUnit', 'manualConfirmNote', 'lastMessageError',
  'providerStatusRaw', 'providerStateRaw', 'lastReminderError', 'resolutionNote',
  'inputUnit', 'baseUnit', 'supplierLastMessage', 'senderName', 'processingNote',
  'lastError', 'batchNumber', 'approvalNotes', 'receiptNotes', 'varianceResolution',
  'notificationError', 'shift', 'reviewNotes', 'orderNumber', 'shiftNumber',
  'tableNumber', 'customerName', 'discountLabel', 'voidReason', 'groupName',
  'optionName', 'label',
]);
const helperSql = fs.readFileSync(path.join(__dirname, 'remove-uji-functions.sql'), 'utf8');
const notificationMigration = fs.readFileSync(path.join(__dirname,
  '../prisma/migrations/20261128020000_notification_events/migration.sql'), 'utf8');
const notificationBody = notificationMigration.split('LANGUAGE plpgsql AS $$')[1].split('$$;')[0].trim();

async function reviewTriggersAndRules(client, schema) {
  const triggers = (await client.query(`
    SELECT c.relname AS table_name, t.tgname, t.tgenabled, p.prosrc,
           pg_get_triggerdef(t.oid) AS definition
    FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE n.nspname = $1 AND NOT t.tgisinternal ORDER BY c.relname, t.tgname`, [schema])).rows;
  for (const trigger of triggers) {
    if (trigger.tgname !== 'pantau_notification_change' || trigger.tgenabled !== 'O'
        || trigger.prosrc.trim() !== notificationBody || !trigger.definition.includes(' AFTER ')) {
      throw new Error(`Unreviewed trigger: ${trigger.table_name}.${trigger.tgname}`);
    }
  }
  const rules = (await client.query('SELECT tablename, rulename FROM pg_rules WHERE schemaname = $1', [schema])).rows;
  if (rules.length) throw new Error('Unreviewed database rules');
  return triggers.length;
}

async function cleanDatabase(client, { schema = 'public', apply = false, backupFile } = {}) {
  await client.query('BEGIN');
  try {
    await client.query("SET LOCAL lock_timeout = '5s'; SET LOCAL statement_timeout = '120s'");
    const tables = (await client.query(`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = $1 AND table_type = 'BASE TABLE' ORDER BY table_name`, [schema])).rows.map(t => t.table_name);
    if (!tables.length) throw new Error('No tables found');
    // Reads can continue. Prevent concurrent writes/DDL during the comparison.
    await client.query(`LOCK TABLE ${tables.map(t => `${quote(schema)}.${quote(t)}`).join(', ')} IN SHARE ROW EXCLUSIVE MODE`);
    const reviewedTriggers = await reviewTriggersAndRules(client, schema);
    const columns = (await client.query(`
      SELECT c.table_name, c.column_name, c.data_type,
        EXISTS (SELECT 1 FROM information_schema.key_column_usage k
          JOIN information_schema.table_constraints t USING (constraint_catalog, constraint_schema, constraint_name)
          WHERE k.table_schema = c.table_schema AND k.table_name = c.table_name
            AND k.column_name = c.column_name AND t.constraint_type IN ('PRIMARY KEY', 'FOREIGN KEY')) AS identifier
      FROM information_schema.columns c WHERE c.table_schema = $1 ORDER BY c.table_name, c.ordinal_position`, [schema])).rows;
    const eligible = table => columns.filter(c => c.table_name === table && !c.identifier
      && ((['text', 'character varying'].includes(c.data_type) && textFields.has(c.column_name))
        || ['json', 'jsonb'].includes(c.data_type)));
    const names = table => `ARRAY[${eligible(table).map(c => literal(c.column_name)).join(',')}]::text[]`;
    await client.query(helperSql);
    const selectRows = tables.map(table => `SELECT ${literal(table)} AS table_name, to_jsonb(t) AS data
      FROM ${quote(schema)}.${quote(table)} t`).join(' UNION ALL ');
    const selectExpected = tables.map(table => `SELECT ${literal(table)} AS table_name, to_jsonb(t) AS data,
      pg_temp.pantau_clean_row(to_jsonb(t), ${names(table)}) AS expected
      FROM ${quote(schema)}.${quote(table)} t`).join(' UNION ALL ');
    await client.query(`CREATE TEMP TABLE pantau_cleanup_before ON COMMIT DROP AS ${selectExpected}`);
    const changes = (await client.query(`SELECT table_name, count(*)::int AS rows
      FROM pantau_cleanup_before WHERE data IS DISTINCT FROM expected GROUP BY table_name ORDER BY table_name`)).rows;
    const fields = (await client.query(`SELECT table_name, e.key AS field, count(*)::int AS rows
      FROM pantau_cleanup_before b CROSS JOIN LATERAL jsonb_each(b.data) e
      WHERE e.value IS DISTINCT FROM b.expected -> e.key GROUP BY table_name, e.key ORDER BY table_name, e.key`)).rows;
    const preserved = (await client.query(`SELECT table_name, e.key AS field, count(*)::int AS rows
      FROM pantau_cleanup_before b CROSS JOIN LATERAL jsonb_each(b.expected) e
      WHERE e.value::text ~* $1 GROUP BY table_name, e.key ORDER BY table_name, e.key`, ['\\muji\\M'])).rows;
    const totalRows = Number((await client.query('SELECT count(*) AS n FROM pantau_cleanup_before')).rows[0].n);
    if (apply && !backupFile) throw new Error('Apply requires a private backup file');
    if (backupFile) {
      const snapshot = (await client.query('SELECT table_name, data::text FROM pantau_cleanup_before ORDER BY table_name')).rows;
      fs.mkdirSync(path.dirname(backupFile), { recursive: true, mode: 0o700 });
      fs.writeFileSync(backupFile, snapshot.map(r => `{"table":${JSON.stringify(r.table_name)},"data":${r.data}}\n`).join(''), { flag: 'wx', mode: 0o600 });
    }
    // Even the default dry run exercises the actual UPDATEs, then rolls back.
    const updates = changes.map(({ table_name: table }) => {
      const cleaned = `pg_temp.pantau_clean_row(to_jsonb(t), ${names(table)})`;
      const assignments = eligible(table).map(c => `${quote(c.column_name)} = ${
        c.data_type === 'jsonb' ? `(${cleaned} -> ${literal(c.column_name)})`
          : c.data_type === 'json' ? `(${cleaned} -> ${literal(c.column_name)})::json`
            : `(${cleaned} ->> ${literal(c.column_name)})`}`);
      return `UPDATE ${quote(schema)}.${quote(table)} t SET ${assignments.join(', ')} WHERE to_jsonb(t) IS DISTINCT FROM ${cleaned}`;
    });
    if (updates.length) await client.query(updates.join(';\n'));
    await client.query(`CREATE TEMP TABLE pantau_cleanup_after ON COMMIT DROP AS ${selectRows}`);
    const mismatches = Number((await client.query(`SELECT count(*) AS n FROM (
      (SELECT table_name, expected FROM pantau_cleanup_before EXCEPT ALL SELECT table_name, data FROM pantau_cleanup_after)
      UNION ALL
      (SELECT table_name, data FROM pantau_cleanup_after EXCEPT ALL SELECT table_name, expected FROM pantau_cleanup_before)
    ) diff`)).rows[0].n);
    if (mismatches) throw new Error(`Verification failed: ${mismatches} unexpected row differences; rolling back`);
    await client.query(apply ? 'COMMIT' : 'ROLLBACK');
    return { mode: apply ? 'committed' : 'dry-run-rolled-back', tables: tables.length, totalRows,
      reviewedTriggers, changedRows: changes.reduce((n, t) => n + t.rows, 0), changes, fields,
      preserved, unexpectedDifferences: mismatches, backupFile };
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
    console.log(JSON.stringify({ host: target.hostname, ...await cleanDatabase(client, {
      apply: values.apply, backupFile: values.backup && path.resolve(values.backup),
    }) }, null, 2));
  } finally { await client.end(); }
}

module.exports = { cleanDatabase, helperSql, reviewTriggersAndRules };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
