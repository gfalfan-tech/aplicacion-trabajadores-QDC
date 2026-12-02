// Helpers compartidos para Rendición de Gastos: formateo de montos,
// etiquetas de estado/categoría/tipo de documento y el cálculo de las
// fechas de resolución que ve el trabajador — mismo criterio que
// lib/estadoVacaciones.js, adaptado a esta rendición (que puede ser en
// CLP o USD, y donde la segunda firma es "Finanzas" en vez de un nombre
// de persona).

export const CATEGORIAS = [
  { value: 'combustible', label: 'Combustible' },
  { value: 'peaje', label: 'Peaje' },
  { value: 'transportes', label: 'Transportes' },
  { value: 'hotel', label: 'Hotel' },
  { value: 'alimentacion', label: 'Alimentación' },
  { value: 'comidas_negocio', label: 'Comidas de Negocio' },
  { value: 'otros', label: 'Otros' },
];

const ETIQUETA_CATEGORIA = Object.fromEntries(CATEGORIAS.map((c) => [c.value, c.label]));

export function etiquetaCategoria(categoria) {
  return ETIQUETA_CATEGORIA[categoria] || categoria;
}

export const TIPOS_DOCUMENTO = [
  { value: 'factura', label: 'Factura' },
  { value: 'boleta', label: 'Boleta' },
  { value: 'vale_por', label: 'Vale por' },
];

const ETIQUETA_TIPO_DOCUMENTO = Object.fromEntries(TIPOS_DOCUMENTO.map((t) => [t.value, t.label]));

export function etiquetaTipoDocumento(tipo) {
  return ETIQUETA_TIPO_DOCUMENTO[tipo] || tipo;
}

export const estadoRendicionStyle = {
  borrador: 'bg-slate-100 text-slate-600',
  pendiente: 'bg-amber-100 text-amber-800',
  aprobada_jefe: 'bg-blue-100 text-blue-800',
  aprobada: 'bg-green-100 text-green-800',
  rechazada: 'bg-red-100 text-red-800',
};

export function estadoRendicionLabel(estado) {
  if (estado === 'aprobada_jefe') return 'aprobada, a la espera de firma de Finanzas';
  return estado;
}

// --- Monedas ----------------------------------------------------------------
// Cada línea de gasto lleva su propia moneda (CLP o USD) y una misma
// rendición puede mezclar las dos (viajes al extranjero). Los totales, lo
// entregado por QDC y la diferencia se calculan SIEMPRE por separado para
// cada moneda — nunca se suman pesos con dólares.
export const MONEDAS = [
  { value: 'CLP', label: 'CLP · pesos' },
  { value: 'USD', label: 'USD · dólares' },
];

export const NOMBRE_MONEDA = { CLP: 'Pesos (CLP)', USD: 'Dólares (USD)' };

export function monedaDeLinea(linea) {
  return linea?.moneda === 'USD' ? 'USD' : 'CLP';
}

// Formato de montos: CLP sin decimales y con "$" ($496.691); USD con
// centavos, con el prefijo "USD" y SIN "$" (USD 1.040,00). El signo
// negativo va adelante: -$496.691 / -USD 1.040,00.
export function formatearMonto(monto, moneda) {
  const n = Number(monto || 0);
  const signo = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  if (moneda === 'USD') {
    return `${signo}USD ${abs.toLocaleString('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `${signo}$${abs.toLocaleString('es-CL', { maximumFractionDigits: 0 })}`;
}

// Suma las líneas. Con `moneda` suma solo las de esa moneda.
export function totalLineas(lineas, moneda) {
  return (lineas || [])
    .filter((l) => !moneda || monedaDeLinea(l) === moneda)
    .reduce((acc, l) => acc + Number(l.monto || 0), 0);
}

export function totalesPorMoneda(lineas) {
  return { CLP: totalLineas(lineas, 'CLP'), USD: totalLineas(lineas, 'USD') };
}

// Lo entregado por QDC, por moneda. total_entregado_qdc es el entregado en
// PESOS (nombre heredado) y total_entregado_usd el entregado en DÓLARES.
export function entregadoPorMoneda(rendicion) {
  return {
    CLP: Number(rendicion?.total_entregado_qdc || 0),
    USD: Number(rendicion?.total_entregado_usd || 0),
  };
}

// Una fila de resumen por cada moneda en uso (con líneas o con dinero
// entregado). Si todavía no hay nada, muestra solo pesos.
export function resumenPorMoneda(rendicion, lineas) {
  const gastado = totalesPorMoneda(lineas);
  const entregado = entregadoPorMoneda(rendicion);
  const enUso = (m) =>
    (lineas || []).some((l) => monedaDeLinea(l) === m) || entregado[m] !== 0;
  let monedas = ['CLP', 'USD'].filter(enUso);
  if (monedas.length === 0) monedas = ['CLP'];
  return monedas.map((moneda) => ({
    moneda,
    nombre: NOMBRE_MONEDA[moneda],
    entregado: entregado[moneda],
    gastado: gastado[moneda],
    diferencia: entregado[moneda] - gastado[moneda],
  }));
}

// "$496.691 + USD 1.040,00" — solo las monedas con monto. Para correos y listas.
export function textoTotales(totales) {
  const partes = ['CLP', 'USD']
    .filter((m) => Number(totales?.[m] || 0) !== 0)
    .map((m) => formatearMonto(totales[m], m));
  return partes.length ? partes.join(' + ') : formatearMonto(0, 'CLP');
}

// Frase que explica la diferencia entre lo entregado por QDC y lo gastado,
// en una moneda. Positiva (sobró plata del anticipo) → el trabajador le
// debe la diferencia a la empresa. Negativa (gastó más de lo que le
// entregaron) → la empresa le debe reembolsar la diferencia al trabajador.
export function mensajeDiferencia(diferencia, moneda) {
  const monto = Number(diferencia || 0);
  if (monto === 0) return `${moneda}: sin diferencia — el total gastado coincide con lo entregado por QDC.`;
  if (monto > 0) return `${moneda}: el total a devolver a la empresa es de ${formatearMonto(monto, moneda)}`;
  return `${moneda}: el total a reembolsar al trabajador es de ${formatearMonto(Math.abs(monto), moneda)}`;
}

// Arma las líneas de fecha para "Mis rendiciones": envío, aprobación del
// jefe directo (si la hubo) y resolución final. La resolución final puede
// haberla hecho Finanzas (segunda firma, o aprobación/rechazo único
// cuando no hay jefe directo válido) o el propio jefe directo (si
// rechazó en la primera etapa) — se calcula comparando aprobado_por con
// el jefe_directo_id del trabajador, igual que en vacaciones.
export function fechasResolucionRendicion(rendicion, jefeDirectoId) {
  const fechas = [];
  if (rendicion.fecha_envio) {
    fechas.push({ etiqueta: 'Enviada', fecha: rendicion.fecha_envio });
  } else {
    fechas.push({ etiqueta: 'Creada', fecha: rendicion.created_at });
  }

  if (rendicion.fecha_aprobacion_jefe) {
    fechas.push({ etiqueta: 'Aprobada por tu jefe directo', fecha: rendicion.fecha_aprobacion_jefe });
  }

  if (rendicion.fecha_resolucion) {
    const loResolvioElJefe =
      !rendicion.fecha_aprobacion_jefe &&
      rendicion.aprobado_por &&
      rendicion.aprobado_por === jefeDirectoId;
    const quien = loResolvioElJefe ? 'tu jefe directo' : 'Finanzas';
    const accion = rendicion.estado === 'rechazada' ? 'Rechazada por' : 'Resuelta por';
    fechas.push({ etiqueta: `${accion} ${quien}`, fecha: rendicion.fecha_resolucion });
  }

  return fechas;
}

// Folio correlativo de la rendición, con ceros a la izquierda: 1 -> "001".
export function formatearFolio(folio) {
  if (folio === null || folio === undefined) return '';
  return String(folio).padStart(3, '0');
}
