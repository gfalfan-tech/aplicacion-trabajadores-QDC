'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import AppShell from '@/components/AppShell';
import { rrhhLinks } from '@/lib/navLinks';
import { supabase } from '@/lib/supabaseClient';
import { construirAuditoria, hoyChile, ESCENARIOS } from '@/lib/auditoriaVacaciones';

const fmt = (n) =>
  n == null || n === ''
    ? '—'
    : Number(n).toLocaleString('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const fechaCL = (iso) => {
  if (!iso) return '—';
  const [a, m, d] = String(iso).slice(0, 10).split('-');
  return `${d}-${m}-${a}`;
};

export default function AuditoriaVacaciones() {
  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [hoy] = useState(hoyChile());
  const [corte, setCorte] = useState(`${hoyChile().slice(0, 4)}-12-31`);
  const [abierto, setAbierto] = useState(null);
  const [soloAlertas, setSoloAlertas] = useState(false);
  const [descargando, setDescargando] = useState(false);

  useEffect(() => {
    let activo = true;
    (async () => {
      try {
        const { data: sesion } = await supabase.auth.getSession();
        const token = sesion?.session?.access_token;
        const res = await fetch('/api/admin/auditoria-vacaciones', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || `Error ${res.status}`);
        if (activo) setDatos(json);
      } catch (e) {
        if (activo) setError('No se pudo cargar la auditoría: ' + e.message);
      } finally {
        if (activo) setCargando(false);
      }
    })();
    return () => {
      activo = false;
    };
  }, []);

  const auditoria = useMemo(() => {
    if (!datos || !corte || corte < hoy) return null;
    return construirAuditoria(datos, hoy, corte, false);
  }, [datos, hoy, corte]);

  async function descargar() {
    if (!auditoria) return;
    setDescargando(true);
    try {
      const { generarExcelAuditoria } = await import('@/lib/auditoriaVacacionesXls');
      generarExcelAuditoria(auditoria);
    } catch (e) {
      setError('No se pudo generar el Excel: ' + e.message);
    } finally {
      setDescargando(false);
    }
  }

  const filas = auditoria ? auditoria.filas.filter((f) => !soloAlertas || f.alertas.length > 0) : [];

  return (
    <AppShell links={rrhhLinks} titulo="Auditoría de vacaciones" requiereRRHH>
      <Link href="/rrhh/informes" className="inline-block text-xs font-bold text-[#0F5C8C] mb-4">
        ← Volver a Informes
      </Link>

      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-4 space-y-3">
        <p className="text-xs text-slate-500">
          Movimientos de vacaciones de cada trabajador activo desde su carga base vigente: solicitudes aprobadas, en
          trámite, rechazadas y canceladas; saldo al día de hoy y proyección con tres escenarios. Muestra los días
          exactos (la app los redondea hacia abajo de 0,5 en 0,5). Solo lectura: no modifica nada.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-slate-500">Saldo al día de hoy</label>
            <input type="date" value={hoy} disabled className="w-full border border-slate-200 bg-slate-50 rounded-lg px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="text-xs text-slate-500">Proyectar hasta</label>
            <input
              type="date"
              value={corte}
              min={hoy}
              onChange={(e) => setCorte(e.target.value)}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={descargar}
            disabled={!auditoria || descargando}
            className="text-xs font-bold text-white bg-[#0F5C8C] rounded-lg px-3 py-2 disabled:opacity-60"
          >
            {descargando ? 'Generando…' : '⬇️ Descargar Excel (6 hojas)'}
          </button>
          <label className="text-xs text-slate-600 flex items-center gap-2">
            <input type="checkbox" checked={soloAlertas} onChange={(e) => setSoloAlertas(e.target.checked)} />
            Mostrar solo trabajadores con alertas
          </label>
        </div>
        {error && <p className="text-xs text-red-600">{error}</p>}
      </div>

      {cargando && <p className="text-sm text-slate-400">Cargando datos…</p>}

      {auditoria && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
            <Tarjeta titulo="Trabajadores activos" valor={auditoria.filas.length} />
            <Tarjeta titulo="Con alertas" valor={auditoria.totales.conAlertas} resalta={auditoria.totales.conAlertas > 0} />
            <Tarjeta titulo="No cuadran con la app" valor={auditoria.totales.noCuadran} resalta={auditoria.totales.noCuadran > 0} />
            <Tarjeta titulo="Saldo total hoy (app)" valor={fmt(auditoria.totales.saldoApp)} />
            {Object.entries(ESCENARIOS).map(([k, e]) => (
              <Tarjeta key={k} titulo={`Saldo total al ${fechaCL(corte)} · ${e.nombre}`} valor={fmt(auditoria.totales[k])} />
            ))}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs min-w-[900px] border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-500">
                  <th className="px-3 py-2 border border-slate-200 text-left">Trabajador</th>
                  <th className="px-3 py-2 border border-slate-200">Corte</th>
                  <th className="px-3 py-2 border border-slate-200">Base</th>
                  <th className="px-3 py-2 border border-slate-200">Acum. a hoy</th>
                  <th className="px-3 py-2 border border-slate-200">Aprobadas descontadas</th>
                  <th className="px-3 py-2 border border-slate-200">Saldo hoy (app)</th>
                  <th className="px-3 py-2 border border-slate-200">En trámite (días)</th>
                  <th className="px-3 py-2 border border-slate-200">Esc. A</th>
                  <th className="px-3 py-2 border border-slate-200">Esc. B</th>
                  <th className="px-3 py-2 border border-slate-200">Esc. C</th>
                  <th className="px-3 py-2 border border-slate-200">Alertas</th>
                </tr>
              </thead>
              <tbody>
                {filas.map((f) => {
                  const id = f.trabajador.id;
                  const abierta = abierto === id;
                  return (
                    <FilaTrabajador key={id} f={f} abierta={abierta} alAlternar={() => setAbierto(abierta ? null : id)} corte={corte} />
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-[10px] text-slate-400 mt-2">
            Toca un trabajador para ver cada movimiento. Esc. A: solo aprobadas · B: + aprobadas por jefe a la espera de RR.HH. ·
            C: + pendientes de revisión. El detalle completo y la metodología están en el Excel.
          </p>
        </>
      )}
      {datos && !auditoria && <p className="text-xs text-red-600">La fecha de proyección no puede ser anterior a hoy.</p>}
    </AppShell>
  );
}

function Tarjeta({ titulo, valor, resalta }) {
  return (
    <div className={`rounded-xl border p-3 ${resalta ? 'bg-amber-50 border-amber-200' : 'bg-white border-slate-200'}`}>
      <p className="text-[10px] text-slate-500 leading-tight">{titulo}</p>
      <p className="text-lg font-bold text-[#153A5B]">{valor}</p>
    </div>
  );
}

function FilaTrabajador({ f, abierta, alAlternar, corte }) {
  const enTramite = f.diasEstado.aprobada_jefe + f.diasEstado.pendiente;
  return (
    <>
      <tr onClick={alAlternar} className="cursor-pointer hover:bg-slate-50">
        <td className="px-3 py-2 font-bold text-[#153A5B] border border-slate-200">
          {abierta ? '▾' : '▸'} {f.trabajador.nombre_completo}
          <span className="block text-[10px] font-normal text-slate-400">{f.trabajador.rut || ''}</span>
        </td>
        <td className="px-3 py-2 border border-slate-200 text-center">{fechaCL(f.fechaCorte)}</td>
        <td className="px-3 py-2 border border-slate-200 text-center">{fmt(f.base)}</td>
        <td className="px-3 py-2 border border-slate-200 text-center">{fmt(f.acumHoy)}</td>
        <td className="px-3 py-2 border border-slate-200 text-center">{fmt(f.descApp)}</td>
        <td className={`px-3 py-2 border border-slate-200 text-center font-bold ${f.cuadra ? '' : 'text-amber-700'}`}>{fmt(f.saldoApp)}</td>
        <td className="px-3 py-2 border border-slate-200 text-center">{fmt(enTramite)}</td>
        {['A', 'B', 'C'].map((k) => (
          <td key={k} className={`px-3 py-2 border border-slate-200 text-center ${f.escenarios[k].saldoFin < 0 ? 'text-red-600 font-bold' : ''}`}>
            {fmt(f.escenarios[k].saldoFin)}
          </td>
        ))}
        <td className="px-3 py-2 border border-slate-200 text-center">
          {f.alertas.length ? <span className="font-bold text-amber-700">{f.alertas.length}</span> : '0'}
        </td>
      </tr>
      {abierta && (
        <tr>
          <td colSpan={11} className="p-3 border border-slate-200 bg-slate-50">
            {f.alertas.length > 0 && (
              <ul className="list-disc ml-4 mb-3 text-[11px] text-amber-800 space-y-1">
                {f.alertas.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            )}
            <table className="w-full text-[11px] border-collapse bg-white">
              <thead>
                <tr className="text-slate-500">
                  <th className="px-2 py-1 border border-slate-200 text-left">Fecha</th>
                  <th className="px-2 py-1 border border-slate-200 text-left">Movimiento</th>
                  <th className="px-2 py-1 border border-slate-200">Desde → Hasta</th>
                  <th className="px-2 py-1 border border-slate-200">Días</th>
                  <th className="px-2 py-1 border border-slate-200 text-left">Estado / firmas</th>
                  <th className="px-2 py-1 border border-slate-200">Descuenta hoy</th>
                  <th className="px-2 py-1 border border-slate-200">A</th>
                  <th className="px-2 py-1 border border-slate-200">B</th>
                  <th className="px-2 py-1 border border-slate-200">C</th>
                </tr>
              </thead>
              <tbody>
                {f.movimientos.map((m, i) => (
                  <tr key={i}>
                    <td className="px-2 py-1 border border-slate-200">{fechaCL(m.fecha)}</td>
                    <td className="px-2 py-1 border border-slate-200">
                      <span className="font-bold">{m.tipo}</span>
                      {m.detalle && <span className="block text-slate-500">{m.detalle}</span>}
                    </td>
                    <td className="px-2 py-1 border border-slate-200 text-center">
                      {m.desde ? `${fechaCL(m.desde)} → ${fechaCL(m.hasta)}` : '—'}
                    </td>
                    <td className={`px-2 py-1 border border-slate-200 text-center font-bold ${m.dias < 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                      {m.dias > 0 ? '+' : ''}
                      {fmt(m.dias)}
                    </td>
                    <td className="px-2 py-1 border border-slate-200">
                      {m.estado}
                      {m.jefe && <span className="block text-slate-500">Jefe: {m.jefe}</span>}
                      {m.resolucion && <span className="block text-slate-500">Resolvió: {m.resolucion}</span>}
                      {m.comentario && <span className="block text-slate-500">“{m.comentario}”</span>}
                    </td>
                    <td className="px-2 py-1 border border-slate-200 text-center">{m.descuentaHoy || ''}</td>
                    <td className="px-2 py-1 border border-slate-200 text-center">{m.escenarios.A}</td>
                    <td className="px-2 py-1 border border-slate-200 text-center">{m.escenarios.B}</td>
                    <td className="px-2 py-1 border border-slate-200 text-center">{m.escenarios.C}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-[10px] text-slate-500 mt-2">
              Saldo recalculado hoy: {fmt(f.saldoAuditoria)} · Saldo app: {fmt(f.saldoApp)} · Proyección al {fechaCL(corte)}: A {fmt(f.escenarios.A.saldoFin)} · B {fmt(f.escenarios.B.saldoFin)} · C {fmt(f.escenarios.C.saldoFin)}
            </p>
          </td>
        </tr>
      )}
    </>
  );
}
