/* Mi Control Financiero — recordatorios de pagos y deudas.
   Guarda los recordatorios en la tabla "recordatorios" de Supabase,
   avisa con alarma mientras la app está abierta y exporta cada pago al
   calendario del celular (.ics o Google Calendar) para que la alarma suene
   aunque la app esté cerrada. */
{
const M = window.MCF;
if (M) {
const { $, esc, money, today, toast, parse } = M;
const T = () => M.sb.from('recordatorios');
const COLS = 'id,titulo,monto,fecha,hora,aviso_min,repetir,notas,pagado,ultimo_pago,creado';
const MS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const AVISO = { 0: 'a la hora indicada', 60: '1 hora antes', 1440: '1 día antes', 4320: '3 días antes', 10080: '1 semana antes' };

let rems = [], user = null, timer = 0, editId = null, payId = null, loaded = false;

/* ---------- fechas ---------- */
const pad = n => String(n).padStart(2, '0');
const parseD = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const isoD = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const hhmm = h => String(h || '09:00').slice(0, 5);
const daysTo = s => Math.round((parseD(s) - parseD(today())) / 86400000);
const longDate = s => { const d = parseD(s); return DIAS[d.getDay()] + ' ' + d.getDate() + ' ' + MS[d.getMonth()] + ' ' + d.getFullYear(); };
const fmtHora = h => { const [H, m] = hhmm(h).split(':').map(Number); return ((H % 12) || 12) + ':' + pad(m) + (H < 12 ? ' a. m.' : ' p. m.'); };
function addMonth(s) {
  const [y, m, d] = s.split('-').map(Number);
  const last = new Date(y, m + 1, 0).getDate();
  return isoD(new Date(y, m, Math.min(d, last)));
}
const alarmAt = r => { const [H, mi] = hhmm(r.hora).split(':').map(Number); const d = parseD(r.fecha); d.setHours(H, mi, 0, 0); return new Date(d.getTime() - (r.aviso_min || 0) * 60000); };
function estado(r) {
  const n = daysTo(r.fecha);
  if (n < 0) return { cls: 'late', txt: n === -1 ? 'Venció ayer' : `Venció hace ${-n} días` };
  if (n === 0) return { cls: 'today', txt: 'Vence hoy' };
  if (n === 1) return { cls: 'soon', txt: 'Vence mañana' };
  if (n <= 7) return { cls: 'soon', txt: `Vence en ${n} días` };
  return { cls: 'later', txt: `Faltan ${n} días` };
}

/* ---------- datos ---------- */
async function load() {
  const { data, error } = await T().select(COLS).order('fecha', { ascending: true }).limit(1000);
  if (error) { console.error(error); $('gList').innerHTML = '<p class="err">No se pudieron cargar los recordatorios. Revisa tu conexión.</p>'; return; }
  rems = data.map(r => ({ ...r, monto: r.monto == null ? null : Number(r.monto), hora: hhmm(r.hora) }));
  loaded = true; render(); check();
}
async function upsert(id, o) {
  const q = id ? T().update({ ...o, editado: new Date().toISOString() }).eq('id', id) : T().insert(o);
  const { data, error } = await q.select(COLS).single();
  if (error) throw error;
  const r = { ...data, monto: data.monto == null ? null : Number(data.monto), hora: hhmm(data.hora) };
  rems = id ? rems.map(x => x.id === id ? r : x) : rems.concat(r);
  render(); return r;
}
async function remove(id) {
  const { error } = await T().delete().eq('id', id);
  if (error) throw error;
  rems = rems.filter(r => r.id !== id); render();
}

/* ---------- vista ---------- */
function render() {
  const pend = rems.filter(r => !r.pagado).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.hora.localeCompare(b.hora));
  const done = rems.filter(r => r.pagado).sort((a, b) => String(b.ultimo_pago || b.fecha).localeCompare(String(a.ultimo_pago || a.fecha)));
  const ven = pend.filter(r => daysTo(r.fecha) < 0), hoy = pend.filter(r => daysTo(r.fecha) === 0);
  const prox = pend.filter(r => { const n = daysTo(r.fecha); return n >= 0 && n <= 7; });
  const later = pend.filter(r => daysTo(r.fecha) > 7);
  $('gVen').textContent = ven.length; $('gProx').textContent = prox.length;
  $('gTot').textContent = money(pend.reduce((a, r) => a + (r.monto || 0), 0));

  const card = r => {
    const e = r.pagado ? { cls: 'paid', txt: 'Pagado' } : estado(r);
    const rep = r.repetir === 'mensual' ? ' · se repite cada mes' : '';
    const last = r.ultimo_pago ? `<p class="mute rsm">Último pago: ${esc(longDate(r.ultimo_pago))}</p>` : '';
    return `<article class="rem ${e.cls}" data-id="${esc(r.id)}">
      <div class="remh"><h4>${esc(r.titulo)}</h4><span class="badge">${e.txt}</span></div>
      ${r.monto ? `<p class="remm num">${esc(money(r.monto))}</p>` : ''}
      <p class="rsm">${r.pagado ? 'Fecha límite: ' : ''}${esc(longDate(r.fecha))} · alarma ${esc(fmtHora(r.hora))}, ${AVISO[r.aviso_min] || r.aviso_min + ' min antes'}${rep}</p>
      ${last}${r.notas ? `<p class="rnotes">${esc(r.notas)}</p>` : ''}
      <div class="remacts">${r.pagado ? '<button type="button" data-a="undo">Volver a pendiente</button>' : '<button type="button" class="b-in" data-a="pay">Marcar pagado</button><button type="button" data-a="ics">Agregar al calendario</button><a class="btn" data-a="gcal" target="_blank" rel="noopener" href="' + esc(gcalUrl(r)) + '">Google Calendar</a>'}<button type="button" data-a="edit">Editar</button><button type="button" data-a="del">Eliminar</button></div>
    </article>`;
  };
  const group = (t, list) => list.length ? `<h3 class="gh">${t} <span class="mute">(${list.length})</span></h3>${list.map(card).join('')}` : '';
  let html = group('Vencidos', ven) + group('Vencen hoy', hoy) + group('Próximos 7 días', prox.filter(r => daysTo(r.fecha) > 0)) + group('Más adelante', later);
  if (!pend.length) html = `<div class="empty box"><b>No tienes pagos pendientes.</b><br>Crea un recordatorio con la fecha y la hora de la alarma, y aquí lo verás con los días que faltan.</div>`;
  if (done.length) html += `<details class="paidlist"><summary>Pagados (${done.length})</summary>${done.slice(0, 100).map(card).join('')}</details>`;
  $('gList').innerHTML = html;

  // aviso global y contador en la pestaña
  const urg = ven.length + hoy.length;
  $('gBadge').hidden = !urg; $('gBadge').textContent = urg;
  const parts = [];
  if (ven.length) parts.push(ven.length === 1 ? '1 pago vencido' : ven.length + ' pagos vencidos');
  if (hoy.length) parts.push(hoy.length === 1 ? '1 pago que vence hoy' : hoy.length + ' pagos que vencen hoy');
  $('pAlert').hidden = !parts.length || location.hash === '#pagos';
  $('pAlert').textContent = parts.length ? 'Tienes ' + parts.join(' y ') + '. Toca aquí para verlos.' : '';
  notifText();
}

/* ---------- formulario ---------- */
$('gMonto').addEventListener('input', e => { const d = e.target.value.replace(/\D/g, '').slice(0, 13); e.target.value = d ? '$ ' + Number(d).toLocaleString('es-CO') : ''; });
$('payMonto').addEventListener('input', e => { const d = e.target.value.replace(/\D/g, '').slice(0, 13); e.target.value = d ? '$ ' + Number(d).toLocaleString('es-CO') : ''; });
function resetForm() {
  editId = null; $('gForm').reset(); $('gFecha').value = today(); $('gHora').value = '09:00';
  $('gFormT').textContent = 'Nuevo recordatorio'; $('gBtn').textContent = 'Guardar recordatorio'; $('gCancel').hidden = true; $('gErr').textContent = '';
}
$('gNew').addEventListener('click', e => { e.preventDefault(); resetForm(); $('gForm').scrollIntoView({ behavior: 'smooth', block: 'start' }); setTimeout(() => $('gTit').focus({ preventScroll: true }), 300); });
$('gCancel').addEventListener('click', resetForm);
$('gForm').addEventListener('submit', async e => {
  e.preventDefault();
  const o = { titulo: $('gTit').value.trim(), monto: parse($('gMonto').value) || null, fecha: $('gFecha').value, hora: $('gHora').value || '09:00',
    aviso_min: Number($('gAviso').value), repetir: $('gRep').value, notas: $('gNotas').value.trim() || null };
  const miss = [!o.titulo && 'qué tienes que pagar', !o.fecha && 'la fecha'].filter(Boolean);
  if (miss.length) { $('gErr').textContent = 'Falta ' + miss.join(' y ') + '.'; return; }
  if (!editId) o.pagado = false;
  $('gBtn').disabled = true;
  try {
    const wasEdit = !!editId;
    if (editId) { const old = rems.find(r => r.id === editId); if (old && old.fecha !== o.fecha) forget(old); }
    await upsert(editId, o);
    toast(wasEdit ? 'Recordatorio actualizado' : 'Recordatorio guardado para el ' + longDate(o.fecha));
    resetForm();
    $('gList').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (er) { console.error(er); $('gErr').textContent = M.errMsg(); }
  $('gBtn').disabled = false;
});
function openEditRem(r) {
  editId = r.id;
  $('gTit').value = r.titulo; $('gMonto').value = r.monto ? '$ ' + r.monto.toLocaleString('es-CO') : '';
  $('gFecha').value = r.fecha; $('gHora').value = r.hora; $('gAviso').value = String(r.aviso_min); $('gRep').value = r.repetir; $('gNotas').value = r.notas || '';
  $('gFormT').textContent = 'Editar recordatorio'; $('gBtn').textContent = 'Guardar cambios'; $('gCancel').hidden = false; $('gErr').textContent = '';
  $('gForm').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ---------- acciones de cada tarjeta ---------- */
$('gList').addEventListener('click', async e => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const r = rems.find(x => x.id === b.closest('.rem').dataset.id); if (!r) return;
  const a = b.dataset.a;
  if (a === 'gcal') return; // el enlace se abre solo
  if (a === 'edit') openEditRem(r);
  if (a === 'ics') downloadIcs(r);
  if (a === 'pay') openPay(r);
  if (a === 'undo') { b.disabled = true; try { await upsert(r.id, { pagado: false }); toast('El recordatorio volvió a pendientes'); } catch (er) { toast(M.errMsg()); b.disabled = false; } }
  if (a === 'del') {
    b.disabled = true;
    try {
      await remove(r.id); forget(r);
      const { id, creado, ...data } = r;
      toast('Recordatorio eliminado', 'Deshacer', () => upsert(null, { ...data }).catch(() => toast(M.errMsg())));
    } catch (er) { b.disabled = false; toast(M.errMsg()); }
  }
});

/* ---------- marcar pagado ---------- */
$('payMet').innerHTML = M.METS.map(m => `<option>${esc(m)}</option>`).join('');
function openPay(r) {
  payId = r.id;
  $('payTxt').textContent = r.titulo + (r.repetir === 'mensual' ? ' · Al confirmar, el recordatorio pasa al mes siguiente.' : '');
  $('payMonto').value = r.monto ? '$ ' + r.monto.toLocaleString('es-CO') : '';
  $('payFecha').value = today(); $('payEg').checked = true; $('payFields').hidden = false; $('payErr').textContent = '';
  $('dPay').showModal();
}
$('payEg').addEventListener('change', () => { $('payFields').hidden = !$('payEg').checked; });
$('payCan').addEventListener('click', () => $('dPay').close());
$('fPay').addEventListener('submit', async e => {
  e.preventDefault();
  const r = rems.find(x => x.id === payId); if (!r) { $('dPay').close(); return; }
  const eg = $('payEg').checked, monto = parse($('payMonto').value), fecha = $('payFecha').value || today();
  if (eg && !monto) { $('payErr').textContent = 'Escribe la cantidad pagada, o desmarca «Registrar este pago como egreso».'; return; }
  $('payBtn').disabled = true;
  try {
    if (eg) await M.addEgreso({ fecha, desc: 'Pago: ' + r.titulo, cat: 'Deudas y créditos', metodo: $('payMet').value, monto });
    forget(r);
    if (r.repetir === 'mensual') {
      const next = addMonth(r.fecha);
      await upsert(r.id, { fecha: next, ultimo_pago: fecha });
      toast('Pago registrado. Próximo pago: ' + longDate(next));
    } else {
      await upsert(r.id, { pagado: true, ultimo_pago: fecha });
      toast('Pago registrado' + (eg ? ' y guardado como egreso' : ''));
    }
    $('dPay').close();
  } catch (er) { console.error(er); $('payErr').textContent = M.errMsg(); }
  $('payBtn').disabled = false;
});

/* ---------- calendario (.ics y Google Calendar) ---------- */
const icsEsc = s => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const fold = line => { const out = []; let cur = ''; for (const ch of line) { if (new TextEncoder().encode(cur + ch).length > 74) { out.push(cur); cur = ' ' + ch; } else cur += ch; } out.push(cur); return out.join('\r\n'); };
const stamp = d => d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + 'T' + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds()) + 'Z';
const localStamp = (fecha, hora, addMin = 0) => { const [H, m] = hhmm(hora).split(':').map(Number); const d = parseD(fecha); d.setHours(H, m + addMin, 0, 0); return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + 'T' + pad(d.getHours()) + pad(d.getMinutes()) + '00'; };
const summary = r => 'Pagar: ' + r.titulo + (r.monto ? ' (' + money(r.monto) + ')' : '');
const details = r => [r.monto ? 'Monto: ' + money(r.monto) : '', r.notas || '', 'Recordatorio de Mi Control Financiero'].filter(Boolean).join('\n');
function downloadIcs(r) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mi Control Financiero//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    'UID:' + r.id + '@mi-control-financiero', 'DTSTAMP:' + stamp(new Date()),
    'DTSTART:' + localStamp(r.fecha, r.hora), 'DTEND:' + localStamp(r.fecha, r.hora, 30),
    'SUMMARY:' + icsEsc(summary(r)), 'DESCRIPTION:' + icsEsc(details(r))];
  if (r.repetir === 'mensual') L.push('RRULE:FREQ=MONTHLY');
  L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEsc(summary(r)), 'TRIGGER:-PT' + (r.aviso_min || 0) + 'M', 'END:VALARM');
  if (r.aviso_min) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEsc('Hoy: ' + summary(r)), 'TRIGGER:PT0M', 'END:VALARM');
  L.push('END:VEVENT', 'END:VCALENDAR');
  const blob = new Blob([L.map(fold).join('\r\n') + '\r\n'], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = 'pago-' + r.titulo.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) + '.ics';
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast('Abre el archivo descargado para agregarlo a tu calendario con su alarma');
}
function gcalUrl(r) {
  let tz = 'America/Bogota'; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || tz; } catch (e) {}
  const p = new URLSearchParams({ action: 'TEMPLATE', text: summary(r), dates: localStamp(r.fecha, r.hora) + '/' + localStamp(r.fecha, r.hora, 30), details: details(r), ctz: tz });
  if (r.repetir === 'mensual') p.set('recur', 'RRULE:FREQ=MONTHLY');
  return 'https://calendar.google.com/calendar/render?' + p.toString();
}

/* ---------- alarmas mientras la app está abierta ---------- */
const keyOf = r => 'mcf-alarma-' + r.id + '-' + r.fecha;
const seen = r => { try { return localStorage.getItem(keyOf(r)) === '1'; } catch (e) { return false; } };
const mark = r => { try { localStorage.setItem(keyOf(r), '1'); } catch (e) {} };
const forget = r => { try { localStorage.removeItem(keyOf(r)); } catch (e) {} };
function beep() {
  try {
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    const ctx = new C(), t = ctx.currentTime;
    [0, 0.35, 0.7].forEach(dt => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = 880; g.gain.setValueAtTime(0.0001, t + dt); g.gain.exponentialRampToValueAtTime(0.3, t + dt + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dt + 0.25); o.connect(g).connect(ctx.destination); o.start(t + dt); o.stop(t + dt + 0.3); });
    setTimeout(() => ctx.close(), 1500);
  } catch (e) {}
}
async function notify(r) {
  const title = '⏰ ' + summary(r), body = estado(r).txt + ' · ' + longDate(r.fecha);
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
    if (reg) await reg.showNotification(title, { body, tag: 'mcf-' + r.id, icon: 'assets/icon-192.png', badge: 'assets/icon-192.png', data: { url: './#pagos' }, requireInteraction: true });
    else new Notification(title, { body, tag: 'mcf-' + r.id, icon: 'assets/icon-192.png' });
  } catch (e) { console.warn(e); }
}
function check() {
  if (!loaded) return;
  const now = Date.now(), due = rems.filter(r => !r.pagado && alarmAt(r).getTime() <= now && !seen(r));
  if (!due.length) return;
  due.forEach(r => { mark(r); notify(r); });
  beep();
  const r = due[0];
  toast(due.length === 1 ? '⏰ ' + summary(r) + ' · ' + estado(r).txt : '⏰ Tienes ' + due.length + ' pagos para estar al día', 'Ver', () => { location.hash = 'pagos'; });
}

/* ---------- permiso de notificaciones ---------- */
function notifText() {
  const el = $('gNotifTxt'), btn = $('gNotif');
  if (!('Notification' in window)) { el.textContent = 'Este navegador no permite notificaciones. En iPhone, instala la app en la pantalla de inicio (Compartir → Agregar a inicio) y ábrela desde el ícono. Mientras tanto, usa «Agregar al calendario».'; btn.hidden = true; return; }
  const p = Notification.permission;
  btn.hidden = p !== 'default';
  el.innerHTML = p === 'granted' ? '<span class="ok">Alarmas activadas en este dispositivo.</span>'
    : p === 'denied' ? 'Bloqueaste las notificaciones para esta página. Puedes permitirlas desde la configuración del navegador.'
    : 'Las alarmas del dispositivo están desactivadas.';
}
$('gNotif').addEventListener('click', async () => {
  try { await Notification.requestPermission(); } catch (e) {}
  notifText();
  if (Notification.permission === 'granted') { toast('Alarmas activadas'); beep(); }
});
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

/* ---------- conexión con app.js ---------- */
window.MCFPagos = {
  start(u) {
    if (user && user.id === u.id) return;
    user = u; rems = []; loaded = false; resetForm(); load();
    clearInterval(timer); timer = setInterval(check, 30000);
  },
  stop() { user = null; rems = []; loaded = false; clearInterval(timer); $('gList').innerHTML = ''; $('pAlert').hidden = true; $('gBadge').hidden = true; },
  onRoute(h) { if (h === 'pagos') $('pAlert').hidden = true; else if (loaded) render(); }
};
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && user) load(); });
resetForm(); notifText();
}
}
