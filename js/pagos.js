/* Mi Control Financiero — pagos por hacer y fiados por cobrar.
   Tabla "recordatorios" de Supabase:
   - tipo 'pagar'  → deudas y pagos propios (con alarma, repetición mensual).
   - tipo 'cobrar' → fiados: personas que me deben, con abonos parciales.
   Avisa con alarma mientras la app está abierta y exporta cada uno al
   calendario del celular (.ics o Google Calendar) para que suene aunque la
   app esté cerrada. */
{
const M = window.MCF;
if (M) {
const { $, esc, money, today, toast, parse } = M;
const T = () => M.sb.from('recordatorios');
const COLS = 'id,tipo,titulo,persona,telefono,monto,abonado,fecha,hora,aviso_min,repetir,notas,pagado,ultimo_pago,creado';
const MS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const AVISO = { 0: 'a la hora indicada', 60: '1 hora antes', 1440: '1 día antes', 4320: '3 días antes', 10080: '1 semana antes' };

/* Textos que cambian según se vea "lo que debo" o "me deben" */
const TX = {
  pagar: {
    intro: 'Anota lo que tienes que pagar, con su fecha y la hora de la alarma, para estar siempre al día.',
    nuevo: '+ Nuevo pago', formNuevo: 'Nuevo pago por hacer', tit: '¿Qué tienes que pagar?', titPh: 'Ej.: cuota de la moto, arriendo, tarjeta',
    monto: 'Monto (opcional)', fecha: 'Fecha de pago', ven: 'Vencidos', prox: 'Próximos 7 días', tot: 'Total por pagar',
    g: ['Vencidos', 'Vencen hoy', 'Próximos 7 días', 'Más adelante', 'Pagados'],
    vacio: '<b>No tienes pagos pendientes.</b><br>Crea uno con su fecha y la hora de la alarma, y aquí verás los días que faltan.'
  },
  cobrar: {
    intro: 'Anota a quién le fiaste, cuánto te debe y qué día quedó de pagarte. Puedes registrar abonos hasta que termine de pagar.',
    nuevo: '+ Nuevo fiado', formNuevo: 'Nuevo fiado', tit: '¿Qué se le fió?', titPh: 'Ej.: mercado, flete del 10 de diciembre',
    monto: 'Valor fiado (COP)', fecha: '¿Qué día te paga?', ven: 'Atrasados', prox: 'Pagan en 7 días', tot: 'Total por cobrar',
    g: ['Atrasados', 'Pagan hoy', 'Próximos 7 días', 'Más adelante', 'Ya pagaron'],
    vacio: '<b>Nadie te debe por ahora.</b><br>Cuando fíes algo, anota aquí a la persona, el valor y el día que te paga.'
  }
};

let rems = [], user = null, timer = 0, editId = null, payId = null, loaded = false;
let modo = (() => { try { return localStorage.getItem('mcf-modo-pagos') === 'cobrar' ? 'cobrar' : 'pagar'; } catch (e) { return 'pagar'; } })();

/* ---------- fechas ---------- */
const pad = n => String(n).padStart(2, '0');
const parseD = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const isoD = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const hhmm = h => String(h || '09:00').slice(0, 5);
const daysTo = s => Math.round((parseD(s) - parseD(today())) / 86400000);
const longDate = s => { const d = parseD(s); return DIAS[d.getDay()] + ' ' + d.getDate() + ' ' + MS[d.getMonth()] + ' ' + d.getFullYear(); };
const fmtHora = h => { const [H, m] = hhmm(h).split(':').map(Number); return ((H % 12) || 12) + ':' + pad(m) + (H < 12 ? ' a. m.' : ' p. m.'); };
function addMonth(s) { const [y, m, d] = s.split('-').map(Number); return isoD(new Date(y, m, Math.min(d, new Date(y, m + 1, 0).getDate()))); }
const alarmAt = r => { const [H, mi] = hhmm(r.hora).split(':').map(Number); const d = parseD(r.fecha); d.setHours(H, mi, 0, 0); return new Date(d.getTime() - (r.aviso_min || 0) * 60000); };
const saldo = r => r.tipo === 'cobrar' ? Math.max(0, (r.monto || 0) - (r.abonado || 0)) : (r.monto || 0);
function estado(r) {
  const n = daysTo(r.fecha), c = r.tipo === 'cobrar';
  if (n < 0) return { cls: 'late', txt: c ? (n === -1 ? 'Atrasado 1 día' : `Atrasado ${-n} días`) : (n === -1 ? 'Venció ayer' : `Venció hace ${-n} días`) };
  if (n === 0) return { cls: 'today', txt: c ? 'Paga hoy' : 'Vence hoy' };
  if (n === 1) return { cls: 'soon', txt: c ? 'Paga mañana' : 'Vence mañana' };
  if (n <= 7) return { cls: 'soon', txt: c ? `Paga en ${n} días` : `Vence en ${n} días` };
  return { cls: 'later', txt: `Faltan ${n} días` };
}
const norm = r => ({ ...r, tipo: r.tipo || 'pagar', monto: r.monto == null ? null : Number(r.monto), abonado: Number(r.abonado) || 0, hora: hhmm(r.hora) });

/* ---------- datos ---------- */
async function load() {
  const { data, error } = await T().select(COLS).order('fecha', { ascending: true }).limit(2000);
  if (error) { console.error(error); $('gList').innerHTML = '<p class="err">No se pudieron cargar los recordatorios. Revisa tu conexión.</p>'; return; }
  rems = data.map(norm); loaded = true; render(); check();
}
async function upsert(id, o) {
  const q = id ? T().update({ ...o, editado: new Date().toISOString() }).eq('id', id) : T().insert(o);
  const { data, error } = await q.select(COLS).single();
  if (error) throw error;
  const r = norm(data);
  rems = id ? rems.map(x => x.id === id ? r : x) : rems.concat(r);
  render(); return r;
}
async function remove(id) {
  const { error } = await T().delete().eq('id', id);
  if (error) throw error;
  rems = rems.filter(r => r.id !== id); render();
}

/* ---------- WhatsApp ---------- */
function waUrl(r) {
  let n = String(r.telefono || '').replace(/\D/g, '');
  if (!n) return '';
  if (n.length === 10 && n[0] === '3') n = '57' + n;   // celular colombiano sin indicativo
  const msg = `Hola ${r.persona || ''}, te escribo para recordarte el pago pendiente de ${r.titulo} por ${money(saldo(r))}, que quedamos para el ${longDate(r.fecha)}. ¡Muchas gracias!`;
  return 'https://wa.me/' + n + '?text=' + encodeURIComponent(msg.replace(/\s+/g, ' ').trim());
}

/* ---------- vista ---------- */
function applyModo() {
  const t = TX[modo];
  document.querySelector(`input[name="gmodo"][value="${modo}"]`).checked = true;
  $('gIntro').textContent = t.intro; $('gNew').textContent = t.nuevo;
  $('gVenL').textContent = t.ven; $('gProxL').textContent = t.prox; $('gTotL').textContent = t.tot;
  formLabels(modo);
}
function formLabels(tipo) {
  const t = TX[tipo], c = tipo === 'cobrar';
  $('gPerL').hidden = !c; $('gTelL').hidden = !c;
  $('gTitL').textContent = t.tit; $('gTit').placeholder = t.titPh;
  $('gMontoL').textContent = t.monto; $('gFechaL').textContent = t.fecha;
  $('gRep').closest('label').hidden = c;
  if (!editId) { $('gFormT').textContent = t.formNuevo; $('gBtn').textContent = c ? 'Guardar fiado' : 'Guardar pago'; }
}
function render() {
  applyModo();
  const mine = rems.filter(r => r.tipo === modo);
  const pend = mine.filter(r => !r.pagado).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.hora.localeCompare(b.hora));
  const done = mine.filter(r => r.pagado).sort((a, b) => String(b.ultimo_pago || b.fecha).localeCompare(String(a.ultimo_pago || a.fecha)));
  const ven = pend.filter(r => daysTo(r.fecha) < 0), hoy = pend.filter(r => daysTo(r.fecha) === 0);
  const prox = pend.filter(r => { const n = daysTo(r.fecha); return n > 0 && n <= 7; });
  const later = pend.filter(r => daysTo(r.fecha) > 7);
  $('gVen').textContent = ven.length; $('gProx').textContent = hoy.length + prox.length;
  $('gTot').textContent = money(pend.reduce((a, r) => a + saldo(r), 0));
  $('gTot').className = 'mid num ' + (modo === 'cobrar' ? 'in' : '');

  const card = r => {
    const c = r.tipo === 'cobrar', e = r.pagado ? { cls: 'paid', txt: c ? 'Ya pagó' : 'Pagado' } : estado(r);
    const rep = !c && r.repetir === 'mensual' ? ' · se repite cada mes' : '';
    const head = c ? esc(r.persona || 'Sin nombre') : esc(r.titulo);
    const sub = c ? `<p class="rsub">${esc(r.titulo)}</p>` : '';
    let amount = '';
    if (c) {
      amount = `<p class="remm num in">${r.pagado ? esc(money(r.monto)) : 'Debe ' + esc(money(saldo(r)))}</p>` +
        (r.abonado && !r.pagado ? `<p class="rsm">Ha abonado ${esc(money(r.abonado))} de ${esc(money(r.monto))}</p><div class="bar pos" aria-hidden="true"><i style="width:${Math.min(100, r.abonado / r.monto * 100).toFixed(1)}%"></i></div>` : '');
    } else if (r.monto) amount = `<p class="remm num">${esc(money(r.monto))}</p>`;
    const when = `<p class="rsm">${r.pagado ? (c ? 'Quedó de pagar el ' : 'Fecha límite: ') : (c ? 'Paga el ' : '')}${esc(longDate(r.fecha))} · alarma ${esc(fmtHora(r.hora))}, ${AVISO[r.aviso_min] || r.aviso_min + ' min antes'}${rep}</p>`;
    const last = r.ultimo_pago ? `<p class="rsm">${c ? 'Último pago recibido' : 'Último pago'}: ${esc(longDate(r.ultimo_pago))}</p>` : '';
    const wa = c && !r.pagado && r.telefono ? `<a class="btn" data-a="wa" target="_blank" rel="noopener" href="${esc(waUrl(r))}">Recordarle por WhatsApp</a>` : '';
    const acts = r.pagado
      ? '<button type="button" data-a="undo">Volver a pendiente</button>'
      : `<button type="button" class="b-in" data-a="pay">${c ? 'Registrar pago' : 'Marcar pagado'}</button>${wa}<button type="button" data-a="ics">Agregar al calendario</button><a class="btn" data-a="gcal" target="_blank" rel="noopener" href="${esc(gcalUrl(r))}">Google Calendar</a>`;
    return `<article class="rem ${e.cls}" data-id="${esc(r.id)}">
      <div class="remh"><h4>${head}</h4><span class="badge">${e.txt}</span></div>
      ${sub}${amount}${when}${last}${r.notas ? `<p class="rnotes">${esc(r.notas)}</p>` : ''}
      <div class="remacts">${acts}<button type="button" data-a="edit">Editar</button><button type="button" data-a="del">Eliminar</button></div>
    </article>`;
  };
  const g = TX[modo].g;
  const group = (t, list) => list.length ? `<h3 class="gh">${t} <span class="mute">(${list.length})</span></h3>${list.map(card).join('')}` : '';
  let html = group(g[0], ven) + group(g[1], hoy) + group(g[2], prox) + group(g[3], later);
  if (!pend.length) html = `<div class="empty box">${TX[modo].vacio}</div>`;
  if (done.length) html += `<details class="paidlist"><summary>${g[4]} (${done.length})</summary>${done.slice(0, 100).map(card).join('')}</details>`;
  $('gList').innerHTML = html;
  alerts();
  notifText();
}

/* ---------- aviso global y contador (cuenta pagos y fiados) ---------- */
function alerts() {
  const pend = rems.filter(r => !r.pagado);
  const cnt = (tipo, f) => pend.filter(r => r.tipo === tipo && f(daysTo(r.fecha))).length;
  const pv = cnt('pagar', n => n < 0), ph = cnt('pagar', n => n === 0), cv = cnt('cobrar', n => n < 0), ch = cnt('cobrar', n => n === 0);
  const urg = pv + ph + cv + ch;
  $('gBadge').hidden = !urg; $('gBadge').textContent = urg;
  const parts = [];
  if (pv) parts.push(pv === 1 ? '1 pago vencido' : pv + ' pagos vencidos');
  if (ph) parts.push(ph === 1 ? '1 pago que vence hoy' : ph + ' pagos que vencen hoy');
  if (cv) parts.push(cv === 1 ? '1 fiado atrasado por cobrar' : cv + ' fiados atrasados por cobrar');
  if (ch) parts.push(ch === 1 ? '1 fiado que te pagan hoy' : ch + ' fiados que te pagan hoy');
  const txt = parts.length > 1 ? parts.slice(0, -1).join(', ') + ' y ' + parts[parts.length - 1] : parts[0];
  $('pAlert').hidden = !parts.length || location.hash === '#pagos';
  $('pAlert').textContent = parts.length ? 'Tienes ' + txt + '. Toca aquí para verlos.' : '';
  $('pAlert').href = '#pagos';
}

/* ---------- selector "lo que debo / me deben" ---------- */
document.querySelectorAll('input[name="gmodo"]').forEach(i => i.addEventListener('change', () => {
  modo = i.value; try { localStorage.setItem('mcf-modo-pagos', modo); } catch (e) {}
  if (!editId) resetForm(); render();
}));

/* ---------- formulario ---------- */
const moneyInput = el => el.addEventListener('input', e => { const d = e.target.value.replace(/\D/g, '').slice(0, 13); e.target.value = d ? '$ ' + Number(d).toLocaleString('es-CO') : ''; });
moneyInput($('gMonto')); moneyInput($('payMonto'));
function resetForm() {
  editId = null; $('gForm').reset(); $('gFecha').value = today(); $('gHora').value = '09:00';
  $('gCancel').hidden = true; $('gErr').textContent = ''; formLabels(modo);
}
$('gNew').addEventListener('click', e => { e.preventDefault(); resetForm(); $('gForm').scrollIntoView({ behavior: 'smooth', block: 'start' }); setTimeout(() => (modo === 'cobrar' ? $('gPer') : $('gTit')).focus({ preventScroll: true }), 300); });
$('gCancel').addEventListener('click', resetForm);
$('gForm').addEventListener('submit', async e => {
  e.preventDefault();
  const old = editId ? rems.find(r => r.id === editId) : null;
  const tipo = old ? old.tipo : modo, c = tipo === 'cobrar';
  const o = { tipo, titulo: $('gTit').value.trim(), monto: parse($('gMonto').value) || null, fecha: $('gFecha').value, hora: $('gHora').value || '09:00',
    aviso_min: Number($('gAviso').value), repetir: c ? 'no' : $('gRep').value, notas: $('gNotas').value.trim() || null,
    persona: c ? ($('gPer').value.trim() || null) : null, telefono: c ? ($('gTel').value.trim() || null) : null };
  const miss = c
    ? [!o.persona && 'quién te debe', !o.titulo && 'qué se le fió', !o.monto && 'el valor', !o.fecha && 'la fecha']
    : [!o.titulo && 'qué tienes que pagar', !o.fecha && 'la fecha'];
  const m = miss.filter(Boolean);
  if (m.length) { $('gErr').textContent = 'Falta ' + (m.length > 1 ? m.slice(0, -1).join(', ') + ' y ' + m[m.length - 1] : m[0]) + '.'; return; }
  if (!old) { o.pagado = false; o.abonado = 0; }
  else if (c && o.monto && old.abonado >= o.monto && !old.pagado) { $('gErr').textContent = 'El valor no puede ser menor a lo que ya abonó (' + money(old.abonado) + ').'; return; }
  $('gBtn').disabled = true;
  try {
    if (old && old.fecha !== o.fecha) forget(old);
    await upsert(editId, o);
    toast(old ? 'Cambios guardados' : (c ? 'Fiado guardado: ' + o.persona + ' paga el ' : 'Pago guardado para el ') + longDate(o.fecha));
    resetForm();
    $('gList').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (er) { console.error(er); $('gErr').textContent = M.errMsg(); }
  $('gBtn').disabled = false;
});
function openEditRem(r) {
  if (r.tipo !== modo) { modo = r.tipo; render(); }
  editId = r.id; formLabels(r.tipo);
  $('gPer').value = r.persona || ''; $('gTel').value = r.telefono || '';
  $('gTit').value = r.titulo; $('gMonto').value = r.monto ? '$ ' + r.monto.toLocaleString('es-CO') : '';
  $('gFecha').value = r.fecha; $('gHora').value = r.hora; $('gAviso').value = String(r.aviso_min); $('gRep').value = r.repetir; $('gNotas').value = r.notas || '';
  $('gFormT').textContent = r.tipo === 'cobrar' ? 'Editar fiado' : 'Editar pago'; $('gBtn').textContent = 'Guardar cambios'; $('gCancel').hidden = false; $('gErr').textContent = '';
  $('gForm').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ---------- acciones de cada tarjeta ---------- */
$('gList').addEventListener('click', async e => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const r = rems.find(x => x.id === b.closest('.rem').dataset.id); if (!r) return;
  const a = b.dataset.a;
  if (a === 'gcal' || a === 'wa') return; // los enlaces se abren solos
  if (a === 'edit') openEditRem(r);
  if (a === 'ics') downloadIcs(r);
  if (a === 'pay') openPay(r);
  if (a === 'undo') {
    b.disabled = true;
    try { await upsert(r.id, r.tipo === 'cobrar' ? { pagado: false, abonado: 0 } : { pagado: false }); toast('Volvió a pendientes'); }
    catch (er) { toast(M.errMsg()); b.disabled = false; }
  }
  if (a === 'del') {
    b.disabled = true;
    try {
      await remove(r.id); forget(r);
      const { id, creado, ...data } = r;
      toast(r.tipo === 'cobrar' ? 'Fiado eliminado' : 'Pago eliminado', 'Deshacer', () => upsert(null, { ...data }).catch(() => toast(M.errMsg())));
    } catch (er) { b.disabled = false; toast(M.errMsg()); }
  }
});

/* ---------- registrar pago / abono ---------- */
$('payMet').innerHTML = M.METS.map(m => `<option>${esc(m)}</option>`).join('');
function openPay(r) {
  payId = r.id;
  const c = r.tipo === 'cobrar';
  $('payH').textContent = c ? 'Registrar pago de ' + (r.persona || 'fiado') : 'Marcar como pagado';
  $('payTxt').textContent = c
    ? `${r.titulo} · Debe ${money(saldo(r))}. Si recibes menos, queda como abono y el resto sigue pendiente.`
    : r.titulo + (r.repetir === 'mensual' ? ' · Al confirmar, el recordatorio pasa al mes siguiente.' : '');
  $('payEgL').textContent = c ? 'Registrar este dinero como ingreso en mis cuentas' : 'Registrar este pago como egreso en mis cuentas';
  $('payMontoL').textContent = c ? 'Cantidad recibida (COP)' : 'Cantidad pagada (COP)';
  const v = c ? saldo(r) : r.monto;
  $('payMonto').value = v ? '$ ' + v.toLocaleString('es-CO') : '';
  $('payFecha').value = today(); $('payEg').checked = true; $('payFields').hidden = false; $('payErr').textContent = '';
  $('payBtn').className = c ? 'b-in' : 'b-out';
  $('dPay').showModal();
}
$('payEg').addEventListener('change', () => {
  const r = rems.find(x => x.id === payId);
  // en un fiado la cantidad recibida siempre hace falta para calcular el saldo
  $('payFields').hidden = !$('payEg').checked && !(r && r.tipo === 'cobrar');
});
$('payCan').addEventListener('click', () => $('dPay').close());
$('fPay').addEventListener('submit', async e => {
  e.preventDefault();
  const r = rems.find(x => x.id === payId); if (!r) { $('dPay').close(); return; }
  const c = r.tipo === 'cobrar', reg = $('payEg').checked, monto = parse($('payMonto').value), fecha = $('payFecha').value || today();
  if ((c || reg) && !monto) { $('payErr').textContent = c ? 'Escribe cuánto te pagó.' : 'Escribe la cantidad pagada, o desmarca «Registrar este pago como egreso».'; return; }
  $('payBtn').disabled = true;
  try {
    if (c) {
      if (reg) await M.addIngreso({ fecha, desc: 'Cobro fiado: ' + (r.persona || '') + ' – ' + r.titulo, cat: 'Cobro de fiados', metodo: $('payMet').value, monto });
      const ab = (r.abonado || 0) + monto;
      if (ab >= (r.monto || 0)) {
        forget(r); await upsert(r.id, { abonado: r.monto, pagado: true, ultimo_pago: fecha });
        toast((r.persona || 'El fiado') + ' terminó de pagar' + (ab > r.monto ? ' (recibiste ' + money(ab - r.monto) + ' de más)' : ''));
      } else {
        await upsert(r.id, { abonado: ab, ultimo_pago: fecha });
        toast('Abono registrado. Todavía debe ' + money(r.monto - ab));
      }
    } else {
      if (reg) await M.addEgreso({ fecha, desc: 'Pago: ' + r.titulo, cat: 'Deudas y créditos', metodo: $('payMet').value, monto });
      forget(r);
      if (r.repetir === 'mensual') {
        const next = addMonth(r.fecha);
        await upsert(r.id, { fecha: next, ultimo_pago: fecha });
        toast('Pago registrado. Próximo pago: ' + longDate(next));
      } else {
        await upsert(r.id, { pagado: true, ultimo_pago: fecha });
        toast('Pago registrado' + (reg ? ' y guardado como egreso' : ''));
      }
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
const summary = r => r.tipo === 'cobrar'
  ? 'Cobrar a ' + (r.persona || '') + ': ' + r.titulo + ' (' + money(saldo(r)) + ')'
  : 'Pagar: ' + r.titulo + (r.monto ? ' (' + money(r.monto) + ')' : '');
const details = r => [r.tipo === 'cobrar' ? 'Saldo pendiente: ' + money(saldo(r)) : (r.monto ? 'Monto: ' + money(r.monto) : ''),
  r.telefono ? 'Celular: ' + r.telefono : '', r.notas || '', 'Recordatorio de Mi Control Financiero'].filter(Boolean).join('\n');
function downloadIcs(r) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mi Control Financiero//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    'UID:' + r.id + '@mi-control-financiero', 'DTSTAMP:' + stamp(new Date()),
    'DTSTART:' + localStamp(r.fecha, r.hora), 'DTEND:' + localStamp(r.fecha, r.hora, 30),
    'SUMMARY:' + icsEsc(summary(r)), 'DESCRIPTION:' + icsEsc(details(r))];
  if (r.tipo !== 'cobrar' && r.repetir === 'mensual') L.push('RRULE:FREQ=MONTHLY');
  L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEsc(summary(r)), 'TRIGGER:-PT' + (r.aviso_min || 0) + 'M', 'END:VALARM');
  if (r.aviso_min) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEsc('Hoy: ' + summary(r)), 'TRIGGER:PT0M', 'END:VALARM');
  L.push('END:VEVENT', 'END:VCALENDAR');
  const blob = new Blob([L.map(fold).join('\r\n') + '\r\n'], { type: 'text/calendar;charset=utf-8' });
  const base = (r.tipo === 'cobrar' ? 'cobro-' + (r.persona || '') : 'pago-' + r.titulo).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = (base || 'recordatorio') + '.ics';
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast('Abre el archivo descargado para agregarlo a tu calendario con su alarma');
}
function gcalUrl(r) {
  let tz = 'America/Bogota'; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || tz; } catch (e) {}
  const p = new URLSearchParams({ action: 'TEMPLATE', text: summary(r), dates: localStamp(r.fecha, r.hora) + '/' + localStamp(r.fecha, r.hora, 30), details: details(r), ctz: tz });
  if (r.tipo !== 'cobrar' && r.repetir === 'mensual') p.set('recur', 'RRULE:FREQ=MONTHLY');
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
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const title = '⏰ ' + summary(r), body = estado(r).txt + ' · ' + longDate(r.fecha);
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
  toast(due.length === 1 ? '⏰ ' + summary(r) + ' · ' + estado(r).txt : '⏰ Tienes ' + due.length + ' recordatorios para estar al día', 'Ver', () => {
    if (due.every(x => x.tipo === due[0].tipo)) { modo = due[0].tipo; }
    if (location.hash === '#pagos') render(); else location.hash = 'pagos';
  });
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
  onRoute(h) { if (h === 'pagos') $('pAlert').hidden = true; else if (loaded) alerts(); }
};
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && user) load(); });
resetForm(); applyModo(); notifText();
}
}
