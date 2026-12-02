// Lógica de la auditoría de vacaciones. Funciones puras (sin acceso a base
// de datos), para poder revisarlas y probarlas con datos de ejemplo.
//
// Todo se calcula con valores EXACTOS (2 decimales). El redondeo visual de la
// app (hacia abajo, de 0,5 en 0,5) NO se aplica aquí: una auditoría debe
// mostrar el número real.

export const ESTADOS = {
  aprobada: 'Aprobada (firma final)',
  aprobada_jefe: 'Aprobada por jefe, falta firma RR.HH.',
  pendiente: 'Pendiente de revisión',
  rechazada: 'Rechazada',
  cancelada: 'Cancelada',
};

// Escenarios de proyección: qué estados descuentan saldo.
export const ESCENARIOS = {
  A: { nombre: 'A: solo aprobadas', estados: ['aprobada'] },
  B: { nombre: 'B: aprobadas + aprobadas por jefe', estados: ['aprobada', 'aprobada_jefe'] },
  C: { nombre: 'C: aprobadas + por jefe + pendientes', estados: ['aprobada', 'aprobada_jefe', 'pendiente'] },
};

// 15 días al año ÷ 12 meses ÷ 30 días.
const TASA_DIARIA = 15 / 12 / 30;
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const num = (n) => Number(n) || 0;

function diasEntre(desdeISO, hastaISO) {
  const a = Date.parse(`${desdeISO}T00:00:00Z`);
  const b = Date.parse(`${hastaISO}T00:00:00Z`);
  return Math.round((b - a) / 86400000);
}

// Meses completos entre dos fechas (equivale a years*12+months de age() en Postgres).
function mesesCompletos(desdeISO, hastaISO) {
  const [y1, m1, d1] = desdeISO.split('-').map(Number);
  const [y2, m2, d2] = hastaISO.split('-').map(Number);
  let m = (y2 - y1) * 12 + (m2 - m1);
  if (d2 < d1) m -= 1;
  return Math.max(0, m);
}

function diasDelMes(anio, mes) {
  return new Date(Date.UTC(anio, mes, 0)).getUTCDate(); // mes 1-12
}

// Meses transcurridos entre corte y ref tal como los cuenta la vista de la app:
// años*12 + meses + días/30, con el "préstamo" de días de age() de Postgres
// (toma los días del mes de la fecha más antigua).
export function mesesComoLaApp(corteISO, refISO) {
  if (!corteISO || refISO <= corteISO) return 0;
  const [y1, m1, d1] = refISO.split('-').map(Number);
  const [y2, m2, d2] = corteISO.split('-').map(Number);
  let anios = y1 - y2;
  let meses = m1 - m2;
  let dias = d1 - d2;
  while (dias < 0) {
    dias += diasDelMes(y2, m2);
    meses -= 1;
  }
  return anios * 12 + meses + dias / 30;
}

// Réplica de fn_dias_progresivos_vigentes(base, proximo, ref).
export function progresivosVigentes(base, proximoISO, refISO) {
  const b = num(base);
  if (!proximoISO || refISO < proximoISO) return b;
  return b + 1 + Math.floor(mesesCompletos(proximoISO, refISO) / 36);
}

export function hoyChile() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
}

function sumaDias(lista) {
  return lista.reduce((s, x) => s + num(x.dias_habiles), 0);
}

/**
 * Arma la auditoría completa.
 * @param {object} datos  { trabajadores, cargasBase, saldos, solicitudes }
 * @param {string} hoy    fecha de hoy ISO (AAAA-MM-DD)
 * @param {string} corteAnio  fecha de proyección ISO (31-12 del año)
 * @param {boolean} incluirInactivos
 */
export function construirAuditoria(datos, hoy, corteAnio, incluirInactivos = false) {
  const nombre = new Map(datos.trabajadores.map((t) => [t.id, t.nombre_completo]));
  const baseDe = new Map(datos.cargasBase.map((c) => [c.trabajador_id, c]));
  const saldoDe = new Map(datos.saldos.map((s) => [s.trabajador_id, s]));

  const solPorTrab = new Map();
  for (const s of datos.solicitudes) {
    if (!solPorTrab.has(s.trabajador_id)) solPorTrab.set(s.trabajador_id, []);
    solPorTrab.get(s.trabajador_id).push(s);
  }

  const diasHastaCorteAnio = Math.max(0, diasEntre(hoy, corteAnio));
  const filas = [];

  const trabajadores = datos.trabajadores
    .filter((t) => incluirInactivos || (t.estado || 'activo') !== 'inactivo')
    .sort((a, b) => a.nombre_completo.localeCompare(b.nombre_completo, 'es'));

  for (const t of trabajadores) {
    const carga = baseDe.get(t.id) || null;
    const sv = saldoDe.get(t.id) || {};
    const solicitudes = (solPorTrab.get(t.id) || []).slice();
    const alertas = [];

    const fechaCorte = sv.fecha_corte || carga?.fecha_corte || t.fecha_ingreso;
    const base = num(sv.dias_pendientes_base ?? carga?.dias_pendientes_base);
    const pendAnterior = num(carga?.pendiente_periodos_anteriores ?? sv.pendiente_periodos_anteriores);
    const progReconocidos = num(carga?.dias_progresivos_reconocidos);
    const proximoProg = carga?.proximo_dia_progresivo_fecha || null;

    const progHoy = num(sv.dias_progresivos_vigentes ?? progresivosVigentes(progReconocidos, proximoProg, hoy));
    const progFin = progresivosVigentes(progReconocidos, proximoProg, corteAnio);

    // Qué solicitudes descuentan hoy en la app: aprobadas (firma final) con inicio posterior al corte.
    const descuentaApp = (s) => s.estado === 'aprobada' && s.fecha_desde > fechaCorte;
    const descApp = sumaDias(solicitudes.filter(descuentaApp));

    // Saldo que muestra hoy la app.
    const saldoApp = sv.dias_disponibles_estimados != null ? num(sv.dias_disponibles_estimados) : null;

    // Regla vigente en producción (definida por RR.HH.): acumulación diaria = 15 ÷ 12 ÷ 30
    // por cada día transcurrido desde la fecha de corte. Los días progresivos NO suben la
    // tasa: ya vienen sumados completos dentro de la carga base (no se prorratean).
    const diasHoy = Math.max(0, diasEntre(fechaCorte, hoy));
    const diasFin = Math.max(0, diasEntre(fechaCorte, corteAnio));
    const acumHoy = r2(TASA_DIARIA * diasHoy);
    const acumHoyIndep = acumHoy;
    // Si un progresivo nuevo cae entre hoy y el cierre, se suma 1 día COMPLETO (no prorrateado).
    const progNuevos = Math.max(0, progFin - progHoy);
    const acumFin = r2(TASA_DIARIA * diasFin + progNuevos);

    const escenarios = {};
    for (const [clave, esc] of Object.entries(ESCENARIOS)) {
      const cuentan = solicitudes.filter(
        (s) => esc.estados.includes(s.estado) && s.fecha_desde > fechaCorte && s.fecha_desde <= corteAnio
      );
      const descuento = sumaDias(cuentan);
      const saldoFin = r2(base + acumFin - descuento);
      // FIFO: lo usado se come primero los pendientes de períodos anteriores.
      const pendFin = Math.max(0, r2(pendAnterior - descuento));
      escenarios[clave] = {
        descuento: r2(descuento),
        saldoFin,
        pendienteAnteriorFin: Math.min(pendFin, Math.max(0, saldoFin)),
        periodoActualFin: Math.max(0, r2(saldoFin - Math.min(pendFin, Math.max(0, saldoFin)))),
      };
    }

    const porEstado = (e) => solicitudes.filter((s) => s.estado === e);
    const enTramite = [...porEstado('pendiente'), ...porEstado('aprobada_jefe')];
    const apruebaFutura = solicitudes.filter((s) => s.estado === 'aprobada' && s.fecha_desde > hoy);
    const aprobadasAntesCorte = solicitudes.filter((s) => s.estado === 'aprobada' && s.fecha_desde <= fechaCorte);
    const despuesCorteAnio = solicitudes.filter(
      (s) => ['aprobada', 'aprobada_jefe', 'pendiente'].includes(s.estado) && s.fecha_desde > corteAnio
    );

    // ---------- Alertas ----------
    if (!carga) alertas.push('Sin carga base registrada: el saldo parte desde la fecha de ingreso con 0 días.');
    if (saldoApp == null) alertas.push('No aparece en el saldo de la app (v_vacaciones_saldo).');
    if (saldoApp != null && saldoApp < 0) alertas.push(`Saldo negativo hoy (${saldoApp}).`);
    for (const [clave, e] of Object.entries(escenarios)) {
      if (e.saldoFin < 0) alertas.push(`Saldo negativo al ${corteAnio} en escenario ${clave} (${e.saldoFin}).`);
    }
    if (aprobadasAntesCorte.length) {
      alertas.push(
        `${aprobadasAntesCorte.length} solicitud(es) aprobada(s) con inicio anterior o igual a la fecha de corte (${sumaDias(aprobadasAntesCorte)} días): no descuentan porque ya están en la carga base. Verificar.`
      );
    }
    const vencidas = enTramite.filter((s) => s.fecha_hasta < hoy);
    if (vencidas.length) alertas.push(`${vencidas.length} solicitud(es) sin resolver cuyas fechas ya pasaron.`);
    if (despuesCorteAnio.length) {
      alertas.push(`${despuesCorteAnio.length} solicitud(es) con inicio posterior al ${corteAnio}: no entran en la proyección.`);
    }
    const cruzan = solicitudes.filter(
      (s) =>
        ['aprobada', 'aprobada_jefe', 'pendiente'].includes(s.estado) && s.fecha_desde <= corteAnio && s.fecha_hasta > corteAnio
    );
    if (cruzan.length) {
      alertas.push(
        `${cruzan.length} solicitud(es) empiezan antes del ${corteAnio} y terminan después: la app descuenta todos sus días (${sumaDias(cruzan)}) al inicio, y así se proyecta aquí.`
      );
    }
    const sinDias = solicitudes.filter(
      (s) => ['aprobada', 'aprobada_jefe', 'pendiente'].includes(s.estado) && !(num(s.dias_habiles) > 0)
    );
    if (sinDias.length) alertas.push(`${sinDias.length} solicitud(es) vigente(s) con 0 o sin días hábiles.`);
    const editadas = solicitudes.filter((s) => s.editado_en);
    if (editadas.length) alertas.push(`${editadas.length} solicitud(es) editada(s) o cancelada(s) después de creada.`);

    const vigentes = solicitudes.filter((s) => ['aprobada', 'aprobada_jefe', 'pendiente'].includes(s.estado));
    for (let i = 0; i < vigentes.length; i++) {
      for (let j = i + 1; j < vigentes.length; j++) {
        const a = vigentes[i];
        const b = vigentes[j];
        if (a.fecha_desde <= b.fecha_hasta && b.fecha_desde <= a.fecha_hasta) {
          alertas.push(`Fechas traslapadas: ${a.fecha_desde}→${a.fecha_hasta} y ${b.fecha_desde}→${b.fecha_hasta}.`);
        }
      }
    }
    if (progReconocidos > 0 && !proximoProg) {
      alertas.push('Tiene días progresivos reconocidos pero sin fecha del próximo progresivo.');
    }
    if (proximoProg && proximoProg > hoy && proximoProg <= corteAnio) {
      alertas.push(`Su próximo día progresivo es el ${proximoProg}: se suma 1 día completo antes del ${corteAnio} (supuesto de la auditoría; confirmar cómo lo aplica la app).`);
    }

    // ---------- Movimientos (detalle cronológico) ----------
    const movimientos = [];
    movimientos.push({
      fecha: fechaCorte,
      tipo: 'Carga base',
      detalle: carga
        ? `Saldo base cargado. Progresivos reconocidos: ${progReconocidos}. De los cuales pendientes de períodos anteriores: ${pendAnterior}. Próximo progresivo: ${proximoProg || '—'}.`
        : 'Sin carga base: el saldo parte desde la fecha de ingreso.',
      desde: '',
      hasta: '',
      dias: base,
      estado: '',
      registro: carga?.creado_en || '',
      jefe: '',
      resolucion: '',
      comentario: '',
      descuentaHoy: '',
      escenarios: { A: '', B: '', C: '' },
    });
    movimientos.push({
      fecha: hoy,
      tipo: 'Acumulación automática',
      detalle: `Devengado entre ${fechaCorte} y ${hoy}: ${diasHoy} días × 15÷12÷30 = ${acumHoy}.`,
      desde: fechaCorte,
      hasta: hoy,
      dias: acumHoy,
      estado: '',
      registro: '',
      jefe: '',
      resolucion: '',
      comentario: '',
      descuentaHoy: '',
      escenarios: { A: '', B: '', C: '' },
    });
    for (const s of solicitudes) {
      const nombreDe = (id) => (id ? nombre.get(id) || 'desconocido' : '');
      const detalleEdicion = s.editado_en
        ? `Editada/cancelada por ${nombreDe(s.editado_por)} el ${String(s.editado_en).slice(0, 10)}. Motivo: ${s.motivo_edicion || '—'}`
        : '';
      movimientos.push({
        fecha: s.fecha_desde,
        tipo: 'Solicitud de vacaciones',
        detalle: detalleEdicion,
        desde: s.fecha_desde,
        hasta: s.fecha_hasta,
        dias: -num(s.dias_habiles),
        estado: ESTADOS[s.estado] || s.estado,
        registro: s.created_at || '',
        jefe: s.aprobado_por_jefe
          ? `${nombreDe(s.aprobado_por_jefe)}${s.fecha_aprobacion_jefe ? ' (' + String(s.fecha_aprobacion_jefe).slice(0, 10) + ')' : ''}`
          : '',
        resolucion: s.aprobado_por
          ? `${nombreDe(s.aprobado_por)}${s.fecha_resolucion ? ' (' + String(s.fecha_resolucion).slice(0, 10) + ')' : ''}`
          : s.fecha_resolucion
          ? String(s.fecha_resolucion).slice(0, 10)
          : '',
        comentario: s.comentario_resolucion || '',
        descuentaHoy: descuentaApp(s) ? 'Sí' : s.estado === 'aprobada' ? 'No (inicio ≤ corte)' : 'No',
        escenarios: Object.fromEntries(
          Object.entries(ESCENARIOS).map(([k, esc]) => [
            k,
            esc.estados.includes(s.estado) && s.fecha_desde > fechaCorte && s.fecha_desde <= corteAnio ? 'Sí' : 'No',
          ])
        ),
      });
    }
    movimientos.push({
      fecha: corteAnio,
      tipo: 'Acumulación proyectada',
      detalle: `Devengado entre ${hoy} y ${corteAnio}: ${diasHastaCorteAnio} días × 15÷12÷30${progNuevos ? ' + ' + progNuevos + ' día(s) progresivo(s) completo(s)' : ''}. Acumulado total corte→${corteAnio}: ${acumFin}.`,
      desde: hoy,
      hasta: corteAnio,
      dias: r2(acumFin - acumHoy),
      estado: '',
      registro: '',
      jefe: '',
      resolucion: '',
      comentario: '',
      descuentaHoy: '',
      escenarios: { A: '', B: '', C: '' },
    });
    movimientos.sort((a, b) => {
      if (a.fecha !== b.fecha) return a.fecha < b.fecha ? -1 : 1;
      const orden = { 'Carga base': 0, 'Acumulación automática': 1, 'Solicitud de vacaciones': 2, 'Acumulación proyectada': 3 };
      return orden[a.tipo] - orden[b.tipo];
    });

    // Cuadratura REAL: saldo recalculado de forma independiente vs saldo que muestra la app.
    const saldoAuditoria = r2(base + acumHoyIndep - descApp);
    const diferencia = saldoApp == null ? null : r2(saldoApp - saldoAuditoria);
    if (diferencia != null && Math.abs(diferencia) > 0.05) {
      alertas.push(
        `El saldo de la app (${saldoApp}) difiere del recalculado (${saldoAuditoria}) en ${diferencia} días. Revisar la fórmula de la vista o los datos de la carga.`
      );
    }

    filas.push({
      trabajador: t,
      fechaCorte,
      base,
      pendAnterior,
      progReconocidos,
      progHoy,
      progFin,
      proximoProg,
      acumHoy,
      acumFin,
      descApp,
      saldoApp,
      saldoAuditoria,
      acumHoyIndep,
      diferencia,
      cuadra: diferencia != null && Math.abs(diferencia) <= 0.05,
      conteo: {
        aprobada: porEstado('aprobada').length,
        aprobada_jefe: porEstado('aprobada_jefe').length,
        pendiente: porEstado('pendiente').length,
        rechazada: porEstado('rechazada').length,
        cancelada: porEstado('cancelada').length,
      },
      diasEstado: {
        aprobada: r2(sumaDias(porEstado('aprobada'))),
        aprobada_jefe: r2(sumaDias(porEstado('aprobada_jefe'))),
        pendiente: r2(sumaDias(porEstado('pendiente'))),
        aprobadaFutura: r2(sumaDias(apruebaFutura)),
      },
      escenarios,
      alertas,
      movimientos,
      solicitudes,
    });
  }

  const total = (f) => r2(filas.reduce((s, x) => s + f(x), 0));
  return {
    hoy,
    corteAnio,
    diasHastaCorteAnio,
    filas,
    totales: {
      saldoApp: total((f) => num(f.saldoApp)),
      A: total((f) => f.escenarios.A.saldoFin),
      B: total((f) => f.escenarios.B.saldoFin),
      C: total((f) => f.escenarios.C.saldoFin),
      conAlertas: filas.filter((f) => f.alertas.length > 0).length,
      noCuadran: filas.filter((f) => !f.cuadra).length,
    },
  };
}
