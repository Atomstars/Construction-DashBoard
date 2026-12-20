const fs = require('fs');
const vm = require('vm');
const path = require('path');
const { database } = require('../lib/database');

async function main() {
  const html = fs.readFileSync(path.join(__dirname, '..', 'house_construction_ledger_1.html'), 'utf8');
  const constants = html.slice(html.indexOf('const DEF_CATS='), html.indexOf('const seedRows='));
  const seed = JSON.parse(vm.runInNewContext(constants +
    '\nJSON.stringify({cats:DEF_CATS.map(name=>({name,budget:""})),rows:CSV_SEED,budget:3200000})'));
  const db = database();
  const client = await db.connect();
  try {
    await client.query('begin');
    await client.query(`create table if not exists public.construction_ledger (
      id boolean primary key default true check (id),
      state jsonb not null,
      revision bigint not null default 1,
      updated_at timestamptz not null default now()
    )`);
    await client.query('alter table public.construction_ledger enable row level security');
    await client.query('revoke all on public.construction_ledger from public, anon, authenticated');
    await client.query('insert into public.construction_ledger (id, state) values (true, $1::jsonb) on conflict (id) do nothing', [JSON.stringify(seed)]);
    await client.query('commit');
    console.log('Ledger table initialized without replacing existing data.');
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
    await db.end();
  }
}
main().catch(error => { console.error(error.code || error.message); process.exitCode = 1; });
