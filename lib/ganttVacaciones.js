// Carta Gantt de vacaciones: lógica pura (sin acceso a base de datos) y
// generador del HTML imprimible en hoja carta horizontal.
//
// Muestra, por trabajador activo, los días en que estará ausente por
// vacaciones, con un color según el estado de la solicitud:
//   - aprobada        → aprobada por jefe y RR.HH. (firma final)
//   - aprobada_jefe   → aprobada solo por el jefe (falta RR.HH.)
//   - pendiente       → solicitada, aún sin aprobar
// Las solicitudes rechazadas y canceladas NO se dibujan.

export const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];
const INICIAL_DIA = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];

// Prioridad si dos solicitudes coincidieran en un mismo día (gana la más firme).
const RANGO = { aprobada: 3, aprobada_jefe: 2, pendiente: 1 };

export const LEYENDA = [
  { clave: 'aprobada', texto: 'Aprobada por jefe y RR.HH.' },
  { clave: 'aprobada_jefe', texto: 'Aprobada solo por el jefe (falta RR.HH.)' },
  { clave: 'pendiente', texto: 'Solicitada, aún sin aprobar' },
];

const MAX_MESES = 4;

const aUTC = (iso) => Date.parse(`${iso}T00:00:00Z`);
const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export const fechaCL = (iso) => {
  if (!iso) return '';
  const [a, m, d] = String(iso).slice(0, 10).split('-');
  return `${d}-${m}-${a}`;
};

// Devuelve un texto de error, o '' si el rango es válido.
// Máximo 4 meses calendario contando el mes de inicio (ej.: 01-ene a 30-abr).
export function validarRango(desde, hasta) {
  if (!desde || !hasta) return 'Elige las fechas Desde y Hasta.';
  if (hasta < desde) return 'La fecha Hasta no puede ser anterior a Desde.';
  const [y, m] = desde.split('-').map(Number);
  const ultimo = new Date(Date.UTC(y, m - 1 + MAX_MESES, 0)).toISOString().slice(0, 10);
  if (hasta > ultimo) {
    return `El rango máximo es de ${MAX_MESES} meses (para que quepa legible en una hoja carta). Con ese inicio, la fecha Hasta puede llegar hasta el ${fechaCL(ultimo)}.`;
  }
  return '';
}

// Primer día del mes actual y último día del 4° mes (rango por defecto).
export function rangoPorDefecto(hoyISO) {
  const [y, m] = hoyISO.split('-').map(Number);
  const desde = `${y}-${String(m).padStart(2, '0')}-01`;
  const hasta = new Date(Date.UTC(y, m - 1 + MAX_MESES, 0)).toISOString().slice(0, 10);
  return { desde, hasta };
}

/**
 * @param datos {trabajadores, solicitudes} (misma respuesta de /api/admin/auditoria-vacaciones)
 * @param opc   {desde, hasta, jefeId, soloConVacaciones, feriados:Set<ISO>, hoy}
 */
export function construirGantt(datos, opc) {
  const { desde, hasta, jefeId = '', soloConVacaciones = false, feriados = new Set(), hoy = '' } = opc;

  // Días del rango.
  const dias = [];
  for (let t = aUTC(desde); t <= aUTC(hasta); t += 86400000) {
    const d = new Date(t);
    const iso = d.toISOString().slice(0, 10);
    const dow = d.getUTCDay();
    dias.push({
      iso,
      dia: d.getUTCDate(),
      dow,
      inicial: INICIAL_DIA[dow],
      finde: dow === 0 || dow === 6,
      feriado: feriados.has(iso),
      hoy: iso === hoy,
      primeroDeMes: d.getUTCDate() === 1,
      mes: d.getUTCMonth(),
      anio: d.getUTCFullYear(),
    });
  }

  // Bloques de meses para el encabezado.
  const meses = [];
  dias.forEach((d, i) => {
    const ult = meses[meses.length - 1];
    if (ult && ult.mes === d.mes && ult.anio === d.anio) ult.span += 1;
    else meses.push({ mes: d.mes, anio: d.anio, span: 1, inicio: i });
  });

  const indice = new Map(dias.map((d, i) => [d.iso, i]));

  const activos = (datos.trabajadores || [])
    .filter((t) => (t.estado || 'activo') !== 'inactivo')
    .filter((t) => !jefeId || t.jefe_directo_id === jefeId)
    .sort((a, b) => String(a.nombre_completo || '').trim().localeCompare(String(b.nombre_completo || '').trim(), 'es'));

  const porTrabajador = new Map();
  for (const s of datos.solicitudes || []) {
    if (!RANGO[s.estado]) continue;
    if (!s.fecha_desde || !s.fecha_hasta) continue;
    if (s.fecha_desde > hasta || s.fecha_hasta < desde) continue;
    if (!porTrabajador.has(s.trabajador_id)) porTrabajador.set(s.trabajador_id, []);
    porTrabajador.get(s.trabajador_id).push(s);
  }

  const filas = [];
  for (const t of activos) {
    const celdas = new Array(dias.length).fill(null);
    const sols = porTrabajador.get(t.id) || [];
    for (const s of sols) {
      const ini = s.fecha_desde < desde ? desde : s.fecha_desde;
      const fin = s.fecha_hasta > hasta ? hasta : s.fecha_hasta;
      for (let t2 = aUTC(ini); t2 <= aUTC(fin); t2 += 86400000) {
        const i = indice.get(new Date(t2).toISOString().slice(0, 10));
        if (i == null) continue;
        if (!celdas[i] || RANGO[s.estado] > RANGO[celdas[i]]) celdas[i] = s.estado;
      }
    }
    const tiene = sols.length > 0;
    if (soloConVacaciones && !tiene) continue;
    filas.push({
      id: t.id,
      nombre: String(t.nombre_completo || '').trim(),
      cargo: String(t.cargo || '').trim(),
      celdas,
      tiene,
    });
  }

  const conVacaciones = filas.filter((f) => f.tiene).length;
  return { dias, meses, filas, conVacaciones };
}

/**
 * HTML autocontenido (se muestra en un iframe y se imprime desde ahí).
 * meta: {desde, hasta, emitido, filtro}
 */
export function htmlGantt(g, meta) {
  const n = g.dias.length;
  const fuente = n <= 35 ? 9 : n <= 62 ? 7.5 : n <= 93 ? 6.5 : 6;
  const disperso = n > 62; // pocos números de día si las columnas son angostas
  const etiquetaDia = (d) => {
    if (!disperso) return String(d.dia);
    return [1, 5, 10, 15, 20, 25, 30].includes(d.dia) ? String(d.dia) : '';
  };

  const colgroup =
    `<col style="width:150px">` + g.dias.map(() => `<col>`).join('');

  const filaMeses =
    `<tr><th class="nom" rowspan="${disperso ? 2 : 3}">Trabajador</th>` +
    g.meses
      .map((m) => `<th class="mes" colspan="${m.span}">${esc(MESES[m.mes])} ${m.anio}</th>`)
      .join('') +
    `</tr>`;

  const claseDia = (d) =>
    ['d', d.finde ? 'fin' : '', d.feriado ? 'fer' : '', d.hoy ? 'hoy' : '', d.primeroDeMes ? 'm1' : '']
      .filter(Boolean)
      .join(' ');

  const filaNumeros =
    `<tr>` + g.dias.map((d) => `<th class="${claseDia(d)}">${etiquetaDia(d)}</th>`).join('') + `</tr>`;
  const filaLetras = disperso
    ? ''
    : `<tr>` + g.dias.map((d) => `<th class="${claseDia(d)} let">${d.inicial}</th>`).join('') + `</tr>`;

  const cuerpo = g.filas
    .map((f) => {
      const tds = f.celdas
        .map((e, i) => {
          const d = g.dias[i];
          const cls = [
            'c',
            e ? `v-${e}` : d.feriado ? 'fer' : d.finde ? 'fin' : '',
            d.hoy ? 'hoy' : '',
            d.primeroDeMes ? 'm1' : '',
          ]
            .filter(Boolean)
            .join(' ');
          return `<td class="${cls}"></td>`;
        })
        .join('');
      return `<tr><td class="nom"><b>${esc(f.nombre)}</b>${f.cargo ? `<span>${esc(f.cargo)}</span>` : ''}</td>${tds}</tr>`;
    })
    .join('');

  const leyenda = LEYENDA.map(
    (l) => `<span class="ley"><i class="sw v-${l.clave}"></i>${esc(l.texto)}</span>`
  ).join('') +
    `<span class="ley"><i class="sw fin"></i>Fin de semana / feriado</span>`;

  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8">
<title>Carta Gantt de vacaciones</title>
<style>
  @page { size: letter landscape; margin: 0.4in; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body { margin: 0; background: #fff; font-family: Arial, Helvetica, sans-serif; color: #153A5B; }
  body { padding: 0.4in; width: 11in; }
  @media print { body { padding: 0; width: auto; } }
  .tit { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0F5C8C; padding-bottom: 5px; margin-bottom: 6px; }
  .tit h1 { margin: 0; font-size: 17px; }
  .tit .sub { font-size: 10px; color: #475569; margin-top: 2px; }
  .tit .der { text-align: right; font-size: 9px; color: #64748b; }
  .leyenda { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 9px; margin: 0 0 6px; align-items: center; }
  .ley { display: inline-flex; align-items: center; gap: 4px; }
  .sw { display: inline-block; width: 16px; height: 10px; border: 1px solid #94a3b8; }
  .sw.fin { background: #E2E8F0; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: ${fuente}px; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
  th, td { border: 1px solid #cbd5e1; padding: 0; text-align: center; }
  th.nom { background: #0F5C8C; color: #fff; font-size: 10px; text-align: left; padding: 3px 6px; vertical-align: middle; }
  th.mes { background: #0F5C8C; color: #fff; font-size: 10px; padding: 3px 0; letter-spacing: .3px; }
  th.d { background: #E6F1FB; font-weight: bold; height: 13px; overflow: visible; white-space: nowrap; line-height: 13px; }
  th.let { background: #F1F5F9; font-weight: normal; color: #64748b; height: 11px; line-height: 11px; }
  th.fin, td.fin { background: #E2E8F0; }
  th.fer, td.fer { background: #FECACA; }
  th.hoy { box-shadow: inset 0 0 0 1.5px #DC2626; }
  td.hoy { border-left: 1.5px solid #DC2626; border-right: 1.5px solid #DC2626; }
  th.m1, td.m1 { border-left: 2px solid #153A5B; }
  td.nom { text-align: left; padding: 2px 6px; height: 24px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 9px; background: #fff; }
  td.nom b { display: block; font-size: 9px; line-height: 10px; overflow: hidden; text-overflow: ellipsis; }
  td.nom span { display: block; font-size: 7px; color: #64748b; line-height: 8px; overflow: hidden; text-overflow: ellipsis; }
  tbody tr:nth-child(even) td.nom { background: #F8FAFC; }
  .v-aprobada { background: #15803D !important; }
  .v-aprobada_jefe { background: #F59E0B !important; }
  .v-pendiente { background: repeating-linear-gradient(45deg, #FDBA74, #FDBA74 2px, #fff 2px, #fff 4px) !important; }
  td.c { border-color: #e2e8f0; }
  td.c[class*="v-"] { border-color: transparent; }
  .pie { margin-top: 6px; font-size: 8px; color: #64748b; display: flex; justify-content: space-between; }
  .vacio { padding: 30px; text-align: center; color: #64748b; font-size: 12px; }
</style></head><body>
<div class="tit">
  <div>
    <h1>Carta Gantt de vacaciones</h1>
    <div class="sub">Química del Campo SpA · ${esc(fechaCL(meta.desde))} al ${esc(fechaCL(meta.hasta))}${meta.filtro ? ' · ' + esc(meta.filtro) : ''}</div>
  </div>
  <div class="der">Emitido el ${esc(fechaCL(meta.emitido))}<br>${g.filas.length} trabajador(es) · ${g.conVacaciones} con vacaciones en el período</div>
</div>
<div class="leyenda">${leyenda}</div>
${
  g.filas.length === 0
    ? '<div class="vacio">No hay trabajadores para mostrar con estos filtros.</div>'
    : `<table><colgroup>${colgroup}</colgroup><thead>${filaMeses}${filaNumeros}${filaLetras}</thead><tbody>${cuerpo}</tbody></table>`
}
<div class="pie"><span>No se dibujan solicitudes rechazadas ni canceladas. La línea roja marca el día de hoy.</span><span>Trabajadores QDC · RR.HH.</span></div>
</body></html>`;
}
