/* Mi Control Financiero — lógica de la aplicación.
   Los datos se guardan en Supabase (tabla "movimientos"), protegidos por
   inicio de sesión y Row Level Security: cada usuario solo ve lo suyo. */
{
/* ---------- utilidades ---------- */
const $ = s => document.getElementById(s);
const NF = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0, maximumFractionDigits: 0 });
const money = n => NF.format(Math.round(n || 0));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const MES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const MS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const fDate = s => { const p = s.split('-'); return (+p[2]) + ' ' + MS[p[1] - 1] + ' ' + p[0]; };
const parse = v => Number(String(v).replace(/\D/g, '')) || 0;

/* Tablas que se apilan en celular: etiqueta cada celda con su encabezado */
new MutationObserver(() => {
  for (const c of document.querySelectorAll('.stack td:not([data-l])')) {
    let i = 0, p = c; while ((p = p.previousElementSibling)) i += p.colSpan;
    c.dataset.l = c.closest('table').rows[0].cells[i]?.textContent || '';
  }
}).observe(document, { childList: true, subtree: true });

/* ---------- catálogos ---------- */
const CATS = {
  ingreso: ['Salario', 'Ventas', 'Servicios prestados', 'Fletes', 'Comisiones', 'Cobro de fiados', 'Reembolsos', 'Préstamo recibido', 'Otros ingresos'],
  egreso: ['Combustible', 'Peajes', 'Transporte', 'Alimentación', 'Arriendo', 'Servicios públicos', 'Telefonía e internet', 'Mantenimiento', 'Insumos y materiales', 'Pagos a terceros', 'Impuestos', 'Publicidad', 'Deudas y créditos', 'Otros gastos']
};
const METS = ['Efectivo', 'Nequi', 'Daviplata', 'Transferencia bancaria', 'Tarjeta débito', 'Tarjeta crédito', 'Otro'];

/* ---------- estado ---------- */
const CFG = window.MCF_CONFIG || {};
const sb = (CFG.supabaseUrl && CFG.supabaseAnonKey && window.supabase)
  ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey) : null;
let recovering = /type=recovery/.test(location.hash), user = null, movs = [], hLim = 200, tTimer = 0, editId = null, authMode = 'login', shown = false;

/* ---------- capa de datos (copia local + Supabase, ver js/offline.js) ---------- */
const COLS = 'id,tipo,fecha,descripcion,categoria,metodo,monto,creado';
const fromRow = r => ({ id: r.id, tipo: r.tipo, fecha: r.fecha, desc: r.descripcion, cat: r.categoria, metodo: r.metodo, monto: Number(r.monto) || 0, creado: r.creado });
const toRow = o => ({ tipo: o.tipo, fecha: o.fecha, descripcion: o.desc, categoria: o.cat, metodo: o.metodo, monto: o.monto });
const STORE = window.MCFStore;
const fromStore = () => { movs = STORE.rows('movimientos').map(fromRow); };

async function loadAll() {
  fromStore(); renderAll();                       // primero lo guardado en el dispositivo (funciona sin internet)
  await STORE.refresh('movimientos', COLS);       // luego lo último de la nube, si hay conexión
}
async function dbInsert(o, extra = {}) {
  const row = STORE.insert('movimientos', { ...toRow(o), ...extra });
  movs = movs.filter(m => m.id !== row.id).concat(fromRow(row)); renderAll();
}
async function dbUpdate(id, o) {
  STORE.update('movimientos', id, toRow(o));
  fromStore(); renderAll();
}
async function dbDelete(id) {
  STORE.remove('movimientos', id);
  movs = movs.filter(m => m.id !== id); renderAll();
}
STORE.on('change', t => { if (t === 'movimientos' && user) { fromStore(); renderAll(); } });
STORE.on('dropped', ({ op }) => toast(op.type === 'delete' ? 'Un cambio no se pudo guardar en la nube.' : 'Un registro no se pudo guardar en la nube porque tiene datos no válidos.'));
STORE.on('status', st => {
  if (!$('sync')) return;
  const n = st.pending;
  if (!st.online) sync('Sin internet · ' + (n ? n + (n === 1 ? ' cambio guardado' : ' cambios guardados') + ' en este dispositivo' : 'tus datos están en este dispositivo'), 1);
  else if (n) sync(st.syncing ? 'Subiendo ' + n + (n === 1 ? ' cambio…' : ' cambios…') : n + (n === 1 ? ' cambio por subir' : ' cambios por subir'), 1);
  else sync('Sincronizado');
  const c = $('syncInfo');
  if (c) c.textContent = !st.online ? 'Sin conexión: puedes seguir usando la app. ' + (n ? 'Hay ' + n + (n === 1 ? ' cambio' : ' cambios') + ' esperando internet para subir a la nube.' : 'No hay cambios pendientes.')
    : n ? 'Hay ' + n + (n === 1 ? ' cambio' : ' cambios') + ' por subir a la nube.'
      : 'Todo está guardado en la nube' + (st.lastSync ? ' (última sincronización: ' + new Date(st.lastSync).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' }) + ').' : '.');
});
const errMsg = () => 'No se pudo guardar. Inténtalo de nuevo.';

/* ---------- formulario de movimiento ---------- */
const fields = p => `<div class="seg" role="radiogroup" aria-label="Tipo de movimiento"><label><input type="radio" name="${p}tipo" value="ingreso" checked><span>Ingreso</span></label><label><input type="radio" name="${p}tipo" value="egreso"><span>Egreso</span></label></div>
<div class="fg">
<label class="w2"><span id="${p}mL">Cantidad recibida (COP)</span><input id="${p}monto" class="monto" inputmode="numeric" autocomplete="off" placeholder="$ 0"></label>
<label>Fecha<input type="date" id="${p}fecha"></label>
<label>Método de pago<select id="${p}met">${METS.map(m => `<option>${m}</option>`).join('')}</select></label>
<label class="w2">Descripción<input id="${p}desc" maxlength="140" autocomplete="off" placeholder="Ej.: pago de flete Medellín–Bogotá"></label>
<label class="w2">Categoría<input id="${p}cat" list="${p}cats" maxlength="60" autocomplete="off" placeholder="Elige o escribe una categoría"><datalist id="${p}cats"></datalist></label>
</div>`;
$('fRegF').innerHTML = fields('r'); $('fEdF').innerHTML = fields('e');

const tipoOf = p => document.querySelector(`input[name="${p}tipo"]:checked`).value;
function setTipo(p, t) {
  document.querySelector(`input[name="${p}tipo"][value="${t}"]`).checked = true;
  $(p + 'mL').textContent = t === 'ingreso' ? 'Cantidad recibida (COP)' : 'Cantidad gastada (COP)';
  const all = [...new Set([...CATS[t], ...movs.filter(m => m.tipo === t).map(m => m.cat)])];
  $(p + 'cats').innerHTML = all.map(c => `<option value="${esc(c)}">`).join('');
  if (p === 'r') { const b = $('rBtn'); b.textContent = t === 'ingreso' ? 'Guardar ingreso' : 'Guardar egreso'; b.className = t === 'ingreso' ? 'b-in' : 'b-out'; }
}
for (const p of ['r', 'e']) {
  document.querySelectorAll(`input[name="${p}tipo"]`).forEach(r => r.addEventListener('change', () => setTipo(p, r.value)));
  $(p + 'monto').addEventListener('input', e => { const d = e.target.value.replace(/\D/g, '').slice(0, 13); e.target.value = d ? '$ ' + Number(d).toLocaleString('es-CO') : ''; });
}
function read(p, errEl) {
  const o = { tipo: tipoOf(p), fecha: $(p + 'fecha').value, monto: parse($(p + 'monto').value), desc: $(p + 'desc').value.trim(), cat: $(p + 'cat').value.trim(), metodo: $(p + 'met').value };
  const miss = [!o.monto && 'la cantidad', !o.fecha && 'la fecha', !o.desc && 'la descripción', !o.cat && 'la categoría'].filter(Boolean);
  $(errEl).textContent = miss.length ? 'Falta ' + miss.join(', ') + '.' : '';
  return miss.length ? null : o;
}

/* ---------- rutas (#panel, #registrar, …) ---------- */
const VIEWS = ['panel', 'registrar', 'historial', 'pagos', 'estadisticas', 'ajustes'];
function route() {
  let h = location.hash.slice(1); if (!VIEWS.includes(h)) h = 'panel';
  for (const v of VIEWS) $('v-' + v).hidden = v !== h;
  document.querySelectorAll('.tabs a').forEach(a => { if (a.getAttribute('href') === '#' + h) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (h === 'registrar') setTimeout(() => $('rmonto').focus({ preventScroll: true }), 30);
  if (window.MCFPagos) window.MCFPagos.onRoute(h);
}
addEventListener('hashchange', route);
document.querySelectorAll('[data-t]').forEach(a => a.addEventListener('click', () => setTipo('r', a.dataset.t)));

/* ---------- utilidades de vista ---------- */
const sum = a => { let i = 0, e = 0; for (const m of a) { if (m.tipo === 'ingreso') i += m.monto; else e += m.monto; } return { i, e, b: i - e }; };
const sorted = () => movs.slice().sort((x, y) => y.fecha.localeCompare(x.fecha) || String(y.creado || '').localeCompare(String(x.creado || '')));
const sign = m => (m.tipo === 'ingreso' ? '+ ' : '− ') + money(m.monto);
function toast(msg, act, fn) {
  $('tMsg').textContent = msg; const b = $('tAct'); b.hidden = !act; b.textContent = act || '';
  b.onclick = () => { $('toast').hidden = true; fn && fn(); };
  $('toast').hidden = false; clearTimeout(tTimer); tTimer = setTimeout(() => $('toast').hidden = true, act ? 8000 : 3500);
}
const sync = (t, bad) => { $('sync').textContent = t; $('sync').classList.toggle('bad', !!bad); };

/* ---------- gráficas ---------- */
const charts = {};
function drawBars(id, lab, A, B) { charts[id] = { lab, A, B }; paint(id); }
function paint(id) {
  const svg = $(id), c = charts[id]; if (!c) return;
  const r = svg.getBoundingClientRect(), W = Math.round(r.width) || 600, H = Math.round(r.height) || 220, pt = 20, pb = 26, pl = 4;
  const n = c.lab.length, max = Math.max(1, ...c.A, ...c.B), bw = (W - pl * 2) / n, g = Math.max(1, bw * .14), w = Math.max(1, (bw - g * 2) / 2), ch = H - pt - pb;
  const step = Math.max(1, Math.ceil(n / Math.max(1, W / 38)));
  let s = `<line x1="0" x2="${W}" y1="${H - pb}" y2="${H - pb}" stroke="var(--ink)" stroke-width="1.5"/><text class="ax" x="${pl}" y="12">Máx. ${esc(money(max))}</text>`;
  for (let k = 0; k < n; k++) {
    const x = pl + k * bw + g, ha = c.A[k] / max * ch, hb = c.B[k] / max * ch;
    if (ha) s += `<rect x="${x.toFixed(1)}" y="${(H - pb - ha).toFixed(1)}" width="${w.toFixed(1)}" height="${ha.toFixed(1)}" fill="var(--in)" rx="1.5"><title>${esc(c.lab[k])}: ingresos ${esc(money(c.A[k]))}</title></rect>`;
    if (hb) s += `<rect x="${(x + w).toFixed(1)}" y="${(H - pb - hb).toFixed(1)}" width="${w.toFixed(1)}" height="${hb.toFixed(1)}" fill="var(--out)" rx="1.5"><title>${esc(c.lab[k])}: egresos ${esc(money(c.B[k]))}</title></rect>`;
    if (k % step === 0) s += `<text class="ax" x="${(pl + k * bw + bw / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle">${esc(c.lab[k])}</text>`;
  }
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.innerHTML = s;
}
const chartRO = new ResizeObserver(es => { for (const e of es) paint(e.target.id); });
chartRO.observe($('pChart')); chartRO.observe($('sChart'));

/* ---------- panel ---------- */
function renderPanel() {
  const t = sum(movs);
  $('kBal').textContent = money(t.b); $('kBal').classList.toggle('neg', t.b < 0);
  $('kIn').textContent = money(t.i); $('kOut').textContent = money(t.e);
  const mk = $('pMes').value || today().slice(0, 7);
  const mm = movs.filter(m => m.fecha.startsWith(mk)), s = sum(mm);
  $('pMi').textContent = money(s.i); $('pMo').textContent = money(s.e); $('pMb').textContent = money(s.b); $('pMb').className = 'num ' + (s.b < 0 ? 'out' : '');
  const [y, mo] = mk.split('-').map(Number), n = new Date(y, mo, 0).getDate(), A = Array(n).fill(0), B = Array(n).fill(0);
  for (const m of mm) { const d = +m.fecha.slice(8) - 1; if (m.tipo === 'ingreso') A[d] += m.monto; else B[d] += m.monto; }
  drawBars('pChart', A.map((_, i) => String(i + 1)), A, B);
  const rec = sorted().slice(0, 6);
  $('pRec').innerHTML = rec.length ? rec.map(m => `<li><div>${esc(m.desc)}<small>${fDate(m.fecha)} · ${esc(m.cat)} · ${esc(m.metodo)}</small></div><b class="num ${m.tipo === 'ingreso' ? 'in' : 'out'}">${esc(sign(m))}</b></li>`).join('')
    : '<li class="empty">Aún no tienes movimientos. Registra tu primer ingreso o egreso para empezar.</li>';
  $('pCatT').textContent = 'En qué se fue el dinero en ' + MES[mo - 1].toLowerCase() + ' ' + y;
  const g = {}; for (const m of mm) if (m.tipo === 'egreso') g[m.cat] = (g[m.cat] || 0) + m.monto;
  const cs = Object.entries(g).sort((a, b) => b[1] - a[1]), top = cs[0] ? cs[0][1] : 1;
  $('pCat').innerHTML = cs.length ? cs.slice(0, 8).map(([c, v]) => `<div><p><span>${esc(c)}</span><b class="num">${esc(money(v))} · ${Math.round(v / s.e * 100)}%</b></p><div class="bar"><i style="width:${(v / top * 100).toFixed(1)}%"></i></div></div>`).join('')
    : '<p class="empty">Sin egresos registrados en este mes.</p>';
}

/* ---------- historial ---------- */
function renderHist() {
  const q = $('hQ').value.trim().toLowerCase(), de = $('hDe').value, a = $('hA').value, t = $('hT').value, c = $('hC').value;
  const cats = [...new Set(movs.map(m => m.cat))].sort((x, y) => x.localeCompare(y, 'es'));
  $('hC').innerHTML = '<option value="">Todas</option>' + cats.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join(''); $('hC').value = cats.includes(c) ? c : '';
  const cv = $('hC').value;
  const r = sorted().filter(m => (!t || m.tipo === t) && (!de || m.fecha >= de) && (!a || m.fecha <= a) && (!cv || m.cat === cv) && (!q || (m.desc + ' ' + m.cat + ' ' + m.metodo).toLowerCase().includes(q)));
  const s = sum(r);
  $('hSum').textContent = `${r.length} ${r.length === 1 ? 'movimiento' : 'movimientos'} · Ingresos ${money(s.i)} · Egresos ${money(s.e)} · Balance ${money(s.b)}`;
  $('hBody').innerHTML = r.length ? r.slice(0, hLim).map(m => `<tr><td class="num" style="text-align:left">${fDate(m.fecha)}</td><td>${esc(m.desc)}</td><td>${esc(m.cat)}</td><td>${esc(m.metodo)}</td><td class="num ${m.tipo === 'ingreso' ? 'in' : 'out'}"><b>${esc(sign(m))}</b></td><td class="act"><button type="button" data-ed="${esc(m.id)}">Corregir</button><button type="button" data-del="${esc(m.id)}">Eliminar</button></td></tr>`).join('')
    : `<tr><td colspan="6" class="empty">${movs.length ? 'Ningún movimiento coincide con la búsqueda.' : 'Todavía no hay movimientos registrados.'}</td></tr>`;
  $('hMore').hidden = r.length <= hLim;
}
['hQ', 'hDe', 'hA', 'hT', 'hC'].forEach(i => $(i).addEventListener('input', () => { hLim = 200; renderHist(); }));
$('hClr').addEventListener('click', () => { ['hQ', 'hDe', 'hA', 'hT', 'hC'].forEach(i => $(i).value = ''); renderHist(); });
$('hMore').addEventListener('click', () => { hLim += 200; renderHist(); });
$('hBody').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.ed) openEdit(b.dataset.ed);
  if (b.dataset.del) {
    const m = movs.find(x => x.id === b.dataset.del); if (!m) return;
    b.disabled = true;
    try {
      await dbDelete(m.id);
      toast('Movimiento eliminado', 'Deshacer', () => dbInsert(m, { id: m.id, creado: m.creado }).catch(() => toast(errMsg())));
    } catch (er) { b.disabled = false; toast(errMsg()); }
  }
});

/* ---------- estadísticas ---------- */
function years() { const s = new Set(movs.map(m => +m.fecha.slice(0, 4))); s.add(new Date().getFullYear()); return [...s].sort((a, b) => b - a); }
function fillYears(sel) { const v = sel.value, ys = years(); sel.innerHTML = ys.map(y => `<option>${y}</option>`).join(''); sel.value = ys.includes(+v) ? v : String(new Date().getFullYear()); }
function renderStats() {
  fillYears($('sY')); const y = $('sY').value;
  const ym = movs.filter(m => m.fecha.startsWith(y + '-')), s = sum(ym);
  $('sIn').textContent = money(s.i); $('sOut').textContent = money(s.e); $('sBal').textContent = money(s.b); $('sBal').className = 'mid num ' + (s.b < 0 ? 'out' : '');
  const A = Array(12).fill(0), B = Array(12).fill(0);
  for (const m of ym) { const k = +m.fecha.slice(5, 7) - 1; if (m.tipo === 'ingreso') A[k] += m.monto; else B[k] += m.monto; }
  drawBars('sChart', MS, A, B);
  const bal = A.map((a, i) => a - B[i]), mx = Math.max(1, ...bal.map(Math.abs));
  const mIdx = MES.map((_, i) => i).filter(i => A[i] || B[i]);
  $('sMon').innerHTML = !mIdx.length ? '<tr><td colspan="4" class="empty">No hay movimientos en este año.</td></tr>' : mIdx.map(i => { const n = MES[i]; return `<tr><td>${n}</td><td class="num in">${money(A[i])}</td><td class="num out">${money(B[i])}</td><td class="num"><div class="sb"><div class="bar ${bal[i] >= 0 ? 'pos' : ''}"><i style="width:${(Math.abs(bal[i]) / mx * 100).toFixed(1)}%"></i></div><b class="${bal[i] < 0 ? 'out' : ''}">${money(bal[i])}</b></div></td></tr>`; }).join('');
  const mk = $('sM').value || today().slice(0, 7), d = {};
  for (const m of movs) if (m.fecha.startsWith(mk)) { const k = m.fecha; d[k] = d[k] || { i: 0, e: 0 }; if (m.tipo === 'ingreso') d[k].i += m.monto; else d[k].e += m.monto; }
  let acc = 0;
  const rows = Object.keys(d).sort().map(k => { const b = d[k].i - d[k].e; acc += b; return `<tr><td>${fDate(k)}</td><td class="num in">${money(d[k].i)}</td><td class="num out">${money(d[k].e)}</td><td class="num"><b class="${b < 0 ? 'out' : ''}">${money(b)}</b></td><td class="num ${acc < 0 ? 'out' : ''}">${money(acc)}</td></tr>`; });
  $('sDay').innerHTML = rows.length ? rows.join('') : '<tr><td colspan="5" class="empty">No hay movimientos en este mes.</td></tr>';
}
$('sY').addEventListener('change', renderStats); $('sM').addEventListener('input', renderStats); $('pMes').addEventListener('input', renderPanel);

/* ---------- registrar / corregir ---------- */
$('fReg').addEventListener('submit', async e => {
  e.preventDefault();
  const o = read('r', 'rErr'); if (!o) return;
  const btn = $('rBtn'); btn.disabled = true;
  try {
    await dbInsert(o);
    $('rmonto').value = ''; $('rdesc').value = ''; $('rcat').value = '';
    toast((o.tipo === 'ingreso' ? 'Ingreso' : 'Egreso') + ' de ' + money(o.monto) + ' guardado'); $('rmonto').focus();
  } catch (er) { $('rErr').textContent = errMsg(); }
  btn.disabled = false;
});
$('rReset').addEventListener('click', () => setTimeout(() => { $('rfecha').value = today(); setTipo('r', 'ingreso'); $('rErr').textContent = ''; }, 0));

function openEdit(id) {
  const m = movs.find(x => x.id === id); if (!m) return; editId = id;
  setTipo('e', m.tipo); $('efecha').value = m.fecha; $('emonto').value = '$ ' + Number(m.monto).toLocaleString('es-CO'); $('edesc').value = m.desc; $('ecat').value = m.cat;
  if (![...$('emet').options].some(o => o.value === m.metodo)) $('emet').insertAdjacentHTML('beforeend', `<option>${esc(m.metodo)}</option>`);
  $('emet').value = m.metodo; $('eErr').textContent = ''; $('dEd').showModal();
}
$('eCan').addEventListener('click', () => $('dEd').close());
$('fEd').addEventListener('submit', async e => {
  e.preventDefault(); const o = read('e', 'eErr'); if (!o) return;
  $('eBtn').disabled = true;
  try { await dbUpdate(editId, o); $('dEd').close(); toast('Movimiento corregido'); } catch (er) { $('eErr').textContent = errMsg(); }
  $('eBtn').disabled = false;
});

/* ---------- exportar ---------- */
$('xP').addEventListener('change', () => { $('xYL').hidden = $('xP').value !== 'anio'; $('xML').hidden = $('xP').value !== 'mes'; });
function report() {
  const p = $('xP').value, pre = p === 'anio' ? $('xY').value + '-' : p === 'mes' ? $('xM').value : '';
  const r = sorted().filter(m => m.fecha.startsWith(pre)).reverse();
  const cell = v => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const L = [['Fecha', 'Tipo', 'Descripción', 'Categoría', 'Método de pago', 'Cantidad (COP)'].join(';')];
  for (const m of r) L.push([m.fecha, m.tipo === 'ingreso' ? 'Ingreso' : 'Egreso', m.desc, m.cat, m.metodo, (m.tipo === 'ingreso' ? 1 : -1) * m.monto].map(cell).join(';'));
  const g = {}; for (const m of r) { const k = m.fecha.slice(0, 7); g[k] = g[k] || { i: 0, e: 0 }; if (m.tipo === 'ingreso') g[k].i += m.monto; else g[k].e += m.monto; }
  L.push('', 'Resumen por mes', 'Mes;Ingresos;Egresos;Balance');
  for (const k of Object.keys(g).sort()) L.push([MES[+k.slice(5) - 1] + ' ' + k.slice(0, 4), g[k].i, g[k].e, g[k].i - g[k].e].join(';'));
  const s = sum(r); L.push('', 'Total', ['Ingresos', s.i].join(';'), ['Egresos', s.e].join(';'), ['Balance', s.b].join(';'));
  return { text: L.join('\r\n'), n: r.length, name: 'mi-control-financiero-' + (pre.replace(/-$/, '') || 'todo') + '.csv' };
}
const periodoTxt = () => { const p = $('xP').value; if (p === 'anio') return 'Año ' + $('xY').value; if (p === 'mes') { const [y, m] = $('xM').value.split('-'); return MES[+m - 1] + ' ' + y; } return 'Todo el historial'; };
const periodoMovs = () => { const p = $('xP').value, pre = p === 'anio' ? $('xY').value + '-' : p === 'mes' ? $('xM').value : ''; return movs.filter(m => m.fecha.startsWith(pre)); };
function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
const loadScript = src => new Promise((ok, fail) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => fail(new Error('No se pudo cargar ' + src)); document.head.appendChild(s); });
async function excelReady() {
  if (!window.JSZip) await loadScript('js/vendor/jszip.min.js');
  if (!window.MCFExcel) await loadScript('js/informe-excel.js');
}
$('xDl').addEventListener('click', async () => {
  const list = periodoMovs(); if (!list.length) { $('xMsg').textContent = 'No hay movimientos en ese periodo.'; return; }
  const b = $('xDl'); b.disabled = true; $('xMsg').textContent = 'Preparando el informe…';
  try {
    await excelReady();
    const blob = await window.MCFExcel.build(list, { periodo: periodoTxt() });
    const p = $('xP').value, tag = p === 'anio' ? $('xY').value : p === 'mes' ? $('xM').value : 'todo';
    saveBlob(blob, 'mi-control-financiero-' + tag + '.xlsx');
    $('xMsg').textContent = 'Informe en Excel descargado: ' + list.length + ' movimientos.';
  } catch (er) { console.error(er); $('xMsg').textContent = 'No se pudo crear el Excel. Revisa tu conexión e inténtalo de nuevo, o descarga el CSV.'; }
  b.disabled = false;
});
$('xCsv').addEventListener('click', () => {
  const r = report(); if (!r.n) { $('xMsg').textContent = 'No hay movimientos en ese periodo.'; return; }
  saveBlob(new Blob(['\ufeff' + r.text], { type: 'text/csv;charset=utf-8' }), r.name);
  $('xMsg').textContent = 'CSV descargado: ' + r.n + ' movimientos.';
});
$('xCp').addEventListener('click', async () => {
  const r = report(); if (!r.n) { $('xMsg').textContent = 'No hay movimientos en ese periodo.'; return; }
  try { await navigator.clipboard.writeText(r.text); $('xMsg').textContent = 'Copiado. Pégalo en Excel o Google Sheets.'; } catch (er) { $('xMsg').textContent = 'No se pudo copiar.'; }
});

/* ---------- render general ---------- */
function renderAll() {
  renderPanel(); renderHist(); renderStats();
  $('cEx').textContent = money(1250000);
  fillYears($('xY')); if (!$('xM').value) $('xM').value = today().slice(0, 7);
  setTipo('r', tipoOf('r'));
}

/* ---------- sesión ---------- */
function showApp() { $('load').hidden = true; $('lock').hidden = true; $('app').hidden = false; if (!shown) { shown = true; route(); } }
function showAuth() { $('load').hidden = true; $('app').hidden = true; $('lock').hidden = false; $('fAuth').hidden = false; $('fNewPass').hidden = true; if ($('dEd').open) $('dEd').close(); }
function setMode(m) {
  authMode = m;
  $('aSub').textContent = m === 'login' ? 'Inicia sesión para ver tus cuentas.' : 'Crea tu cuenta. Tus datos quedarán ligados a este correo.';
  $('aBtn').textContent = m === 'login' ? 'Entrar' : 'Crear cuenta';
  $('aMode').textContent = m === 'login' ? 'Crear mi cuenta' : 'Ya tengo cuenta';
  $('aPass').autocomplete = m === 'login' ? 'current-password' : 'new-password';
  $('aMsg').textContent = '';
}
const authErr = e => {
  const m = (e && e.message) || '';
  if (/Invalid login/i.test(m)) return 'Correo o contraseña incorrectos.';
  if (/not confirmed/i.test(m)) return 'Primero confirma tu correo con el enlace que te enviamos.';
  if (/already registered/i.test(m)) return 'Ese correo ya tiene cuenta. Inicia sesión.';
  if (/Signups not allowed/i.test(m)) return 'El registro de cuentas nuevas está desactivado.';
  if (/at least|Password should/i.test(m)) return 'La contraseña debe tener al menos 8 caracteres.';
  return 'No se pudo completar: ' + m;
};
const here = () => location.origin + location.pathname;

/* Sesión: con internet usa la de Supabase. Sin internet, si ya habías
   entrado en este dispositivo, abre tus datos guardados y sincroniza después. */
const LAST = 'mcf-ultimo-usuario';
const readLast = () => { try { return JSON.parse(localStorage.getItem(LAST) || 'null'); } catch (e) { return null; } };
const writeLast = u => { try { localStorage.setItem(LAST, JSON.stringify(u)); } catch (e) {} };
const clearLast = () => { try { localStorage.removeItem(LAST); } catch (e) {} };
let offlineMode = false;

function enter(u, offline) {
  offlineMode = offline;
  if (user && user.id === u.id) { if (!offline) STORE.flush(); return; }
  user = u; $('uMail').textContent = u.email || '';
  STORE.init(sb, u.id);
  showApp(); loadAll();
  if (window.MCFPagos) window.MCFPagos.start(user);
}
function leave() {
  user = null; movs = []; STORE.close(); renderAll();
  if (window.MCFPagos) window.MCFPagos.stop();
  showAuth();
}
function handleSession(s, ev) {
  if (recovering) return;
  if (s) { writeLast({ id: s.user.id, email: s.user.email || '' }); enter(s.user, false); return; }
  if (ev === 'SIGNED_OUT') { clearLast(); leave(); return; }
  const last = readLast();
  if (last && !navigator.onLine) { enter(last, true); return; }   // sin internet: seguir con lo guardado
  if (user && offlineMode) return;                                 // ya estamos trabajando sin conexión
  leave();
}
addEventListener('online', async () => {
  if (!sb || !user) return;
  const { data } = await sb.auth.getSession();
  if (data && data.session) { offlineMode = false; STORE.flush(); loadAll(); if (window.MCFPagos) window.MCFPagos.reload(); }
  else if (offlineMode) { toast('Vuelve a iniciar sesión para subir tus cambios a la nube'); leave(); }
});

$('aMode').addEventListener('click', () => setMode(authMode === 'login' ? 'signup' : 'login'));
$('fAuth').addEventListener('submit', async e => {
  e.preventDefault();
  const email = $('aEmail').value.trim(), password = $('aPass').value;
  if (!email || password.length < 8) { $('aMsg').textContent = 'Escribe tu correo y una contraseña de al menos 8 caracteres.'; return; }
  $('aBtn').disabled = true; $('aMsg').textContent = '';
  try {
    if (authMode === 'login') {
      const { error } = await sb.auth.signInWithPassword({ email, password }); if (error) throw error;
    } else {
      const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: here() } }); if (error) throw error;
      if (!data.session) { setMode('login'); $('aMsg').className = 'authmsg in'; $('aMsg').textContent = 'Te enviamos un correo. Ábrelo para confirmar tu cuenta y luego inicia sesión.'; }
    }
  } catch (er) { $('aMsg').className = 'authmsg out'; $('aMsg').textContent = authErr(er); }
  $('aBtn').disabled = false; $('aPass').value = '';
});
$('aForgot').addEventListener('click', async () => {
  const email = $('aEmail').value.trim();
  if (!email) { $('aMsg').textContent = 'Escribe tu correo arriba y vuelve a tocar «Olvidé mi contraseña».'; return; }
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: here() });
  $('aMsg').className = 'authmsg ' + (error ? 'out' : 'in');
  $('aMsg').textContent = error ? authErr(error) : 'Si el correo tiene cuenta, te llegará un enlace para crear una nueva contraseña.';
});
$('fNewPass').addEventListener('submit', async e => {
  e.preventDefault();
  const password = $('npPass').value;
  if (password.length < 8) { $('npMsg').textContent = 'Mínimo 8 caracteres.'; return; }
  const { error } = await sb.auth.updateUser({ password });
  if (error) { $('npMsg').textContent = authErr(error); return; }
  $('npPass').value = ''; recovering = false; toast('Contraseña actualizada');
  const { data } = await sb.auth.getSession(); user = null; handleSession(data.session);
});
$('uOut').addEventListener('click', async () => {
  if (STORE.pending()) { toast('Tienes ' + STORE.pending() + ' cambios sin subir. Conéctate a internet y espera a que diga «Sincronizado» antes de cerrar sesión.'); return; }
  if (!navigator.onLine) { toast('Conéctate a internet para cerrar sesión.'); return; }
  await sb.auth.signOut();
});
$('syncNow').addEventListener('click', async () => {
  if (!navigator.onLine) { toast('No hay internet. Tus cambios están guardados en este dispositivo y se subirán solos.'); return; }
  await STORE.flush(); await loadAll(); if (window.MCFPagos) window.MCFPagos.reload();
  toast(STORE.pending() ? 'Aún quedan cambios por subir; se reintentará solo.' : 'Todo sincronizado');
});

/* ---------- funciones compartidas con js/pagos.js ---------- */
window.MCF = {
  sb, $, esc, money, today, fDate, toast, parse, METS, MES,
  addEgreso: o => dbInsert({ tipo: 'egreso', ...o }),
  addIngreso: o => dbInsert({ ...o, tipo: 'ingreso' }),
  errMsg
};

/* ---------- arranque ---------- */
$('rfecha').value = today(); $('pMes').value = today().slice(0, 7); $('sM').value = today().slice(0, 7);
setTipo('r', 'ingreso'); renderAll();

if (!sb) {
  $('loadMsg').textContent = 'Falta configurar la conexión con Supabase en js/config.js. Sigue los pasos del README.';
} else {
  sb.auth.onAuthStateChange((ev, session) => {
    if (ev === 'PASSWORD_RECOVERY' || (recovering && session)) {
      recovering = true;
      $('load').hidden = true; $('app').hidden = true; $('lock').hidden = false; $('fAuth').hidden = true; $('fNewPass').hidden = false;
      return;
    }
    setTimeout(() => handleSession(session, ev), 0);
  });
  // Si no hay internet y Supabase tarda en responder, abrir con los datos guardados
  setTimeout(() => { const last = readLast(); if (!user && !recovering && last && !navigator.onLine) enter(last, true); }, 2500);
}
}
