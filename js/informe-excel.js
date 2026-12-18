/* Mi Control Financiero — generador del informe en Excel (.xlsx).
   Crea un libro con tres hojas (Resumen, Categorías y Movimientos), con
   formato de moneda COP, fórmulas, filtros y gráficas nativas de Excel.
   Solo necesita JSZip (js/vendor/jszip.min.js), que se carga al exportar. */
(function () {
  'use strict';

  /* ---------- utilidades XML ---------- */
  const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const NS_PKG_R = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const esc = s => String(s ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const colL = n => { let s = ''; n++; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  const A1 = (c, r) => colL(c) + r;
  const absRange = (sheet, c, r1, r2) => `'${sheet.replace(/'/g, "''")}'!$${colL(c)}$${r1}:$${colL(c)}$${r2}`;
  const absCell = (sheet, c, r) => `'${sheet.replace(/'/g, "''")}'!$${colL(c)}$${r}`;
  const serial = iso => { const [y, m, d] = iso.split('-').map(Number); return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000; };

  /* ---------- colores de la marca ---------- */
  const INK = '1A1817', TEAL = '0D7680', CLARET = '990F3D', PINK = 'FFE3DC', PAPER = 'FFF4F0', LINE = 'EEBFB2', MUTE = '6A524C';

  /* ---------- estilos (índices de cellXfs) ---------- */
  const S = { base: 0, title: 1, sub: 2, head: 3, text: 4, money: 5, moneyIn: 6, moneyOut: 7, date: 8, totLbl: 9, totMoney: 10,
    kpiLbl: 11, kpiIn: 12, kpiOut: 13, kpiBal: 14, pct: 15, int: 16, kpiInt: 17, section: 18, totPct: 19, totInt: 20, textIn: 21, textOut: 22, note: 23 };

  const stylesXml = () => {
    const fonts = [
      ['11', INK], ['18', INK, 'b'], ['10', MUTE, 'i'], ['11', 'FFFFFF', 'b'], ['11', INK, 'b'], ['16', TEAL, 'b'], ['16', CLARET, 'b'],
      ['16', INK, 'b'], ['10', MUTE], ['11', TEAL], ['11', CLARET], ['13', INK, 'b']
    ].map(([sz, color, fx]) => `<font>${fx === 'b' ? '<b/>' : ''}${fx === 'i' ? '<i/>' : ''}<sz val="${sz}"/><color rgb="FF${color}"/><name val="Calibri"/><family val="2"/></font>`);
    const fill = c => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`;
    const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>', fill(INK), fill(PINK), fill(PAPER)];
    const borders = [
      '<border><left/><right/><top/><bottom/><diagonal/></border>',
      `<border><left/><right/><top/><bottom style="thin"><color rgb="FF${LINE}"/></bottom><diagonal/></border>`,
      `<border><left/><right/><top style="medium"><color rgb="FF${INK}"/></top><bottom style="medium"><color rgb="FF${INK}"/></bottom><diagonal/></border>`
    ];
    // [font, fill, border, numFmt, alignment]
    const L = '<alignment horizontal="left" vertical="center"/>', C = '<alignment horizontal="center" vertical="center"/>',
      R = '<alignment horizontal="right" vertical="center"/>', W = '<alignment vertical="center" wrapText="1"/>';
    const xfs = [
      [0, 0, 0, 0, ''], [1, 0, 0, 0, L], [2, 0, 0, 0, L], [3, 2, 0, 0, '<alignment horizontal="center" vertical="center" wrapText="1"/>'],
      [0, 0, 1, 0, W], [0, 0, 1, 164, R], [9, 0, 1, 164, R], [10, 0, 1, 164, R], [0, 0, 1, 165, L], [4, 4, 2, 0, L], [4, 4, 2, 164, R],
      [8, 3, 0, 0, L], [5, 3, 0, 164, L], [6, 3, 0, 164, L], [7, 3, 0, 164, L], [0, 0, 1, 166, R], [0, 0, 1, 3, C], [7, 3, 0, 3, L],
      [11, 0, 0, 0, L], [4, 4, 2, 166, R], [4, 4, 2, 3, C], [9, 0, 1, 0, L], [10, 0, 1, 0, L], [2, 0, 0, 0, W]
    ].map(([f, fi, b, n, al]) => `<xf numFmtId="${n}" fontId="${f}" fillId="${fi}" borderId="${b}" xfId="0"${n ? ' applyNumberFormat="1"' : ''}${f ? ' applyFont="1"' : ''}${fi ? ' applyFill="1"' : ''}${b ? ' applyBorder="1"' : ''}${al ? ' applyAlignment="1">' + al + '</xf>' : '/>'}`);
    return HEAD + `<styleSheet xmlns="${NS_MAIN}">` +
      '<numFmts count="3"><numFmt numFmtId="164" formatCode="&quot;$ &quot;#,##0;[Red]\\-&quot;$ &quot;#,##0"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/><numFmt numFmtId="166" formatCode="0.0%"/></numFmts>' +
      `<fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="${borders.length}">${borders.join('')}</borders>` +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>` +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  };

  /* ---------- hoja ---------- */
  class Sheet {
    constructor(name) { this.name = name; this.rows = new Map(); this.merges = []; this.widths = []; this.heights = {}; this.freezeRows = 0; this.filter = null; this.charts = []; }
    set(c, r, v, s = 0, f = null) { if (!this.rows.has(r)) this.rows.set(r, new Map()); this.rows.get(r).set(c, { v, s, f }); }
    merge(c1, r1, c2, r2) { this.merges.push(`${A1(c1, r1)}:${A1(c2, r2)}`); }
    cellXml(c, r, { v, s, f }) {
      const at = ` r="${A1(c, r)}"${s ? ` s="${s}"` : ''}`;
      if (f) return typeof v === 'string' ? `<c${at} t="str"><f>${esc(f)}</f><v>${esc(v)}</v></c>` : `<c${at}><f>${esc(f)}</f>${v == null ? '' : `<v>${v}</v>`}</c>`;
      if (v == null || v === '') return `<c${at}/>`;
      if (typeof v === 'number') return `<c${at}><v>${Number.isFinite(v) ? v : 0}</v></c>`;
      return `<c${at} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
    }
    xml(index, selected) {
      const rows = [...this.rows.keys()].sort((a, b) => a - b).map(r => {
        const cells = [...this.rows.get(r).entries()].sort((a, b) => a[0] - b[0]).map(([c, d]) => this.cellXml(c, r, d)).join('');
        const ht = this.heights[r] ? ` ht="${this.heights[r]}" customHeight="1"` : '';
        return `<row r="${r}"${ht}>${cells}</row>`;
      }).join('');
      const pane = this.freezeRows ? `<pane ySplit="${this.freezeRows}" topLeftCell="A${this.freezeRows + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${this.freezeRows + 1}" sqref="A${this.freezeRows + 1}"/>` : '';
      const cols = this.widths.length ? `<cols>${this.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
      return HEAD + `<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_R}">` +
        `<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>` +
        `<sheetViews><sheetView workbookViewId="0" showGridLines="0"${selected ? ' tabSelected="1"' : ''}>${pane}</sheetView></sheetViews>` +
        `<sheetFormatPr defaultRowHeight="16"/>${cols}<sheetData>${rows}</sheetData>` +
        (this.filter ? `<autoFilter ref="${this.filter}"/>` : '') +
        (this.merges.length ? `<mergeCells count="${this.merges.length}">${this.merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '') +
        '<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>' +
        '<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>' +
        (this.charts.length ? `<drawing r:id="rId1"/>` : '') + '</worksheet>';
    }
  }

  /* ---------- gráficas ---------- */
  const strCache = vals => `<c:strCache><c:ptCount val="${vals.length}"/>${vals.map((v, i) => `<c:pt idx="${i}"><c:v>${esc(v)}</c:v></c:pt>`).join('')}</c:strCache>`;
  const numCache = vals => `<c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${vals.length}"/>${vals.map((v, i) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`).join('')}</c:numCache>`;
  const MONEY_FMT = '&quot;$ &quot;#,##0';
  const rich = (text, sz = 1300) => `<c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${sz}" b="1"/></a:pPr><a:r><a:rPr lang="es-CO" sz="${sz}" b="1"><a:solidFill><a:srgbClr val="${INK}"/></a:solidFill></a:rPr><a:t>${esc(text)}</a:t></a:r></a:p></c:rich></c:tx>`;

  function chartXml(ch) {
    const horiz = ch.type === 'bar';
    const sers = ch.series.map((s, i) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>` +
      `<c:tx><c:strRef><c:f>${esc(s.nameRef)}</c:f>${strCache([s.name])}</c:strRef></c:tx>` +
      `<c:spPr><a:solidFill><a:srgbClr val="${s.color}"/></a:solidFill></c:spPr><c:invertIfNegative val="0"/>` +
      (ch.labels ? `<c:dLbls><c:numFmt formatCode="${MONEY_FMT}" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr><c:dLblPos val="outEnd"/><c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>` : '') +
      `<c:cat><c:strRef><c:f>${esc(ch.catRef)}</c:f>${strCache(ch.cats)}</c:strRef></c:cat>` +
      `<c:val><c:numRef><c:f>${esc(s.ref)}</c:f>${numCache(s.values)}</c:numRef></c:val></c:ser>`).join('');
    const grid = `<c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E8D5CF"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>`;
    const axLine = `<c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="${INK}"/></a:solidFill></a:ln></c:spPr>`;
    return HEAD + `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${NS_R}">` +
      '<c:roundedCorners val="0"/><c:chart>' +
      `<c:title>${rich(ch.title)}<c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/>` +
      `<c:plotArea><c:layout/><c:barChart><c:barDir val="${horiz ? 'bar' : 'col'}"/><c:grouping val="clustered"/><c:varyColors val="0"/>${sers}` +
      `<c:gapWidth val="${horiz ? 50 : 70}"/><c:axId val="5001"/><c:axId val="5002"/></c:barChart>` +
      `<c:catAx><c:axId val="5001"/><c:scaling><c:orientation val="${horiz ? 'maxMin' : 'minMax'}"/></c:scaling><c:delete val="0"/><c:axPos val="${horiz ? 'l' : 'b'}"/>` +
      `<c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/>${axLine}` +
      `<c:crossAx val="5002"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>` +
      `<c:valAx><c:axId val="5002"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="${horiz && ch.labels ? 1 : 0}"/><c:axPos val="${horiz ? 'b' : 'l'}"/>${grid}` +
      `<c:numFmt formatCode="${MONEY_FMT}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>` +
      `<c:crossAx val="5001"/><c:crosses val="${horiz ? 'max' : 'autoZero'}"/><c:crossBetween val="between"/></c:valAx>` +
      `<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr></c:plotArea>` +
      (ch.series.length > 1 ? '<c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend>' : '') +
      '<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>' +
      `<c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="${LINE}"/></a:solidFill></a:ln></c:spPr>` +
      `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1000"><a:solidFill><a:srgbClr val="${INK}"/></a:solidFill><a:latin typeface="Calibri"/></a:defRPr></a:pPr><a:endParaRPr lang="es-CO"/></a:p></c:txPr>` +
      '</c:chartSpace>';
  }

  function drawingXml(charts) {
    const anchors = charts.map((ch, i) => {
      const [c1, r1, c2, r2] = ch.anchor;
      return `<xdr:twoCellAnchor editAs="oneCell"><xdr:from><xdr:col>${c1}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${r1}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>` +
        `<xdr:to><xdr:col>${c2}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${r2}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>` +
        `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="Gráfico ${i + 1}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>` +
        '<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">' +
        `<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId${i + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`;
    }).join('');
    return HEAD + `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${NS_R}">${anchors}</xdr:wsDr>`;
  }
  const rels = list => HEAD + `<Relationships xmlns="${NS_PKG_R}">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`).join('')}</Relationships>`;
  const T = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';

  /* ---------- construcción del informe ---------- */
  const MES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const MS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

  function catSection(sh, startRow, title, list, color, sheetName) {
    // list: [[categoría, total, cantidad]], ordenada de mayor a menor
    let r = startRow;
    sh.set(0, r, title, S.section); sh.heights[r] = 22; r++;
    if (!list.length) { sh.set(0, r, 'Sin movimientos de este tipo en el periodo.', S.note); return { next: r + 3, chart: null }; }
    ['Categoría', 'Total', '% del total', 'Movimientos'].forEach((h, c) => sh.set(c, r, h, S.head)); sh.heights[r] = 22;
    const h = r; r++;
    const first = r, total = list.reduce((a, x) => a + x[1], 0), last = first + list.length - 1, tot = last + 1;
    list.forEach(([cat, v, n], i) => {
      const rr = first + i;
      sh.set(0, rr, cat, S.text); sh.set(1, rr, v, S.money);
      sh.set(2, rr, total ? v / total : 0, S.pct, `IF($B$${tot}=0,0,B${rr}/$B$${tot})`);
      sh.set(3, rr, n, S.int);
    });
    sh.set(0, tot, 'Total', S.totLbl); sh.set(1, tot, total, S.totMoney, `SUM(B${first}:B${last})`);
    sh.set(2, tot, 1, S.totPct, `IF(B${tot}=0,0,1)`); sh.set(3, tot, list.reduce((a, x) => a + x[2], 0), S.totInt, `SUM(D${first}:D${last})`);
    const rowsTall = Math.max(16, list.length * 2 + 6);
    const chart = {
      type: 'bar', labels: true, title, anchor: [5, h - 2, 13, h - 2 + rowsTall],
      catRef: absRange(sheetName, 0, first, last), cats: list.map(x => x[0]),
      series: [{ name: 'Total', nameRef: absCell(sheetName, 1, h), ref: absRange(sheetName, 1, first, last), values: list.map(x => x[1]), color }]
    };
    return { next: Math.max(tot + 3, h - 2 + rowsTall + 2), chart };
  }

  async function build(movs, opts = {}) {
    if (!window.JSZip) throw new Error('JSZip no está cargado');
    const periodo = opts.periodo || 'Todo el historial';
    const now = new Date();
    const hoy = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
    const list = movs.slice().sort((a, b) => a.fecha.localeCompare(b.fecha) || String(a.creado || '').localeCompare(String(b.creado || '')));

    /* ===== Hoja 1: Resumen ===== */
    const R = new Sheet('Resumen');
    R.widths = [16, 17, 17, 17, 14, 3];
    R.set(0, 1, 'Mi Control Financiero · Informe', S.title); R.merge(0, 1, 4, 1); R.heights[1] = 30;
    R.set(0, 2, `Periodo: ${periodo}  ·  Generado el ${hoy}  ·  Valores en pesos colombianos (COP)`, S.sub); R.merge(0, 2, 4, 2);

    const months = new Map();
    for (const m of list) {
      const k = m.fecha.slice(0, 7);
      if (!months.has(k)) months.set(k, { i: 0, e: 0, n: 0 });
      const o = months.get(k); o.n++; if (m.tipo === 'ingreso') o.i += m.monto; else o.e += m.monto;
    }
    const mk = [...months.keys()].sort();
    const multiYear = new Set(mk.map(k => k.slice(0, 4))).size > 1;
    const label = k => multiYear ? `${MS[+k.slice(5) - 1]} ${k.slice(0, 4)}` : `${MES[+k.slice(5) - 1]} ${k.slice(0, 4)}`;

    const hr = 10, first = 11, last = first + Math.max(mk.length, 1) - 1, tot = last + 1;
    const tI = mk.reduce((a, k) => a + months.get(k).i, 0), tE = mk.reduce((a, k) => a + months.get(k).e, 0);

    // indicadores: etiqueta en A:B y valor en C:D, uno debajo del otro
    [['Total de ingresos', S.kpiIn, tI, `B${tot}`], ['Total de egresos', S.kpiOut, tE, `C${tot}`], ['Balance (ingresos − egresos)', S.kpiBal, tI - tE, `D${tot}`]]
      .forEach(([lbl, st, v, f], i) => {
        const r = 4 + i;
        R.set(0, r, lbl, S.kpiLbl); R.set(1, r, null, S.kpiLbl); R.merge(0, r, 1, r);
        R.set(2, r, v, st, f); R.set(3, r, null, st); R.merge(2, r, 3, r);
        R.heights[r] = 26;
      });
    R.set(0, 7, `${list.length} movimientos registrados en el periodo.`, S.sub); R.merge(0, 7, 4, 7);

    R.set(0, 9, 'Resumen por mes', S.section); R.heights[9] = 22;
    ['Mes', 'Ingresos', 'Egresos', 'Balance', 'Movimientos'].forEach((h, c) => R.set(c, hr, h, S.head)); R.heights[hr] = 22;
    if (mk.length) {
      mk.forEach((k, i) => {
        const r = first + i, o = months.get(k);
        R.set(0, r, label(k), S.text); R.set(1, r, o.i, S.moneyIn); R.set(2, r, o.e, S.moneyOut);
        R.set(3, r, o.i - o.e, S.money, `B${r}-C${r}`); R.set(4, r, o.n, S.int);
      });
    } else {
      R.set(0, first, 'Sin movimientos', S.text); [1, 2, 3].forEach(c => R.set(c, first, 0, S.money)); R.set(4, first, 0, S.int);
    }
    R.set(0, tot, 'Total', S.totLbl); R.set(1, tot, tI, S.totMoney, `SUM(B${first}:B${last})`); R.set(2, tot, tE, S.totMoney, `SUM(C${first}:C${last})`);
    R.set(3, tot, tI - tE, S.totMoney, `B${tot}-C${tot}`); R.set(4, tot, list.length, S.totInt, `SUM(E${first}:E${last})`);
    if (mk.length) {
      R.charts.push({
        type: 'col', title: 'Ingresos y egresos por mes', anchor: [6, 3, 16, Math.max(26, tot + 1)],
        catRef: absRange('Resumen', 0, first, last), cats: mk.map(label),
        series: [
          { name: 'Ingresos', nameRef: absCell('Resumen', 1, hr), ref: absRange('Resumen', 1, first, last), values: mk.map(k => months.get(k).i), color: TEAL },
          { name: 'Egresos', nameRef: absCell('Resumen', 2, hr), ref: absRange('Resumen', 2, first, last), values: mk.map(k => months.get(k).e), color: CLARET }
        ]
      });
    }
    R.set(0, tot + 2, 'Las cifras se calculan con fórmulas: si corriges un valor en la hoja, los totales se actualizan.', S.note); R.merge(0, tot + 2, 4, tot + 2); R.heights[tot + 2] = 30;

    /* ===== Hoja 2: Categorías ===== */
    const C = new Sheet('Categorías');
    C.widths = [28, 17, 13, 13, 3];
    C.set(0, 1, 'Ingresos y egresos por categoría', S.title); C.merge(0, 1, 3, 1); C.heights[1] = 30;
    C.set(0, 2, `Periodo: ${periodo}`, S.sub); C.merge(0, 2, 3, 2);
    const group = tipo => {
      const g = new Map();
      for (const m of list) if (m.tipo === tipo) { const o = g.get(m.cat) || [m.cat, 0, 0]; o[1] += m.monto; o[2]++; g.set(m.cat, o); }
      return [...g.values()].sort((a, b) => b[1] - a[1]);
    };
    const e1 = catSection(C, 4, 'Egresos por categoría', group('egreso'), CLARET, 'Categorías');
    if (e1.chart) C.charts.push(e1.chart);
    const i1 = catSection(C, e1.next, 'Ingresos por categoría', group('ingreso'), TEAL, 'Categorías');
    if (i1.chart) C.charts.push(i1.chart);

    /* ===== Hoja 3: Movimientos ===== */
    const M = new Sheet('Movimientos');
    M.widths = [12, 10, 42, 22, 22, 16, 16, 18];
    M.set(0, 1, 'Detalle de movimientos', S.title); M.merge(0, 1, 4, 1); M.heights[1] = 30;
    M.set(0, 2, `Periodo: ${periodo}  ·  Usa las flechas del encabezado para filtrar u ordenar.`, S.sub); M.merge(0, 2, 7, 2);
    const H = 4;
    ['Fecha', 'Tipo', 'Descripción', 'Categoría', 'Método de pago', 'Ingreso', 'Egreso', 'Saldo acumulado'].forEach((h, c) => M.set(c, H, h, S.head));
    M.heights[H] = 24; M.freezeRows = H;
    let saldo = 0;
    list.forEach((m, i) => {
      const r = H + 1 + i, inc = m.tipo === 'ingreso';
      saldo += inc ? m.monto : -m.monto;
      M.set(0, r, serial(m.fecha), S.date); M.set(1, r, inc ? 'Ingreso' : 'Egreso', inc ? S.textIn : S.textOut);
      M.set(2, r, m.desc, S.text); M.set(3, r, m.cat, S.text); M.set(4, r, m.metodo, S.text);
      M.set(5, r, inc ? m.monto : null, S.moneyIn); M.set(6, r, inc ? null : m.monto, S.moneyOut);
      M.set(7, r, saldo, S.money, i === 0 ? `F${r}-G${r}` : `H${r - 1}+F${r}-G${r}`);
    });
    const mLast = H + Math.max(list.length, 1), mTot = mLast + 1;
    if (!list.length) M.set(0, H + 1, 'Sin movimientos en el periodo', S.text);
    M.filter = `A${H}:H${mLast}`;
    M.set(0, mTot, 'Total', S.totLbl); for (let c = 1; c <= 4; c++) M.set(c, mTot, null, S.totLbl);
    M.set(5, mTot, tI, S.totMoney, `SUBTOTAL(9,F${H + 1}:F${mLast})`); M.set(6, mTot, tE, S.totMoney, `SUBTOTAL(9,G${H + 1}:G${mLast})`);
    M.set(7, mTot, tI - tE, S.totMoney, `F${mTot}-G${mTot}`);

    /* ===== empaquetado ===== */
    const sheets = [R, C, M];
    const zip = new window.JSZip();
    let chartN = 0, drawN = 0;
    const ct = [];
    sheets.forEach((sh, i) => {
      const n = i + 1;
      zip.file(`xl/worksheets/sheet${n}.xml`, sh.xml(n, i === 0));
      ct.push(`<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`);
      if (sh.charts.length) {
        drawN++;
        zip.file(`xl/worksheets/_rels/sheet${n}.xml.rels`, rels([['rId1', T + 'drawing', `../drawings/drawing${drawN}.xml`]]));
        zip.file(`xl/drawings/drawing${drawN}.xml`, drawingXml(sh.charts));
        ct.push(`<Override PartName="/xl/drawings/drawing${drawN}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`);
        const dr = sh.charts.map((ch, j) => {
          chartN++;
          zip.file(`xl/charts/chart${chartN}.xml`, chartXml(ch));
          ct.push(`<Override PartName="/xl/charts/chart${chartN}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`);
          return [`rId${j + 1}`, T + 'chart', `../charts/chart${chartN}.xml`];
        });
        zip.file(`xl/drawings/_rels/drawing${drawN}.xml.rels`, rels(dr));
      }
    });
    zip.file('xl/workbook.xml', HEAD + `<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_R}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>` +
      sheets.map((sh, i) => `<sheet name="${esc(sh.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets>' +
      `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="2" hidden="1">'Movimientos'!$A$${H}:$H$${mLast}</definedName></definedNames>` +
      '<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>');
    zip.file('xl/_rels/workbook.xml.rels', rels([...sheets.map((s, i) => [`rId${i + 1}`, T + 'worksheet', `worksheets/sheet${i + 1}.xml`]), [`rId${sheets.length + 1}`, T + 'styles', 'styles.xml']]));
    zip.file('xl/styles.xml', stylesXml());
    const iso = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    zip.file('docProps/core.xml', HEAD + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      `<dc:title>Informe Mi Control Financiero</dc:title><dc:creator>Mi Control Financiero</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${iso}</dcterms:modified></cp:coreProperties>`);
    zip.file('docProps/app.xml', HEAD + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Mi Control Financiero</Application></Properties>');
    zip.file('_rels/.rels', rels([['rId1', T + 'officeDocument', 'xl/workbook.xml'], ['rId2', 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', 'docProps/core.xml'], ['rId3', T + 'extended-properties', 'docProps/app.xml']]));
    zip.file('[Content_Types].xml', HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
      ct.join('') + '</Types>');
    return zip.generateAsync({ type: opts.zipType || 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', compression: 'DEFLATE' });
  }

  window.MCFExcel = { build };
})();
