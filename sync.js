(() => {
  const draftKey = 'houseApp.cloudDraft';
  const backupKey = 'houseApp.preCloudBackup';
  const clone = x => JSON.parse(JSON.stringify(x));
  const canonical = x => {
    if (Array.isArray(x)) return x.map(canonical);
    if (x && typeof x === 'object') return Object.fromEntries(Object.keys(x).sort().map(k => [k, canonical(x[k])]));
    return x;
  };
  const equal = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
  const read = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
  const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
  const remove = key => { try { localStorage.removeItem(key); } catch {} };
  const badge = document.createElement('div');
  badge.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:10000;background:#17243b;color:white;border-radius:10px;padding:9px 12px;font:13px/1.4 system-ui;box-shadow:0 3px 12px #0003;max-width:min(350px,90vw)';
  document.body.appendChild(badge);
  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;background:var(--bg,#f4f6fa);display:grid;place-items:center;font:16px system-ui;color:var(--ink,#17243b)';
  overlay.textContent = 'Loading shared ledger…';
  document.body.appendChild(overlay);
  function status(message, actions = []) {
    badge.replaceChildren(document.createTextNode(message));
    if (read(backupKey) && !conflict && !actions.some(([label]) => label === 'Local backup')) {
      actions = [...actions, ['Local backup', () => {
        const state = read(backupKey);
        if (state) dl('house-ledger-local-backup.json', JSON.stringify(state, null, 2), 'application/json');
      }]];
    }
    for (const [label, fn] of actions) {
      const button = document.createElement('button');
      button.textContent = label;
      button.style.cssText = 'margin:5px 0 0 6px;border:0;border-radius:5px;padding:4px 7px;background:#fff;color:#17243b;cursor:pointer;font:inherit';
      button.onclick = fn;
      badge.appendChild(button);
    }
  }
  let base = null, version = null, busy = false, timer, conflict = null, ready = false, retryDelay = 500;
  const editing = () => !!document.querySelector('dialog[open]') ||
    !!document.activeElement?.matches('input,textarea,select,[contenteditable="true"]');
  async function request(method, body) {
    const response = await fetch('/api/ledger', {
      method, cache: 'no-store',
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
    });
    if (response.status === 409) return null;
    if (response.status === 400) throw new Error('Invalid ledger data');
    if (!response.ok) throw new Error('Shared database unavailable');
    return response.json();
  }
  function persistDraft() {
    if (base && !equal(S, base)) write(draftKey, { base, version, state: S });
    else remove(draftKey);
  }
  function displayState(state) {
    S = clone(state);
    write(KEY, S);
    rerender();
  }
  function merge(original, local, remote) {
    let failed = false;
    function value(b, l, r) {
      if (equal(l, b)) return r;
      if (equal(r, b) || equal(l, r)) return l;
      failed = true;
      return l;
    }
    function list(b, l, r, key) {
      const bm = new Map(b.map(x => [key(x), x]));
      const lm = new Map(l.map(x => [key(x), x]));
      const rm = new Map(r.map(x => [key(x), x]));
      const keys = new Set([...rm.keys(), ...lm.keys(), ...bm.keys()]);
      return [...keys].map(k => value(bm.get(k), lm.get(k), rm.get(k))).filter(x => x !== undefined);
    }
    const state = {
      rows: list(original.rows, local.rows, remote.rows, x => x.id),
      cats: list(original.cats, local.cats, remote.cats, x => x.name),
      budget: value(original.budget, local.budget, remote.budget)
    };
    return failed ? null : state;
  }
  function showConflict(remote) {
    conflict = remote;
    persistDraft();
    status('Conflicting edits. Download a backup before choosing.', [
      ['Backup', backup],
      ['Use shared', () => {
        if (!confirm('Discard your local changes and use the shared ledger?')) return;
        base = clone(conflict.state); version = conflict.version;
        displayState(base); conflict = null; remove(draftKey); status('Shared ledger synced');
      }],
      ['Keep mine', () => {
        if (!confirm('Replace the shared ledger with your local version?')) return;
        base = clone(conflict.state); version = conflict.version; conflict = null;
        persistDraft(); schedule();
      }]
    ]);
  }
  function reconcile(remote) {
    const merged = merge(base, S, remote.state);
    if (!merged) { showConflict(remote); return false; }
    base = clone(remote.state); version = remote.version;
    displayState(merged); persistDraft();
    return true;
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(flush, retryDelay); }
  window.queueLedgerSave = () => {
    if (!ready) return;
    persistDraft();
    if (!conflict) { status('Saving shared changes…'); schedule(); }
  };
  async function flush() {
    if (!ready || busy || conflict) return;
    if (equal(S, base)) { remove(draftKey); status('Shared ledger synced'); return; }
    busy = true;
    const submitted = clone(S);
    try {
      const result = await request('PUT', { state: submitted, version });
      retryDelay = 500;
      if (!result) {
        const remote = await request('GET');
        if (editing()) { status('Shared changes waiting for editing to finish'); return; }
        reconcile(remote);
      } else {
        base = submitted; version = result.version; persistDraft();
      }
    } catch (error) {
      retryDelay = Math.min(Math.max(retryDelay * 2, 5000), 30000);
      persistDraft();
      status(error.message === 'Invalid ledger data' ? 'Invalid ledger data. Check your entries or download a backup.' :
        'Offline. Changes saved on this device.', [['Retry', flush]]);
    } finally {
      busy = false;
      if (!conflict && !equal(S, base)) schedule();
      else if (!conflict && equal(S, base)) status('Shared ledger synced');
    }
  }
  async function start() {
    try {
      const remote = await request('GET');
      const draft = read(draftKey);
      if (draft?.base?.rows && draft?.state?.rows) {
        base = clone(draft.base); version = draft.version; S = clone(draft.state);
        if (version !== remote.version) reconcile(remote);
        else { base = clone(remote.state); version = remote.version; displayState(S); }
      } else {
        if (!equal(S, remote.state) && !read(backupKey)) write(backupKey, S);
        base = clone(remote.state); version = remote.version; displayState(base);
      }
      ready = true; overlay.remove();
      if (!conflict) {
        status('Shared ledger synced', read(backupKey) ? [['Local backup', () => {
          const state = read(backupKey);
          if (state) dl('house-ledger-local-backup.json', JSON.stringify(state, null, 2), 'application/json');
        }]] : []);
        if (!equal(S, base)) schedule();
      }
    } catch {
      overlay.textContent = 'Unable to load the shared ledger.';
      status('Connection unavailable', [['Retry', start]]);
    }
  }
  async function poll() {
    if (!ready || busy || conflict || editing()) return;
    if (!equal(S, base)) { schedule(); return; }
    busy = true;
    try {
      const remote = await request('GET');
      if (!editing() && equal(S, base) && remote.version !== version) {
        base = clone(remote.state); version = remote.version; displayState(base);
        status('Shared ledger updated');
      }
    } catch { status('Connection unavailable', [['Retry', poll]]); }
    finally { busy = false; }
  }
  window.addEventListener('beforeunload', e => {
    if (ready && !equal(S, base)) { e.preventDefault(); e.returnValue = ''; }
  });
  window.addEventListener('online', () => { if (ready) { flush(); poll(); } else start(); });
  setInterval(poll, 5000);
  start();
})();
