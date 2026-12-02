import * as XLSX from 'xlsx';
import { ESCENARIOS } from '@/lib/auditoriaVacaciones';

const fecha = (iso) => {
  if (!iso) return '';
  const [a, m, d] = String(iso).slice(0, 10).split('-');
  return a && m && d ? `${d}-${m}-${a}` : String(iso);
};
const fechaHora = (iso) => (iso ? fecha(iso) + ' ' + String(iso).slice(11, 16) : '');

function hoja(filas, anchos) {
  const ws = XLSX.utils.aoa_to_sheet(filas);
  ws['!cols'] = anchos.map((w) => ({ wch: w }));
  return ws;
}

export function generarExcelAuditoria(aud) {
  const wb = XLSX.utils.book_new();
  const hoy = fecha(aud.hoy);
  const fin = fecha(aud.corteAnio);

  // ---------- 1. Resumen ----------
  const encRes = [
    'Trabajador', 'RUT', 'Cargo', 'Fecha ingreso', 'Fecha de corte (carga base)',
    'Días de la carga base', 'De ellos, pendientes de períodos anteriores', 'Progresivos vigentes hoy',
    `Acumulado automático corte→${hoy}`, 'Descontado por vacaciones aprobadas (post-corte)',
    `Saldo hoy según la app`, 'Saldo hoy recalculado (auditoría)', 'Diferencia app − recalculado',
    'Solicitudes aprobadas (n)', 'Días aprobados', 'Aprobadas por jefe, falta RR.HH. (n)', 'Días aprobados por jefe',
    'Pendientes de revisión (n)', 'Días pendientes', 'Rechazadas (n)', 'Canceladas (n)',
    'Días aprobados con inicio futuro',
    `Acumulado total corte→${fin}`,
    `Saldo al ${fin} — Escenario A (solo aprobadas)`,
    `Saldo al ${fin} — Escenario B (+ aprobadas por jefe)`,
    `Saldo al ${fin} — Escenario C (+ pendientes)`,
    'Alertas (n)',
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
  const totales = encRes.map((_, i) => {
    if (i === 0) return 'TOTAL';
    if (i < 5 || i === 7) return '';
    return sumaCol(filasRes, i);
  });
  XLSX.utils.book_append_sheet(
    wb,
    hoja(
      [
        [`AUDITORÍA DE VACACIONES — Química del Campo SpA — al ${hoy}, con proyección al ${fin}`],
        ['Valores exactos (2 decimales). La app muestra los días redondeados hacia abajo de 0,5 en 0,5; aquí no se redondea.'],
        [],
        encRes,
        ...filasRes,
        totales,
      ],
      [30, 13, 24, 12, 14, 11, 14, 11, 14, 14, 12, 14, 12, 10, 10, 12, 12, 11, 10, 10, 10, 12, 13, 15, 15, 15, 9]
    ),
    'Resumen'
  );

  // ---------- 2. Movimientos ----------
  const encMov = [
    'Trabajador', 'RUT', 'Fecha del movimiento', 'Tipo', 'Desde', 'Hasta', 'Días (+ suma / − descuenta)',
    'Estado', 'Registrado el', 'Primera firma (jefe directo)', 'Firma final / resolución RR.HH.',
    'Comentario de resolución', 'Detalle', 'Descuenta en el saldo de hoy', 'Descuenta en esc. A', 'Descuenta en esc. B', 'Descuenta en esc. C',
  ];
  const filasMov = [];
  for (const f of aud.filas) {
    for (const m of f.movimientos) {
      filasMov.push([
        f.trabajador.nombre_completo, f.trabajador.rut || '', fecha(m.fecha), m.tipo,
        fecha(m.desde), fecha(m.hasta), m.dias, m.estado, fechaHora(m.registro), m.jefe, m.resolucion,
        m.comentario, m.detalle, m.descuentaHoy, m.escenarios.A, m.escenarios.B, m.escenarios.C,
      ]);
    }
  }
  XLSX.utils.book_append_sheet(
    wb,
    hoja([encMov, ...filasMov], [30, 13, 12, 22, 11, 11, 12, 30, 16, 28, 28, 34, 60, 14, 10, 10, 10]),
    'Movimientos'
  );

  // ---------- 3. Proyección ----------
  const encProy = ['Trabajador', 'RUT', 'Saldo hoy (app)', `Acumulación hoy→${fin}`, 'Progresivos al cierre'];
  for (const k of Object.keys(ESCENARIOS)) {
    encProy.push(`Esc. ${k}: días descontados`, `Esc. ${k}: saldo al ${fin}`, `Esc. ${k}: pend. períodos anteriores`, `Esc. ${k}: período actual`);
  }
  const filasProy = aud.filas.map((f) => {
    const fila = [f.trabajador.nombre_completo, f.trabajador.rut || '', f.saldoApp ?? '', Math.round((f.acumFin - f.acumHoy) * 100) / 100, f.progFin];
    for (const k of Object.keys(ESCENARIOS)) {
      const e = f.escenarios[k];
      fila.push(e.descuento, e.saldoFin, e.pendienteAnteriorFin, e.periodoActualFin);
    }
    return fila;
  });
  XLSX.utils.book_append_sheet(
    wb,
    hoja([encProy, ...filasProy], [30, 13, 12, 14, 11, ...Array(12).fill(14)]),
    `Proyección ${fin.slice(0, 5)}`
  );

  // ---------- 4. En trámite ----------
  const encTr = ['Trabajador', 'RUT', 'Desde', 'Hasta', 'Días hábiles', 'Estado', 'Registrada el', 'Primera firma (jefe)', '¿Fechas ya pasaron?'];
  const filasTr = [];
  for (const f of aud.filas) {
    for (const s of f.solicitudes) {
      if (s.estado !== 'pendiente' && s.estado !== 'aprobada_jefe') continue;
      filasTr.push([
        f.trabajador.nombre_completo, f.trabajador.rut || '', fecha(s.fecha_desde), fecha(s.fecha_hasta), s.dias_habiles,
        s.estado === 'pendiente' ? 'Pendiente de revisión' : 'Aprobada por jefe, falta firma RR.HH.',
        fechaHora(s.created_at), s.fecha_aprobacion_jefe ? fecha(s.fecha_aprobacion_jefe) : '',
        s.fecha_hasta < aud.hoy ? 'SÍ — resolver' : 'No',
      ]);
    }
  }
  XLSX.utils.book_append_sheet(wb, hoja([encTr, ...filasTr], [30, 13, 11, 11, 10, 36, 16, 16, 16]), 'En trámite');

  // ---------- 5. Alertas ----------
  const filasAl = [['Trabajador', 'RUT', 'Alerta']];
  for (const f of aud.filas) {
    for (const a of f.alertas) filasAl.push([f.trabajador.nombre_completo, f.trabajador.rut || '', a]);
  }
  if (filasAl.length === 1) filasAl.push(['—', '', 'Sin alertas.']);
  XLSX.utils.book_append_sheet(wb, hoja(filasAl, [30, 13, 130]), 'Alertas');

  // ---------- 6. Metodología ----------
  const ej = aud.filas.find((f) => f.saldoApp != null) || aud.filas[0];
  const met = [
    ['CÓMO SE CALCULA CADA NÚMERO'],
    [],
    ['1. Carga base', 'Es la fila de vacaciones_saldo_inicial del trabajador. OJO: la app guarda UNA sola fila por trabajador y cada edición o carga de Excel la sobrescribe; por eso esta auditoría parte desde la carga vigente y su fecha de corte, no desde cargas anteriores.'],
    ['2. Tasa mensual', 'tasa = (15 + días progresivos vigentes) ÷ 12  [días por mes]. Equivale a (15 + progresivos) ÷ 12 ÷ 30 por día.'],
    ['3. Meses transcurridos', 'meses = años×12 + meses + días÷30, contados desde la fecha de corte hasta la fecha de cálculo (misma cuenta que la vista v_vacaciones_saldo).'],
    ['4. Acumulado automático', 'acumulado = tasa × meses transcurridos.'],
    ['5. Descuento', 'Se descuentan los días hábiles de solicitudes con inicio POSTERIOR a la fecha de corte (las anteriores ya estaban en la carga base). Hoy la app solo descuenta las "aprobadas" con firma final.'],
    ['6. Saldo hoy', 'saldo = días de la carga base + acumulado automático − días descontados.'],
    ['7. Cuadratura', 'La columna "Saldo hoy recalculado" se calcula por separado y se compara con el saldo que muestra la app. Diferencia mayor a 0,05 días genera una alerta.'],
    ['8. Proyección al cierre', 'acumulado al cierre = tasa del cierre × (meses de hoy + días hasta el cierre ÷ 30). Si el próximo día progresivo cae antes del cierre, sube la tasa (igual que lo haría la vista de la app).'],
    ['9. Escenarios', `A: ${ESCENARIOS.A.nombre}. B: ${ESCENARIOS.B.nombre}. C: ${ESCENARIOS.C.nombre}. Solo descuentan solicitudes con inicio entre la fecha de corte y el ${fin}. Rechazadas y canceladas nunca descuentan.`],
    ['10. Pendientes de períodos anteriores', 'Se consumen primero (FIFO): pendientes finales = máx(0, pendientes de la carga − días descontados). Período actual = saldo − pendientes.'],
    [],
  ];
  if (ej) {
    const tasa = Math.round(((15 + ej.progHoy) / 12) * 10000) / 10000;
    met.push(
      [`EJEMPLO CON DATOS REALES: ${ej.trabajador.nombre_completo}`],
      ['Carga base', `${ej.base} días el ${fecha(ej.fechaCorte)}`],
      ['Tasa mensual', `(15 + ${ej.progHoy}) ÷ 12 = ${tasa} días/mes`],
      ['Acumulado automático hasta hoy', `${tasa} × meses transcurridos = ${ej.acumHoyIndep} días (recalculado) | ${ej.acumHoy} (deducido de la app)`],
      ['Descuento por aprobadas post-corte', `${ej.descApp} días`],
      ['Saldo hoy', `${ej.base} + ${ej.acumHoyIndep} − ${ej.descApp} = ${ej.saldoAuditoria} (la app muestra ${ej.saldoApp ?? '—'})`],
      [`Saldo al ${fin}, escenario A`, `${ej.base} + ${ej.acumFin} − ${ej.escenarios.A.descuento} = ${ej.escenarios.A.saldoFin}`]
    );
  }
  XLSX.utils.book_append_sheet(wb, hoja(met, [38, 140]), 'Metodología');

  XLSX.writeFile(wb, `Auditoria_Vacaciones_QDC_${aud.hoy}.xlsx`);
}

function sumaCol(filas, i) {
  return Math.round(filas.reduce((s, f) => s + (Number(f[i]) || 0), 0) * 100) / 100;
}
