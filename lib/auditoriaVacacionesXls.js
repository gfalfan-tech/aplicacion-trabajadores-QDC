import * as XLSX from 'xlsx-js-style';
import { ESCENARIOS } from '@/lib/auditoriaVacaciones';

// ---------------------------------------------------------------------------
// Formato del Excel de auditoría: cuadrícula con bordes, encabezados de color
// por grupo, filas alternadas, cifras con 2 decimales y semáforos en saldos y
// estados. Cada hoja se arma con el mismo constructor para que se vean igual.
// ---------------------------------------------------------------------------

const C = {
  navy: '153A5B',
  azul: '0F5C8C',
  teal: '1B7F8C',
  ambar: '8A5A00',
  verde: '2E7D32',
  gris: '5B6770',
  zebra: 'F2F7FB',
  borde: 'AEBBC6',
  total: 'D6E4F0',
  escA: 'E2F2E0',
  escB: 'FFF3CF',
  escC: 'FCE4D6',
  alerta: 'FFE08A',
  rojoTxt: 'B3261E',
  verdeTxt: '1B6E2B',
};

const fuente = (extra = {}) => ({ name: 'Calibri', sz: 10, ...extra });
const lado = (estilo = 'thin') => ({ style: estilo, color: { rgb: C.borde } });
const bordes = () => ({ top: lado(), bottom: lado(), left: lado(), right: lado() });
const relleno = (rgb) => ({ patternType: 'solid', fgColor: { rgb } });

const fecha = (iso) => {
  if (!iso) return '';
  const [a, m, d] = String(iso).slice(0, 10).split('-');
  return a && m && d ? `${d}-${m}-${a}` : String(iso);
};
const fechaHora = (iso) => (iso ? fecha(iso) + ' ' + String(iso).slice(11, 16) : '');

const FORMATOS = {
  n: '#,##0.00',
  s: '+#,##0.00;-#,##0.00;0.00',
  i: '0',
};

function celda(valor, tipo) {
  if (valor === '' || valor == null) return { t: 's', v: '' };
  if ((tipo === 'n' || tipo === 's' || tipo === 'i') && typeof valor === 'number') {
    return { t: 'n', v: valor, z: FORMATOS[tipo] };
  }
  return { t: 's', v: String(valor) };
}

/**
 * Construye una hoja con título, encabezados por grupo, cuadrícula y totales.
 * columnas: [{ h, w, tipo: 't'|'n'|'s'|'i'|'c', grupo?, color?, fondo? }]
 *   t = texto a la izquierda, c = texto centrado, n = decimales, s = decimales con signo, i = entero.
 */
function construirHoja({ titulo, subtitulo, columnas, filas, meta = [], totales, estiloCelda, altoEnc = 52 }) {
  const ws = {};
  const merges = [];
  const filasAlto = [];
  const nCols = columnas.length;
  const ref = (r, c) => XLSX.utils.encode_cell({ r, c });

  let r = 0;
  // Título
  ws[ref(r, 0)] = {
    t: 's',
    v: titulo,
    s: { font: fuente({ sz: 15, bold: true, color: { rgb: 'FFFFFF' } }), fill: relleno(C.navy), alignment: { vertical: 'center', horizontal: 'left' } },
  };
  for (let c = 1; c < nCols; c++) ws[ref(r, c)] = { t: 's', v: '', s: { fill: relleno(C.navy) } };
  merges.push({ s: { r, c: 0 }, e: { r, c: nCols - 1 } });
  filasAlto[r] = { hpt: 28 };
  r++;
  // Subtítulo
  ws[ref(r, 0)] = {
    t: 's',
    v: subtitulo || '',
    s: { font: fuente({ italic: true, color: { rgb: C.gris } }), alignment: { vertical: 'center', horizontal: 'left', wrapText: true } },
  };
  merges.push({ s: { r, c: 0 }, e: { r, c: nCols - 1 } });
  filasAlto[r] = { hpt: 20 };
  r++;
  r++; // fila en blanco

  // Banda de grupos (solo si las columnas traen grupo)
  if (columnas.some((c) => c.grupo)) {
    let inicio = 0;
    for (let c = 0; c <= nCols; c++) {
      const g = c < nCols ? columnas[c].grupo || '' : null;
      const gIni = columnas[inicio].grupo || '';
      if (c === nCols || g !== gIni) {
        const color = columnas[inicio].color || C.azul;
        for (let k = inicio; k < c; k++) {
          ws[ref(r, k)] = {
            t: 's',
            v: k === inicio ? gIni : '',
            s: {
              font: fuente({ bold: true, sz: 11, color: { rgb: 'FFFFFF' } }),
              fill: relleno(color),
              alignment: { horizontal: 'center', vertical: 'center' },
              border: bordes(),
            },
          };
        }
        if (c - inicio > 1) merges.push({ s: { r, c: inicio }, e: { r, c: c - 1 } });
        inicio = c;
      }
    }
    filasAlto[r] = { hpt: 22 };
    r++;
  }

  // Encabezados
  const filaEnc = r;
  columnas.forEach((col, c) => {
    ws[ref(r, c)] = {
      t: 's',
      v: col.h,
      s: {
        font: fuente({ bold: true, sz: 10, color: { rgb: 'FFFFFF' } }),
        fill: relleno(col.color || C.azul),
        alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
        border: bordes(),
      },
    };
  });
  filasAlto[r] = { hpt: altoEnc };
  r++;

  // Datos
  const primeraFila = r;
  filas.forEach((fila, i) => {
    columnas.forEach((col, c) => {
      const valor = fila[c];
      const base = celda(valor, col.tipo);
      const zebra = i % 2 === 1 ? C.zebra : 'FFFFFF';
      let s = {
        font: fuente(),
        fill: relleno(col.fondo || zebra),
        border: bordes(),
        alignment: {
          vertical: 'center',
          horizontal: col.tipo === 't' ? 'left' : 'center',
          wrapText: col.tipo === 't' || col.tipo === 'c',
        },
      };
      if (estiloCelda) {
        const extra = estiloCelda(fila, c, valor, meta[i] || {}, i) || {};
        s = {
          ...s,
          ...extra,
          font: { ...s.font, ...(extra.font || {}) },
          fill: extra.fill || s.fill,
          alignment: { ...s.alignment, ...(extra.alignment || {}) },
        };
      }
      ws[ref(r, c)] = { ...base, s };
    });
    r++;
  });
  const ultimaFila = r - 1;

  // Totales
  if (totales) {
    columnas.forEach((col, c) => {
      const v = totales[c];
      ws[ref(r, c)] = {
        ...celda(v, col.tipo),
        s: {
          font: fuente({ bold: true, sz: 11 }),
          fill: relleno(C.total),
          border: { top: lado('medium'), bottom: lado('medium'), left: lado(), right: lado() },
          alignment: { vertical: 'center', horizontal: col.tipo === 't' ? 'left' : 'center' },
        },
      };
    });
    filasAlto[r] = { hpt: 22 };
    r++;
  }

  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: r - 1, c: nCols - 1 } });
  ws['!cols'] = columnas.map((c) => ({ wch: c.w || 12 }));
  ws['!rows'] = filasAlto;
  ws['!merges'] = merges;
  if (filas.length) ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: filaEnc, c: 0 }, e: { r: ultimaFila, c: nCols - 1 } }) };
  // Congela título + encabezados para que se vean al desplazarse.
  ws['!views'] = [{ state: 'frozen', xSplit: 1, ySplit: filaEnc + 1, topLeftCell: XLSX.utils.encode_cell({ r: filaEnc + 1, c: 1 }) }];
  ws['!pageSetup'] = { orientation: 'landscape', fitToWidth: 1, fitToHeight: 0 };
  ws['!sheetPr'] = { pageSetUpPr: { fitToPage: true } };
  return ws;
}

const sumaCol = (filas, i) => Math.round(filas.reduce((s, f) => s + (Number(f[i]) || 0), 0) * 100) / 100;
const colorEstado = (estado) => {
  const e = String(estado || '');
  if (e.startsWith('Aprobada (')) return { fill: relleno('D6EFD8'), font: { bold: true, color: { rgb: C.verdeTxt } } };
  if (e.startsWith('Aprobada por jefe')) return { fill: relleno('FFF0C2'), font: { bold: true, color: { rgb: '7A5200' } } };
  if (e.startsWith('Pendiente')) return { fill: relleno('FFE9A8'), font: { bold: true, color: { rgb: '7A5200' } } };
  if (e.startsWith('Rechazada')) return { fill: relleno('F8D7DA'), font: { bold: true, color: { rgb: C.rojoTxt } } };
  if (e.startsWith('Cancelada')) return { fill: relleno('E4E6E8'), font: { bold: true, color: { rgb: C.gris } } };
  return null;
};

export function generarExcelAuditoria(aud) {
  const wb = XLSX.utils.book_new();
  const hoy = fecha(aud.hoy);
  const fin = fecha(aud.corteAnio);
  const sub = 'Valores exactos (2 decimales). La app muestra los días redondeados hacia abajo de 0,5 en 0,5; aquí no se redondea.';

  // ============================ 1. RESUMEN ============================
  const colsRes = [
    { h: 'Trabajador', w: 30, tipo: 't', grupo: 'TRABAJADOR', color: C.navy },
    { h: 'RUT', w: 13, tipo: 'c', grupo: 'TRABAJADOR', color: C.navy },
    { h: 'Cargo', w: 26, tipo: 't', grupo: 'TRABAJADOR', color: C.navy },
    { h: 'Fecha ingreso', w: 12, tipo: 'c', grupo: 'TRABAJADOR', color: C.navy },
    { h: 'Fecha de corte (carga base)', w: 14, tipo: 'c', grupo: 'CARGA BASE', color: C.azul },
    { h: 'Días de la carga base', w: 12, tipo: 'n', grupo: 'CARGA BASE', color: C.azul },
    { h: 'De ellos, pendientes de períodos anteriores', w: 15, tipo: 'n', grupo: 'CARGA BASE', color: C.azul },
    { h: 'Progresivos vigentes hoy', w: 12, tipo: 'i', grupo: 'CARGA BASE', color: C.azul },
    { h: `Acumulado automático corte→${hoy}`, w: 14, tipo: 'n', grupo: `SALDO AL ${hoy}`, color: C.teal },
    { h: 'Descontado por vacaciones aprobadas (post-corte)', w: 16, tipo: 'n', grupo: `SALDO AL ${hoy}`, color: C.teal },
    { h: 'Saldo hoy según la app', w: 12, tipo: 'n', grupo: `SALDO AL ${hoy}`, color: C.teal },
    { h: 'Saldo hoy recalculado (auditoría)', w: 14, tipo: 'n', grupo: `SALDO AL ${hoy}`, color: C.teal },
    { h: 'Diferencia app − recalculado', w: 13, tipo: 's', grupo: `SALDO AL ${hoy}`, color: C.teal },
    { h: 'Aprobadas (n)', w: 10, tipo: 'i', grupo: 'SOLICITUDES', color: C.ambar },
    { h: 'Días aprobados', w: 10, tipo: 'n', grupo: 'SOLICITUDES', color: C.ambar },
    { h: 'Aprobadas por jefe, falta RR.HH. (n)', w: 14, tipo: 'i', grupo: 'SOLICITUDES', color: C.ambar },
    { h: 'Días aprobados por jefe', w: 11, tipo: 'n', grupo: 'SOLICITUDES', color: C.ambar },
    { h: 'Pendientes de revisión (n)', w: 12, tipo: 'i', grupo: 'SOLICITUDES', color: C.ambar },
    { h: 'Días pendientes', w: 10, tipo: 'n', grupo: 'SOLICITUDES', color: C.ambar },
    { h: 'Rechazadas (n)', w: 10, tipo: 'i', grupo: 'SOLICITUDES', color: C.ambar },
    { h: 'Canceladas (n)', w: 10, tipo: 'i', grupo: 'SOLICITUDES', color: C.ambar },
    { h: 'Días aprobados con inicio futuro', w: 13, tipo: 'n', grupo: 'SOLICITUDES', color: C.ambar },
    { h: `Acumulado total corte→${fin}`, w: 14, tipo: 'n', grupo: `PROYECCIÓN AL ${fin}`, color: C.verde },
    { h: 'Escenario A: solo aprobadas', w: 15, tipo: 'n', grupo: `PROYECCIÓN AL ${fin}`, color: C.verde },
    { h: 'Escenario B: + aprobadas por jefe', w: 15, tipo: 'n', grupo: `PROYECCIÓN AL ${fin}`, color: C.verde },
    { h: 'Escenario C: + pendientes', w: 15, tipo: 'n', grupo: `PROYECCIÓN AL ${fin}`, color: C.verde },
    { h: 'Alertas (n)', w: 9, tipo: 'i', grupo: 'REVISIÓN', color: C.gris },
  ];
  const filasRes = aud.filas.map((f) => [
    f.trabajador.nombre_completo, f.trabajador.rut || '', f.trabajador.cargo || '',
    fecha(f.trabajador.fecha_ingreso), fecha(f.fechaCorte),
    f.base, f.pendAnterior, f.progHoy, f.acumHoy, f.descApp,
    f.saldoApp ?? '', f.saldoAuditoria, f.diferencia ?? '',
    f.conteo.aprobada, f.diasEstado.aprobada, f.conteo.aprobada_jefe, f.diasEstado.aprobada_jefe,
    f.conteo.pendiente, f.diasEstado.pendiente, f.conteo.rechazada, f.conteo.cancelada,
    f.diasEstado.aprobadaFutura, f.acumFin,
    f.escenarios.A.saldoFin, f.escenarios.B.saldoFin, f.escenarios.C.saldoFin,
    f.alertas.length,
  ]);
  const totRes = colsRes.map((_, i) => (i === 0 ? 'TOTAL' : i < 5 || i === 7 ? '' : sumaCol(filasRes, i)));
  const fondoEsc = { 23: C.escA, 24: C.escB, 25: C.escC };
  XLSX.utils.book_append_sheet(
    wb,
    construirHoja({
      titulo: `AUDITORÍA DE VACACIONES — Química del Campo SpA — al ${hoy}, con proyección al ${fin}`,
      subtitulo: sub,
      columnas: colsRes,
      filas: filasRes,
      totales: totRes,
      altoEnc: 62,
      estiloCelda: (fila, c, v) => {
        if (fondoEsc[c]) {
          return { fill: relleno(fondoEsc[c]), font: { bold: true, color: { rgb: Number(v) < 0 ? C.rojoTxt : '000000' } } };
        }
        if (c === 10) return { font: { bold: true } };
        if (c === 12 && Math.abs(Number(v) || 0) > 0.05) return { fill: relleno(C.alerta), font: { bold: true } };
        if (c === 26 && Number(v) > 0) return { fill: relleno(C.alerta), font: { bold: true } };
        if ([15, 16, 17, 18].includes(c) && Number(v) > 0) return { font: { bold: true, color: { rgb: '7A5200' } } };
        return null;
      },
    }),
    'Resumen'
  );

  // ========================== 2. MOVIMIENTOS ==========================
  const colsMov = [
    { h: 'Trabajador', w: 28, tipo: 't' },
    { h: 'RUT', w: 13, tipo: 'c' },
    { h: 'Fecha del movimiento', w: 12, tipo: 'c' },
    { h: 'Tipo de movimiento', w: 22, tipo: 'c' },
    { h: 'Desde', w: 11, tipo: 'c' },
    { h: 'Hasta', w: 11, tipo: 'c' },
    { h: 'Días (+ suma / − descuenta)', w: 13, tipo: 's' },
    { h: 'Estado', w: 30, tipo: 'c' },
    { h: 'Registrado el', w: 16, tipo: 'c' },
    { h: 'Primera firma (jefe directo)', w: 28, tipo: 't' },
    { h: 'Firma final / resolución RR.HH.', w: 28, tipo: 't' },
    { h: 'Comentario de resolución', w: 32, tipo: 't' },
    { h: 'Detalle', w: 60, tipo: 't' },
    { h: 'Descuenta en el saldo de hoy', w: 14, tipo: 'c' },
    { h: 'Esc. A', w: 8, tipo: 'c' },
    { h: 'Esc. B', w: 8, tipo: 'c' },
    { h: 'Esc. C', w: 8, tipo: 'c' },
  ];
  const filasMov = [];
  const metaMov = [];
  for (const f of aud.filas) {
    for (const m of f.movimientos) {
      filasMov.push([
        f.trabajador.nombre_completo, f.trabajador.rut || '', fecha(m.fecha), m.tipo,
        fecha(m.desde), fecha(m.hasta), m.dias, m.estado, fechaHora(m.registro), m.jefe, m.resolucion,
        m.comentario, m.detalle, m.descuentaHoy, m.escenarios.A, m.escenarios.B, m.escenarios.C,
      ]);
      metaMov.push({ tipo: m.tipo });
    }
  }
  XLSX.utils.book_append_sheet(
    wb,
    construirHoja({
      titulo: `MOVIMIENTOS DE VACACIONES POR TRABAJADOR — al ${hoy}`,
      subtitulo: 'Cada trabajador: carga base, acumulación automática, cada solicitud (con firmas) y acumulación proyectada. Filtra por nombre con la flecha del encabezado.',
      columnas: colsMov,
      filas: filasMov,
      meta: metaMov,
      altoEnc: 44,
      estiloCelda: (fila, c, v, meta) => {
        if (meta.tipo === 'Carga base') return { fill: relleno('DCEBF7'), font: { bold: true } };
        if (meta.tipo === 'Acumulación automática') return { fill: relleno('EEF1F3'), font: { italic: true } };
        if (meta.tipo === 'Acumulación proyectada') return { fill: relleno('E4F2E4'), font: { italic: true } };
        if (c === 6) return { font: { bold: true, color: { rgb: Number(v) < 0 ? C.rojoTxt : C.verdeTxt } } };
        if (c === 7) return colorEstado(v);
        if (c >= 13 && v === 'Sí') return { fill: relleno('D6EFD8'), font: { bold: true, color: { rgb: C.verdeTxt } } };
        return null;
      },
    }),
    'Movimientos'
  );

  // ========================= 3. PROYECCIÓN =========================
  const colsProy = [
    { h: 'Trabajador', w: 30, tipo: 't', grupo: 'TRABAJADOR', color: C.navy },
    { h: 'RUT', w: 13, tipo: 'c', grupo: 'TRABAJADOR', color: C.navy },
    { h: 'Saldo hoy (app)', w: 12, tipo: 'n', grupo: 'PUNTO DE PARTIDA', color: C.teal },
    { h: `Acumulación hoy→${fin}`, w: 14, tipo: 'n', grupo: 'PUNTO DE PARTIDA', color: C.teal },
    { h: 'Progresivos al cierre', w: 11, tipo: 'i', grupo: 'PUNTO DE PARTIDA', color: C.teal },
  ];
  const colorEsc = { A: C.verde, B: C.ambar, C: '9C4A12' };
  const fondoEscCol = { A: C.escA, B: C.escB, C: C.escC };
  for (const k of Object.keys(ESCENARIOS)) {
    const g = ESCENARIOS[k].nombre.toUpperCase();
    colsProy.push(
      { h: 'Días descontados', w: 11, tipo: 'n', grupo: g, color: colorEsc[k], fondo: undefined },
      { h: `Saldo al ${fin}`, w: 12, tipo: 'n', grupo: g, color: colorEsc[k] },
      { h: 'Pend. períodos anteriores', w: 13, tipo: 'n', grupo: g, color: colorEsc[k] },
      { h: 'Período actual', w: 11, tipo: 'n', grupo: g, color: colorEsc[k] }
    );
  }
  const filasProy = aud.filas.map((f) => {
    const fila = [f.trabajador.nombre_completo, f.trabajador.rut || '', f.saldoApp ?? '', Math.round((f.acumFin - f.acumHoy) * 100) / 100, f.progFin];
    for (const k of Object.keys(ESCENARIOS)) {
      const e = f.escenarios[k];
      fila.push(e.descuento, e.saldoFin, e.pendienteAnteriorFin, e.periodoActualFin);
    }
    return fila;
  });
  const totProy = colsProy.map((_, i) => (i === 0 ? 'TOTAL' : i === 1 || i === 4 ? '' : sumaCol(filasProy, i)));
  XLSX.utils.book_append_sheet(
    wb,
    construirHoja({
      titulo: `PROYECCIÓN DE SALDOS AL ${fin} — TRES ESCENARIOS`,
      subtitulo: 'A: solo vacaciones con firma final · B: suma las aprobadas por el jefe a la espera de RR.HH. · C: suma además las pendientes de revisión. Solo descuentan solicitudes con inicio hasta la fecha de cierre.',
      columnas: colsProy,
      filas: filasProy,
      totales: totProy,
      altoEnc: 48,
      estiloCelda: (fila, c, v) => {
        if (c >= 5) {
          const k = ['A', 'B', 'C'][Math.floor((c - 5) / 4)];
          const esSaldo = (c - 5) % 4 === 1;
          return {
            fill: relleno(fondoEscCol[k]),
            font: esSaldo ? { bold: true, color: { rgb: Number(v) < 0 ? C.rojoTxt : '000000' } } : {},
          };
        }
        if (c === 2) return { font: { bold: true } };
        return null;
      },
    }),
    `Proyección ${fin.slice(0, 5)}`
  );

  // ========================= 4. EN TRÁMITE =========================
  const colsTr = [
    { h: 'Trabajador', w: 30, tipo: 't' },
    { h: 'RUT', w: 13, tipo: 'c' },
    { h: 'Desde', w: 12, tipo: 'c' },
    { h: 'Hasta', w: 12, tipo: 'c' },
    { h: 'Días hábiles', w: 10, tipo: 'n' },
    { h: 'Estado', w: 38, tipo: 'c' },
    { h: 'Registrada el', w: 17, tipo: 'c' },
    { h: 'Primera firma (jefe)', w: 17, tipo: 'c' },
    { h: '¿Fechas ya pasaron?', w: 17, tipo: 'c' },
  ];
  const filasTr = [];
  for (const f of aud.filas) {
    for (const s of f.solicitudes) {
      if (s.estado !== 'pendiente' && s.estado !== 'aprobada_jefe') continue;
      filasTr.push([
        f.trabajador.nombre_completo, f.trabajador.rut || '', fecha(s.fecha_desde), fecha(s.fecha_hasta), Number(s.dias_habiles) || 0,
        s.estado === 'pendiente' ? 'Pendiente de revisión' : 'Aprobada por jefe, falta firma RR.HH.',
        fechaHora(s.created_at), s.fecha_aprobacion_jefe ? fecha(s.fecha_aprobacion_jefe) : '',
        s.fecha_hasta < aud.hoy ? 'SÍ — resolver' : 'No',
      ]);
    }
  }
  const totTr = colsTr.map((_, i) => (i === 0 ? `TOTAL (${filasTr.length} solicitudes)` : i === 4 ? sumaCol(filasTr, 4) : ''));
  XLSX.utils.book_append_sheet(
    wb,
    construirHoja({
      titulo: `SOLICITUDES EN TRÁMITE — al ${hoy}`,
      subtitulo: 'Solicitudes pendientes de revisión o aprobadas por el jefe directo que aún esperan la firma final de RR.HH.',
      columnas: colsTr,
      filas: filasTr.length ? filasTr : [['Sin solicitudes en trámite', '', '', '', '', '', '', '', '']],
      totales: filasTr.length ? totTr : null,
      estiloCelda: (fila, c, v) => {
        if (c === 5) return colorEstado(v);
        if (c === 8 && String(v).startsWith('SÍ')) return { fill: relleno('F8D7DA'), font: { bold: true, color: { rgb: C.rojoTxt } } };
        return null;
      },
    }),
    'En trámite'
  );

  // ============================ 5. ALERTAS ============================
  const colsAl = [
    { h: 'Trabajador', w: 30, tipo: 't' },
    { h: 'RUT', w: 13, tipo: 'c' },
    { h: 'Alerta', w: 120, tipo: 't' },
  ];
  const filasAl = [];
  for (const f of aud.filas) for (const a of f.alertas) filasAl.push([f.trabajador.nombre_completo, f.trabajador.rut || '', a]);
  XLSX.utils.book_append_sheet(
    wb,
    construirHoja({
      titulo: `ALERTAS DE LA AUDITORÍA — al ${hoy}`,
      subtitulo: 'Avisos que conviene revisar. No son necesariamente errores: indican solicitudes sin resolver, ediciones, fechas que cruzan el cierre o diferencias de saldo.',
      columnas: colsAl,
      filas: filasAl.length ? filasAl : [['—', '', 'Sin alertas.']],
      estiloCelda: (fila, c) => (c === 2 ? { alignment: { wrapText: true } } : null),
    }),
    'Alertas'
  );

  // ========================== 6. METODOLOGÍA ==========================
  const ej = aud.filas.find((f) => f.saldoApp != null) || aud.filas[0];
  const filasMet = [
    ['1. Carga base', 'Es la fila de vacaciones_saldo_inicial del trabajador. OJO: la app guarda UNA sola fila por trabajador y cada edición o carga de Excel la sobrescribe; por eso esta auditoría parte desde la carga vigente y su fecha de corte, no desde cargas anteriores.'],
    ['2. Tasa diaria', 'tasa = 15 ÷ 12 ÷ 30 = 0,041667 días por cada día corrido. Los días progresivos NO suben la tasa: ya vienen sumados completos dentro de la carga base.'],
    ['3. Días transcurridos', 'días = fecha de cálculo − fecha de corte (días corridos).'],
    ['4. Acumulado automático', 'acumulado = tasa diaria × días transcurridos.'],
    ['5. Descuento', 'Se descuentan los días hábiles de solicitudes con inicio POSTERIOR a la fecha de corte (las anteriores ya estaban en la carga base). Hoy la app solo descuenta las "aprobadas" con firma final.'],
    ['6. Saldo hoy', 'saldo = días de la carga base + acumulado automático − días descontados.'],
    ['7. Cuadratura', 'La columna "Saldo hoy recalculado" se calcula por separado y se compara con el saldo que muestra la app. Una diferencia mayor a 0,05 días genera una alerta.'],
    ['8. Proyección al cierre', 'acumulado al cierre = tasa diaria × días entre el corte y el cierre. Si el próximo día progresivo cae antes del cierre, se suma 1 día completo (supuesto de la auditoría).'],
    ['9. Escenarios', `A: ${ESCENARIOS.A.nombre}. B: ${ESCENARIOS.B.nombre}. C: ${ESCENARIOS.C.nombre}. Solo descuentan solicitudes con inicio entre la fecha de corte y el ${fin}. Rechazadas y canceladas nunca descuentan.`],
    ['10. Pendientes de períodos anteriores', 'Se consumen primero (FIFO): pendientes finales = máx(0, pendientes de la carga − días descontados). Período actual = saldo − pendientes.'],
  ];
  const ws6 = construirHoja({
    titulo: 'CÓMO SE CALCULA CADA NÚMERO',
    subtitulo: 'Fórmulas y reglas usadas en esta auditoría.',
    columnas: [
      { h: 'Concepto', w: 36, tipo: 't' },
      { h: 'Regla / fórmula', w: 130, tipo: 't' },
    ],
    filas: filasMet,
    estiloCelda: (fila, c) => (c === 0 ? { font: { bold: true, color: { rgb: C.navy } } } : null),
  });
  if (ej) {
    const filasEj = [
      ['Carga base', `${ej.base} días el ${fecha(ej.fechaCorte)} (incluye ${ej.progReconocidos} progresivo(s) completo(s))`],
      ['Tasa diaria', '15 ÷ 12 ÷ 30 = 0,041667 días por día'],
      ['Acumulado automático hasta hoy', `0,041667 × ${Math.round(ej.acumHoyIndep / (15 / 360))} días = ${ej.acumHoyIndep} días`],
      ['Descuento por aprobadas post-corte', `${ej.descApp} días`],
      ['Saldo hoy', `${ej.base} + ${ej.acumHoyIndep} − ${ej.descApp} = ${ej.saldoAuditoria} (la app muestra ${ej.saldoApp ?? '—'})`],
      [`Saldo al ${fin}, escenario A`, `${ej.base} + ${ej.acumFin} − ${ej.escenarios.A.descuento} = ${ej.escenarios.A.saldoFin}`],
    ];
    let r = filasMet.length + 4 + 1 + 1; // título, subtítulo, blanco, encabezado + datos
    r = 3 + 1 + filasMet.length + 1; // fila libre tras la tabla
    ws6[XLSX.utils.encode_cell({ r, c: 0 })] = {
      t: 's',
      v: `EJEMPLO CON DATOS REALES: ${ej.trabajador.nombre_completo}`,
      s: { font: fuente({ bold: true, sz: 11, color: { rgb: 'FFFFFF' } }), fill: relleno(C.verde), alignment: { vertical: 'center' }, border: bordes() },
    };
    ws6[XLSX.utils.encode_cell({ r, c: 1 })] = { t: 's', v: '', s: { fill: relleno(C.verde), border: bordes() } };
    ws6['!merges'].push({ s: { r, c: 0 }, e: { r, c: 1 } });
    ws6['!rows'][r] = { hpt: 22 };
    filasEj.forEach((fila, i) => {
      const rr = r + 1 + i;
      ws6[XLSX.utils.encode_cell({ r: rr, c: 0 })] = {
        t: 's', v: fila[0],
        s: { font: fuente({ bold: true, color: { rgb: C.navy } }), fill: relleno(i % 2 ? C.zebra : 'FFFFFF'), border: bordes(), alignment: { vertical: 'center', wrapText: true } },
      };
      ws6[XLSX.utils.encode_cell({ r: rr, c: 1 })] = {
        t: 's', v: fila[1],
        s: { font: fuente(), fill: relleno(i % 2 ? C.zebra : 'FFFFFF'), border: bordes(), alignment: { vertical: 'center', wrapText: true } },
      };
    });
    ws6['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: r + filasEj.length, c: 1 } });
  }
  XLSX.utils.book_append_sheet(wb, ws6, 'Metodología');

  XLSX.writeFile(wb, `Auditoria_Vacaciones_QDC_${aud.hoy}.xlsx`);
}
