const { database } = require('../lib/database');

function validLedger(state) {
  const text = x => typeof x === 'string' && x.length <= 20000;
  const number = x => (typeof x === 'number' && Number.isFinite(x)) ||
    (typeof x === 'string' && x.length <= 40 && (x === '' || Number.isFinite(Number(x))));
  const id = x => typeof x === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(x);
  const fields = (x, names) => x && names.every(k => text(x[k]));
  return state && Array.isArray(state.rows) && Array.isArray(state.cats) &&
    number(state.budget) &&
    state.cats.every(c => c && text(c.name) && number(c.budget)) &&
    state.rows.every(r => fields(r, ['date','cat','item','phase','vendor','unit','bill','due','notes']) &&
      id(r.id) && number(r.qty) && number(r.rate) && Array.isArray(r.pays) &&
      r.pays.every(p => fields(p, ['date','mode','note']) && id(p.id) && number(p.amt))) &&
    new Set(state.rows.map(r => r.id)).size === state.rows.length;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  // Preview deployments must never modify the production ledger.
  if (process.env.VERCEL_ENV === 'preview') {
    return res.status(503).json({ error: 'Shared ledger is available in production only' });
  }
  if (!['GET', 'PUT'].includes(req.method)) {
    res.setHeader('Allow', 'GET, PUT');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  // Browser writes must come from the same site.
  if (req.method === 'PUT' && (!req.headers.origin ||
      new URL(req.headers.origin).host !== req.headers.host)) {
    return res.status(403).json({ error: 'Invalid origin' });
  }
  try {
    const db = database();
    if (req.method === 'GET') {
      const result = await db.query('select state, revision from public.construction_ledger where id = true');
      if (!result.rows.length) throw new Error('Ledger is not initialized');
      return res.status(200).json({ state: result.rows[0].state, version: String(result.rows[0].revision) });
    }
    const { state, version } = req.body || {};
    if (!validLedger(state) ||
        !/^\d+$/.test(String(version)) || JSON.stringify(state).length > 3000000) {
      return res.status(400).json({ error: 'Invalid ledger' });
    }
    const result = await db.query(
      'update public.construction_ledger set state = $1::jsonb, revision = revision + 1, updated_at = now() where id = true and revision = $2::bigint returning revision',
      [JSON.stringify(state), String(version)]
    );
    if (!result.rows.length) return res.status(409).json({ error: 'The shared ledger changed' });
    return res.status(200).json({ version: String(result.rows[0].revision) });
  } catch (error) {
    console.error('Ledger database request failed', error.code || error.message);
    return res.status(503).json({ error: 'Shared database unavailable' });
  }
};
