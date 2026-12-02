'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import AppShell from '@/components/AppShell';
import { rrhhLinks } from '@/lib/navLinks';
import { supabase } from '@/lib/supabaseClient';
import { hoyChile } from '@/lib/auditoriaVacaciones';
import { construirGantt, htmlGantt, rangoPorDefecto, validarRango, LEYENDA } from '@/lib/ganttVacaciones';

export default function GanttVacaciones() {
  const hoy = useMemo(() => hoyChile(), []);
  const inicial = useMemo(() => rangoPorDefecto(hoy), [hoy]);

  const [datos, setDatos] = useState(null);
  const [feriados, setFeriados] = useState(new Set());
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [desde, setDesde] = useState(inicial.desde);
  const [hasta, setHasta] = useState(inicial.hasta);
  const [jefeId, setJefeId] = useState('');
  const [soloConVacaciones, setSoloConVacaciones] = useState(false);
  const [altoFrame, setAltoFrame] = useState(820);
  const frameRef = useRef(null);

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
        const { data: fer } = await supabase.from('feriados').select('fecha');
        if (activo) {
          setDatos(json);
          setFeriados(new Set((fer || []).map((f) => f.fecha)));
        }
      } catch (e) {
        if (activo) setError('No se pudieron cargar los datos: ' + e.message);
      } finally {
        if (activo) setCargando(false);
      }
    })();
    return () => {
      activo = false;
    };
  }, []);

  // Jefes que aparecen como jefe directo de algún trabajador activo.
  const jefes = useMemo(() => {
    if (!datos) return [];
    const ids = new Set(
      datos.trabajadores.filter((t) => (t.estado || 'activo') !== 'inactivo' && t.jefe_directo_id).map((t) => t.jefe_directo_id)
    );
    return datos.trabajadores
      .filter((t) => ids.has(t.id))
      .map((t) => ({ id: t.id, nombre: String(t.nombre_completo || '').trim() }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }, [datos]);

  const errorRango = validarRango(desde, hasta);

  const html = useMemo(() => {
    if (!datos || errorRango) return '';
    const g = construirGantt(datos, { desde, hasta, jefeId, soloConVacaciones, feriados, hoy });
    const jefe = jefes.find((j) => j.id === jefeId);
    return htmlGantt(g, {
      desde,
      hasta,
      emitido: hoy,
      filtro: jefe ? `Equipo de ${jefe.nombre}` : '',
    });
  }, [datos, desde, hasta, jefeId, soloConVacaciones, feriados, hoy, jefes, errorRango]);

  function ajustarAlto() {
    const doc = frameRef.current?.contentDocument;
    if (doc?.body) setAltoFrame(Math.max(500, doc.body.scrollHeight + 10));
  }

  function imprimir() {
    const w = frameRef.current?.contentWindow;
    if (!w) return;
    w.focus();
    w.print();
  }

  return (
    <AppShell links={rrhhLinks} titulo="Carta Gantt de vacaciones" requiereRRHH>
      <Link href="/rrhh/informes" className="inline-block text-xs font-bold text-[#0F5C8C] mb-4">
        ← Volver a Informes
      </Link>

      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-4 space-y-3">
        <p className="text-xs text-slate-500">
          Muestra a todos los trabajadores activos de un vistazo y pinta los días de vacaciones según el estado de la
          solicitud. Elige el rango de fechas (máximo 4 meses, para que quepa legible en una hoja carta horizontal) y
          presiona Imprimir. En el diálogo de impresión puedes elegir también "Guardar como PDF".
        </p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-slate-500">Desde</label>
            <input
              type="date"
              value={desde}
              onChange={(e) => setDesde(e.target.value)}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="text-xs text-slate-500">Hasta</label>
            <input
              type="date"
              value={hasta}
              onChange={(e) => setHasta(e.target.value)}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
            />
          </div>
        </div>
        {errorRango && <p className="text-xs text-red-600">{errorRango}</p>}

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={jefeId}
            onChange={(e) => setJefeId(e.target.value)}
            className="border border-slate-300 rounded-lg px-3 py-2 text-xs"
          >
            <option value="">Todos los trabajadores</option>
            {jefes.map((j) => (
              <option key={j.id} value={j.id}>
                Solo el equipo de {j.nombre}
              </option>
            ))}
          </select>
          <label className="text-xs text-slate-600 flex items-center gap-2">
            <input type="checkbox" checked={soloConVacaciones} onChange={(e) => setSoloConVacaciones(e.target.checked)} />
            Mostrar solo quienes tienen vacaciones en el rango
          </label>
          <button
            onClick={imprimir}
            disabled={!html}
            className="ml-auto text-xs font-bold text-white bg-[#0F5C8C] rounded-lg px-4 py-2 disabled:opacity-60"
          >
            🖨️ Imprimir / guardar PDF
          </button>
        </div>
        {error && <p className="text-xs text-red-600">{error}</p>}
      </div>

      {cargando && <p className="text-sm text-slate-400">Cargando datos…</p>}

      {html && (
        <div className="bg-slate-100 rounded-xl border border-slate-200 p-3 overflow-x-auto">
          <p className="text-[10px] text-slate-400 mb-2">
            Vista previa de la hoja (carta horizontal). Colores: {LEYENDA.map((l) => l.texto).join(' · ')}.
          </p>
          <iframe
            ref={frameRef}
            title="Carta Gantt de vacaciones"
            srcDoc={html}
            onLoad={ajustarAlto}
            style={{ width: '11in', height: altoFrame, border: '1px solid #cbd5e1', background: '#fff' }}
          />
        </div>
      )}
    </AppShell>
  );
}
