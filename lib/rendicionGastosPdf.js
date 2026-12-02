import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  EMPRESA,
  formatFechaLarga,
  formatFechaCorta,
  dibujarMembrete,
  dibujarSelloEstado,
  dibujarFirmasRendicionGastos,
} from './pdfComun';
import {
  formatearMonto,
  formatearFolio,
  etiquetaCategoria,
  etiquetaTipoDocumento,
  totalLineas,
  monedaDeLinea,
  resumenPorMoneda,
  mensajeDiferencia,
} from './rendicionGastosLogica';

// Fecha corta para la tabla (28-08-2026): ocupa una sola línea.
function fechaTabla(fechaISO) {
  const [anio, mes, dia] = fechaISO.split('-');
  return `${dia}-${mes}-${anio}`;
}

/**
 * Arma el PDF de "Rendición de Gastos" — disponible siempre como
 * previsualización (esté en borrador, pendiente o ya resuelta; el sello
 * y las firmas solo se dibujan una vez aprobada/rechazada). `rendicion`
 * debe venir ya con las relaciones cargadas (ver
 * lib/rendicionGastos.js#obtenerRendicion): trabajadores(nombre_completo,
 * rut), jefe_aprobador(nombre_completo) y rendicion_gastos_lineas(*).
 */
async function armarPdfRendicionGastos(rendicion) {
  const doc = new jsPDF({ unit: 'mm', format: 'letter' });
  const margen = 22;
  const anchoPagina = 216;

  let y = await dibujarMembrete(doc, anchoPagina, 14);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('RENDICIÓN DE GASTOS', anchoPagina / 2, y, { align: 'center' });
  if (rendicion.folio) {
    doc.setFontSize(11);
    doc.text(`Folio N° ${formatearFolio(rendicion.folio)}`, anchoPagina - margen, y, { align: 'right' });
    doc.setFontSize(16);
  }
  y += 7;
  if (rendicion.titulo) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 92, 140);
    const lineasTitulo = doc.splitTextToSize(rendicion.titulo.toUpperCase(), anchoPagina - margen * 2);
    doc.text(lineasTitulo, anchoPagina / 2, y, { align: 'center' });
    doc.setTextColor(0);
    y += lineasTitulo.length * 5.5 + 1;
  }
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(EMPRESA.razonSocial, anchoPagina / 2, y, { align: 'center' });
  y += 10;

  const trabajador = rendicion.trabajadores || {};
  const lineas = rendicion.rendicion_gastos_lineas || [];
  const resumen = resumenPorMoneda(rendicion, lineas);
  const hayUsd = lineas.some((l) => monedaDeLinea(l) === 'USD');
  const hayClp = lineas.some((l) => monedaDeLinea(l) === 'CLP');
  const textoMonedas = hayUsd && hayClp ? 'CLP y USD' : hayUsd ? 'USD' : 'CLP';

  autoTable(doc, {
    startY: y,
    margin: { left: margen, right: margen },
    styles: { fontSize: 9.5, cellPadding: 3, textColor: 0, lineColor: 0, lineWidth: 0.2 },
    theme: 'grid',
    body: [
      ['Trabajador', trabajador.nombre_completo || '—', 'RUT', trabajador.rut || '—'],
      ['Monedas', textoMonedas, 'Fecha', formatFechaLarga(new Date(rendicion.fecha_envio || rendicion.created_at))],
    ],
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 30 },
      1: { cellWidth: 62 },
      2: { fontStyle: 'bold', cellWidth: 20 },
      3: { cellWidth: 'auto' },
    },
  });
  y = doc.lastAutoTable.finalY + 6;

  // --- Resumen por moneda ---------------------------------------------------
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(21, 58, 91);
  doc.text('RESUMEN POR MONEDA', margen, y);
  doc.setTextColor(0);
  autoTable(doc, {
    startY: y + 2,
    margin: { left: margen, right: margen },
    theme: 'grid',
    styles: { fontSize: 9.5, cellPadding: 2.5, textColor: 0, lineColor: 0, lineWidth: 0.2 },
    headStyles: { fillColor: [15, 92, 140], textColor: 255, lineColor: 0 },
    head: [['Moneda', 'Entregado por QDC', 'Total gastado', 'Diferencia']],
    body: resumen.map((r) => [
      r.nombre,
      formatearMonto(r.entregado, r.moneda),
      formatearMonto(r.gastado, r.moneda),
      formatearMonto(r.diferencia, r.moneda),
    ]),
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right', fontStyle: 'bold' },
    },
  });
  y = doc.lastAutoTable.finalY + 6;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  for (const r of resumen) {
    doc.setTextColor(...(r.diferencia >= 0 ? [21, 128, 61] : [185, 28, 28]));
    doc.text(mensajeDiferencia(r.diferencia, r.moneda), margen, y);
    y += 5;
  }
  doc.setTextColor(0);
  y += 4;

  // --- Un grupo de gastos por cada moneda -------------------------------------
  const grupos = ['CLP', 'USD']
    .map((m) => ({ moneda: m, lineas: lineas.filter((l) => monedaDeLinea(l) === m) }))
    .filter((g) => g.lineas.length > 0);

  if (grupos.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9.5);
    doc.text('Sin líneas de gasto cargadas.', margen, y);
    y += 10;
  }

  for (const g of grupos) {
    if (y > 235) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(21, 58, 91);
    doc.text(`GASTOS EN ${g.moneda === 'CLP' ? 'PESOS CHILENOS (CLP)' : 'DÓLARES (USD)'}`, margen, y);
    doc.setTextColor(0);
    autoTable(doc, {
      startY: y + 2,
      margin: { left: margen, right: margen },
      theme: 'grid',
      rowPageBreak: 'avoid',
      showFoot: 'lastPage', // el subtotal sale una sola vez, al final del grupo (no en cada hoja)
      styles: { fontSize: 9, cellPadding: 2.5, overflow: 'linebreak', textColor: 0, lineColor: 0, lineWidth: 0.2 },
      headStyles: { fillColor: [15, 92, 140], textColor: 255, lineColor: 0 },
      head: [['Fecha', 'Categoría', 'Documento', 'Descripción', 'Monto']],
      body: g.lineas.map((l) => [
        fechaTabla(l.fecha_gasto),
        etiquetaCategoria(l.categoria),
        etiquetaTipoDocumento(l.tipo_documento),
        l.descripcion || '—',
        formatearMonto(l.monto, g.moneda),
      ]),
      foot: [
        [
          { content: `Subtotal ${g.moneda}`, colSpan: 4, styles: { halign: 'right' } },
          formatearMonto(totalLineas(lineas, g.moneda), g.moneda),
        ],
      ],
      footStyles: { fillColor: [230, 241, 251], textColor: 0, fontStyle: 'bold', lineColor: 0, halign: 'right' },
      columnStyles: {
        0: { cellWidth: 24 },
        1: { cellWidth: 27 },
        2: { cellWidth: 25 },
        3: { cellWidth: 'auto' },
        4: { cellWidth: 30, halign: 'right' },
      },
    });
    y = doc.lastAutoTable.finalY + 8;
  }

  // Tipo de cambio: solo si el trabajador lo ingresó, y solo como referencia.
  const totalUsd = totalLineas(lineas, 'USD');
  if (rendicion.tipo_cambio && totalUsd > 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.text(
      `Referencia: total gastado en dólares a tipo de cambio $${Number(rendicion.tipo_cambio).toLocaleString('es-CL')} = ${formatearMonto(
        totalUsd * Number(rendicion.tipo_cambio),
        'CLP'
      )}`,
      margen,
      y
    );
    y += 8;
  }
  y += 6;

  // El sello y las firmas necesitan espacio libre al final (aprobada: unos
  // 62 mm; rechazada: unos 35 mm). Si no caben, van en una hoja nueva que
  // se identifica con el folio y el trabajador, para que no quede suelta.
  const espacioNecesario = rendicion.estado === 'aprobada' ? 62 : rendicion.estado === 'rechazada' ? 35 : 0;
  if (espacioNecesario && y + espacioNecesario > 270) {
    doc.addPage();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(0);
    const partes = ['Rendición de Gastos'];
    if (rendicion.folio) partes.push(`Folio N° ${formatearFolio(rendicion.folio)}`);
    if (rendicion.titulo) partes.push(rendicion.titulo);
    doc.text(partes.join(' · '), margen, 20);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(`${trabajador.nombre_completo || '—'} · RUT ${trabajador.rut || '—'}`, margen, 25);
    y = 45;
  }

  if (rendicion.estado === 'aprobada' || rendicion.estado === 'rechazada') {
    const aprobada = rendicion.estado === 'aprobada';
    const ySelloFin = dibujarSelloEstado(doc, rendicion.estado, anchoPagina, y, undefined, aprobada);
    if (aprobada) {
      await dibujarFirmasRendicionGastos(doc, anchoPagina, ySelloFin, {
        jefeNombre: rendicion.jefe_aprobador?.nombre_completo,
        trabajadorNombre: trabajador.nombre_completo,
      });
    }
  } else {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(10);
    doc.setTextColor(150);
    let mensaje = 'Borrador — todavía no se ha enviado para revisión.';
    if (rendicion.estado === 'pendiente') mensaje = 'Rendición pendiente de revisión por la jefatura.';
    if (rendicion.estado === 'aprobada_jefe') mensaje = 'Aprobada por el jefe directo. Pendiente de la firma de Finanzas.';
    doc.text(mensaje, margen, y);
    doc.setTextColor(0);
  }

  return doc;
}

function nombreArchivo(rendicion) {
  const rut = (rendicion.trabajadores?.rut || '').replace(/\./g, '').replace(/-/g, '');
  const fecha = (rendicion.fecha_envio || rendicion.created_at || '').slice(0, 10);
  const slugTitulo = (rendicion.titulo || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  const folio = rendicion.folio ? `${formatearFolio(rendicion.folio)}_` : '';
  return `rendicion_gastos_${folio}${slugTitulo ? slugTitulo + '_' : ''}${rut || 'borrador'}_${fecha}.pdf`;
}

export async function verPdfRendicionGastos(rendicion) {
  const doc = await armarPdfRendicionGastos(rendicion);
  window.open(doc.output('bloburl'), '_blank');
}

export async function descargarPdfRendicionGastos(rendicion) {
  const doc = await armarPdfRendicionGastos(rendicion);
  doc.save(nombreArchivo(rendicion));
}
