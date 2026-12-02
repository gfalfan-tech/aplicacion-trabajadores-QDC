import { NextResponse } from 'next/server';
import { autenticar } from '@/lib/apiAuth';

// Entrega, solo a RR.HH./administrador, TODO lo necesario para la auditoría
// de vacaciones: trabajadores, la carga base vigente (vacaciones_saldo_inicial),
// el saldo que hoy muestra la app (v_vacaciones_saldo) y cada solicitud de
// vacaciones en cualquier estado. Es solo lectura: no modifica nada.
// Se usa la llave de servicio para no depender de las políticas RLS por fila.
export async function GET(req) {
  let auth;
  try {
    auth = await autenticar(req);
  } catch (e) {
    return NextResponse.json({ error: e.error }, { status: e.status });
  }
  if (!auth.esRRHH) {
    return NextResponse.json({ error: 'No tienes permiso para ver esta auditoría.' }, { status: 403 });
  }

  const { admin } = auth;
  const [trab, base, saldo, sol] = await Promise.all([
    admin
      .from('trabajadores')
      .select('id, nombre_completo, rut, cargo, estado, fecha_ingreso, jefe_directo_id'),
    admin.from('vacaciones_saldo_inicial').select('*'),
    admin.from('v_vacaciones_saldo').select('*'),
    admin.from('solicitudes_vacaciones').select('*').order('created_at', { ascending: true }),
  ]);

  const fallo = trab.error || base.error || saldo.error || sol.error;
  if (fallo) {
    return NextResponse.json({ error: fallo.message }, { status: 500 });
  }

  return NextResponse.json({
    trabajadores: trab.data || [],
    cargasBase: base.data || [],
    saldos: saldo.data || [],
    solicitudes: sol.data || [],
  });
}
