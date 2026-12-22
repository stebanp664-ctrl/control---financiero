/* Mi Control Financiero — modo sin conexión.
   Guarda una copia de los datos en el dispositivo (localStorage) y una cola
   de cambios pendientes. Cada cambio se aplica al instante en pantalla y se
   sube a Supabase en cuanto hay internet y una sesión válida. Si no hay
   conexión, queda en la cola y se reintenta solo (al volver la conexión,
   al abrir la app y cada 30 segundos).
   Datos guardados por usuario: mcf-cache-<id> y mcf-outbox-<id>. */
(function () {
  'use strict';
  const TABLES = ['movimientos', 'recordatorios'];
  let sb = null, uid = null, state = {}, outbox = [], flushing = false, timer = 0, lastSync = null;
  const listeners = { change: [], status: [], dropped: [] };
  const emit = (ev, x) => listeners[ev].forEach(f => { try { f(x); } catch (e) { console.error(e); } });

  /* ---------- almacenamiento local ---------- */
  const key = k => 'mcf-' + k + '-' + uid;
  function read(k, def) { try { const v = localStorage.getItem(key(k)); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
  function save() {
    if (!uid) return;
    try {
      localStorage.setItem(key('cache'), JSON.stringify({ v: 1, t: state, sync: lastSync }));
      localStorage.setItem(key('outbox'), JSON.stringify(outbox));
    } catch (e) { console.warn('No se pudo guardar la copia local', e); }
  }
  const uuid = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });

  /* ---------- aplicar cambios a la copia local ---------- */
  function apply(op) {
    const arr = state[op.table] || (state[op.table] = []);
    const i = arr.findIndex(r => r.id === op.id);
    if (op.type === 'insert') { if (i >= 0) arr[i] = { ...arr[i], ...op.data }; else arr.push({ ...op.data }); }
    else if (op.type === 'update') { if (i >= 0) arr[i] = { ...arr[i], ...op.data }; }
    else if (op.type === 'delete') { if (i >= 0) arr.splice(i, 1); }
  }
  function queue(op) {
    op.k = uuid(); op.at = Date.now();
    outbox.push(op); apply(op); save(); emit('change', op.table); status(); flush();
  }

  /* ---------- errores: ¿reintentar o descartar? ---------- */
  function retryable(e) {
    if (!navigator.onLine) return true;
    if (!e) return true;
    const msg = String(e.message || e.details || e);
    const code = String(e.code || '');
    if (e instanceof TypeError) return true;
    if (/fetch|network|Load failed|timeout|aborted|ECONN|JWT|token|Failed/i.test(msg)) return true;
    if (code === '42501' || code.startsWith('PGRST3')) return true;      // permiso/sesión: esperar a que haya sesión válida
    if (e.status === 0 || e.status === 401 || e.status === 408 || e.status === 429 || (e.status >= 500)) return true;
    return false;
  }

  /* ---------- subir la cola a Supabase ---------- */
  async function exec(op) {
    const t = sb.from(op.table);
    const res = op.type === 'insert' ? await t.upsert(op.data, { onConflict: 'id' })
      : op.type === 'update' ? await t.update(op.data).eq('id', op.id)
        : await t.delete().eq('id', op.id);
    if (res.error) throw res.error;
  }
  async function hasSession() {
    try { const { data } = await sb.auth.getSession(); return !!(data && data.session && data.session.user && data.session.user.id === uid); }
    catch (e) { return false; }
  }
  async function flush() {
    if (!sb || !uid || flushing || !outbox.length) { status(); return; }
    if (!navigator.onLine) { status(); return; }
    flushing = true; status();
    try {
      if (!(await hasSession())) return;
      while (outbox.length) {
        const op = outbox[0];
        try { await exec(op); outbox.shift(); save(); }
        catch (e) {
          if (retryable(e)) { console.warn('Sin conexión con Supabase, se reintenta luego', e); break; }
          console.error('Cambio rechazado por la base de datos', op, e);
          outbox.shift(); save(); emit('dropped', { op, error: e });
        }
      }
    } finally {
      flushing = false; status();
    }
  }

  /* ---------- descargar lo último de Supabase ---------- */
  async function refresh(table, cols) {
    if (!sb || !uid || !navigator.onLine) { status(); return false; }
    if (!(await hasSession())) { status(); return false; }
    await flush();
    try {
      let all = [], from = 0;
      for (;;) {
        const { data, error } = await sb.from(table).select(cols).range(from, from + 999);
        if (error) throw error;
        all = all.concat(data);
        if (data.length < 1000) break;
        from += 1000;
      }
      state[table] = all;
      outbox.filter(op => op.table === table).forEach(apply);   // lo que aún no se ha subido sigue visible
      lastSync = new Date().toISOString();
      save(); emit('change', table); status();
      return true;
    } catch (e) {
      console.warn('No se pudo actualizar ' + table + ', se usa la copia local', e);
      status(); return false;
    }
  }

  /* ---------- estado para mostrar en pantalla ---------- */
  function status() {
    emit('status', { online: navigator.onLine, pending: outbox.length, syncing: flushing, lastSync });
  }

  window.MCFStore = {
    init(client, userId) {
      sb = client; uid = userId; flushing = false;
      const c = read('cache', null);
      state = {}; TABLES.forEach(t => { state[t] = (c && c.t && Array.isArray(c.t[t])) ? c.t[t] : []; });
      lastSync = c && c.sync || null;
      outbox = read('outbox', []);
      clearInterval(timer); timer = setInterval(() => { if (outbox.length) flush(); }, 30000);
      status(); flush();
    },
    close() { clearInterval(timer); sb = null; uid = null; state = {}; outbox = []; status(); },
    hasCache() { return !!lastSync || TABLES.some(t => (state[t] || []).length) || outbox.length > 0; },
    rows: table => (state[table] || []).slice(),
    insert(table, data) {
      const row = { id: data.id || uuid(), creado: data.creado || new Date().toISOString(), ...data };
      queue({ table, type: 'insert', id: row.id, data: row });
      return { ...row };
    },
    update(table, id, patch) {
      const data = { ...patch, editado: new Date().toISOString() };
      queue({ table, type: 'update', id, data });
      return { ...(state[table] || []).find(r => r.id === id) };
    },
    remove(table, id) { queue({ table, type: 'delete', id, data: null }); },
    refresh, flush,
    pending: () => outbox.length,
    on(ev, f) { listeners[ev].push(f); }
  };

  addEventListener('online', () => flush());
  addEventListener('offline', () => status());

  /* ---------- la app abre sin internet ---------- */
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(e => console.warn('Service worker', e)));
  }
})();
