-- =========================================================
-- Rendición de Gastos — moneda POR LÍNEA (CLP o USD en la misma rendición)
-- =========================================================
-- Hasta ahora la moneda era una sola para toda la rendición. Desde este
-- cambio:
--   * Cada línea de gasto guarda su propia moneda ('CLP' o 'USD').
--   * "Entregado por QDC" se guarda por moneda: total_entregado_qdc pasa
--     a ser el entregado en PESOS (CLP) y total_entregado_usd es el
--     entregado en DÓLARES. La diferencia se calcula por separado.
--   * El tipo de cambio queda opcional (solo referencia en el PDF).
--   * rendiciones_gastos.moneda queda como columna heredada: ya no la usa
--     la pantalla (no se borra para no romper nada).
--
-- Aplicar en el SQL Editor de Supabase. Es SEGURO DE RE-EJECUTAR: el
-- traspaso de datos antiguos corre una sola vez (solo si la columna
-- "moneda" aún no existe en las líneas).
-- =========================================================

alter table rendiciones_gastos
  add column if not exists total_entregado_usd numeric(14, 2) not null default 0;

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'rendicion_gastos_lineas'
      and column_name = 'moneda'
  ) then
    alter table rendicion_gastos_lineas
      add column moneda text not null default 'CLP'
      check (moneda in ('CLP', 'USD'));

    -- Rendiciones antiguas: cada línea hereda la moneda que tenía su rendición.
    update rendicion_gastos_lineas l
       set moneda = r.moneda
      from rendiciones_gastos r
     where r.id = l.rendicion_id
       and r.moneda = 'USD';

    -- Rendiciones antiguas en USD: lo entregado pasa al campo en dólares.
    update rendiciones_gastos
       set total_entregado_usd = total_entregado_qdc,
           total_entregado_qdc = 0
     where moneda = 'USD';
  end if;
end $$;

-- -----------------------------------------------------
-- Lectura de la rendición desde el correo de revisión (por token):
-- ahora devuelve también los totales en dólares.
-- -----------------------------------------------------
drop function if exists obtener_rendicion_gastos_token(uuid);

create or replace function obtener_rendicion_gastos_token(p_token uuid)
returns table (
  id uuid,
  nombre_completo text,
  rut text,
  moneda text,
  total_entregado_qdc numeric,
  estado text,
  revision_etapa text,
  fecha_envio timestamptz,
  total_lineas numeric,
  total_entregado_usd numeric,
  total_lineas_usd numeric
)
language plpgsql
security definer
set search_path = public
as $$
begin
  -- OJO: "total_lineas" = total gastado en PESOS (CLP);
  --      "total_lineas_usd" = total gastado en DÓLARES.
  return query
    select
      r.id, t.nombre_completo, t.rut,
      r.moneda, r.total_entregado_qdc,
      r.estado, r.revision_etapa, r.fecha_envio,
      coalesce(sum(l.monto) filter (where l.moneda = 'CLP'), 0) as total_lineas,
      r.total_entregado_usd,
      coalesce(sum(l.monto) filter (where l.moneda = 'USD'), 0) as total_lineas_usd
    from rendiciones_gastos r
    join trabajadores t on t.id = r.trabajador_id
    left join rendicion_gastos_lineas l on l.rendicion_id = r.id
    where r.revision_token = p_token
      and r.revision_token_expira > now()
    group by r.id, t.nombre_completo, t.rut,
      r.moneda, r.total_entregado_qdc, r.total_entregado_usd,
      r.estado, r.revision_etapa, r.fecha_envio;
end;
$$;

revoke all on function obtener_rendicion_gastos_token(uuid) from public;
grant execute on function obtener_rendicion_gastos_token(uuid) to anon, authenticated;

-- =========================================================
-- Fin.
-- =========================================================
