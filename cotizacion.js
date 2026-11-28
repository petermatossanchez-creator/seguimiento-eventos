/* =========================================================================
   COTIZACION FORMAL EN PDF
   Reproduce el formato de Bocadillos Rich Taste: logotipo, encabezado, datos
   del cliente y fiscales, tabla de conceptos, totales con ITBIS, sello y
   firmas. Se genera dentro del telefono con jsPDF; no sale nada a ningun
   servidor ajeno.
   ========================================================================= */
'use strict';

var PDF = (function () {

  var VERDE = [28, 74, 51];      // #1c4a33
  var TINTA = [26, 31, 28];      // #1a1f1c
  var GRIS = [91, 102, 96];      // #5b6660
  var GRIS_CL = [243, 244, 243];
  var LINEA = [205, 210, 207];

  var M = 45;                    // margen izquierdo
  var D = 567;                   // borde derecho (612 - 45)
  var ANCHO = D - M;

  var imagenes = {};             // cache de logo y sello en base64

  function cargarImagen(ruta) {
    if (imagenes[ruta]) { return Promise.resolve(imagenes[ruta]); }
    return fetch(ruta).then(function (r) {
      if (!r.ok) { throw new Error('No se pudo cargar ' + ruta); }
      return r.blob();
    }).then(function (b) {
      return new Promise(function (res, rej) {
        var fr = new FileReader();
        fr.onload = function () { imagenes[ruta] = fr.result; res(fr.result); };
        fr.onerror = rej;
        fr.readAsDataURL(b);
      });
    }).catch(function () { return null; });
  }

  var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
               'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

  function fechaLarga(iso) {
    var p = String(iso || '').substring(0, 10).split('-');
    if (p.length !== 3) { return String(iso || ''); }
    return Number(p[2]) + ' de ' + MESES[Number(p[1]) - 1] + ' de ' + p[0];
  }

  function miles(n) {
    n = Number(n) || 0;
    var s = n.toFixed(2).split('.');
    s[0] = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return s.join('.');
  }

  function txt(doc, t, x, y, op) {
    op = op || {};
    doc.setFont('helvetica', op.peso || 'normal');
    doc.setFontSize(op.tam || 10);
    var c = op.color || TINTA;
    doc.setTextColor(c[0], c[1], c[2]);
    if (op.espaciado) { doc.setCharSpace(op.espaciado); }
    doc.text(String(t === null || t === undefined ? '' : t), x, y,
             { align: op.align || 'left' });
    if (op.espaciado) { doc.setCharSpace(0); }
  }

  function linea(doc, x1, y, x2, color, grosor) {
    var c = color || LINEA;
    doc.setDrawColor(c[0], c[1], c[2]);
    doc.setLineWidth(grosor || 0.7);
    doc.line(x1, y, x2, y);
  }

  /* ---------------------------------------------------------- encabezado */
  function encabezado(doc, d, pagina) {
    if (d.logo) {
      try { doc.addImage(d.logo, 'JPEG', M, 42, 61, 61); } catch (e) { /* sigue */ }
    }
    /* El bloque de la derecha arranca cerca de x=400, asi que el izquierdo
       no puede pasar de 388. Primero se reduce la letra; si aun no cabe, el
       nombre se parte en dos lineas. Antes se montaba sobre el titulo. */
    var xIzq = M + 73;
    var maxIzq = 388 - xIzq;
    var nombre = String(d.negocio || '').toUpperCase();
    var tamN = encajar(doc, nombre, maxIzq, 16.5, 9, 'bold', 0);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(tamN);
    var lineasN = doc.splitTextToSize(nombre, maxIzq).slice(0, 2);
    var y = lineasN.length > 1 ? 68 : 76;
    lineasN.forEach(function (t, i) {
      txt(doc, t, xIzq, y + i * (tamN + 2), { tam: tamN, peso: 'bold',
                                              color: VERDE });
    });
    y += (lineasN.length - 1) * (tamN + 2) + 15;

    var sub = String(d.subtitulo || '');
    if (sub) {
      var esp = 1.1;
      var tamS = encajar(doc, sub, maxIzq, 8, 6, 'normal', esp);
      if (tamS <= 6.5) { esp = 0.3; }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(tamS);
      doc.setCharSpace(esp);
      var lineasS = doc.splitTextToSize(sub, maxIzq).slice(0, 2);
      doc.setCharSpace(0);
      lineasS.forEach(function (t, i) {
        txt(doc, t, xIzq, y + i * (tamS + 2.5), { tam: tamS, color: GRIS,
                                                  espaciado: esp });
      });
      y += (lineasS.length - 1) * (tamS + 2.5) + 13;
    }
    if (d.rnc) {
      /* Si en Ajustes escribieron "RNC 402..." no se repite la etiqueta. */
      var soloRnc = String(d.rnc).replace(/^\s*(rnc|r\.n\.c\.)\s*[:.-]?\s*/i, '');
      txt(doc, 'RNC: ' + soloRnc, xIzq, Math.min(y, 124),
          { tam: 8.5, peso: 'bold', color: GRIS });
    }

    txt(doc, d.documento, D, 72, { tam: 13.5, peso: 'bold', align: 'right' });
    txt(doc, d.leyenda_fiscal, D, 86,
        { tam: 8, color: GRIS, align: 'right', espaciado: 0.6 });

    txt(doc, 'No.: ', D - doc.getTextWidth(' ') - anchoBold(doc, d.numero, 9.8),
        104, { tam: 9.8, color: GRIS, align: 'right' });
    txt(doc, d.numero, D, 104, { tam: 9.8, peso: 'bold', align: 'right' });

    var f = fechaLarga(d.fecha);
    txt(doc, 'Fecha: ', D - anchoBold(doc, f, 9.8), 120,
        { tam: 9.8, color: GRIS, align: 'right' });
    txt(doc, f, D, 120, { tam: 9.8, peso: 'bold', align: 'right' });

    linea(doc, M, 138, D, VERDE, 1.4);
    if (pagina > 1) {
      txt(doc, 'Continuación', M, 152, { tam: 8, color: GRIS });
    }
  }

  /* Reduce el tamano de letra hasta que el texto quepa en el ancho dado. */
  function encajar(doc, texto, maxAncho, tamIni, tamMin, peso, espaciado) {
    var t = String(texto || '');
    if (!t) { return tamIni; }
    doc.setFont('helvetica', peso || 'normal');
    var tam = tamIni;
    while (tam > tamMin) {
      doc.setFontSize(tam);
      var ancho = doc.getTextWidth(t) +
                  (espaciado ? espaciado * Math.max(0, t.length - 1) : 0);
      if (ancho <= maxAncho) { break; }
      tam -= 0.5;
    }
    return tam;
  }

  function anchoBold(doc, t, tam) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(tam);
    return doc.getTextWidth(String(t));
  }

  /* ------------------------------------------------------ datos y fiscal */
  function bloqueDatos(doc, d) {
    var y = 168;
    txt(doc, 'CLIENTE', M, y, { tam: 8.5, peso: 'bold', color: VERDE,
                                espaciado: 1 });
    txt(doc, 'DATOS FISCALES Y DEL EVENTO', 310, y,
        { tam: 8.5, peso: 'bold', color: VERDE, espaciado: 1 });

    txt(doc, d.cliente, M, y + 22, { tam: 13.5, peso: 'bold' });

    var fila = function (etiqueta, valor, x, yy, finX) {
      txt(doc, etiqueta, x, yy, { tam: 9.5, color: GRIS });
      var xv = x + doc.getTextWidth(etiqueta) + 8;
      linea(doc, xv, yy + 2.5, finX);
      if (valor) { txt(doc, valor, xv + 3, yy, { tam: 9.5, peso: 'bold' }); }
    };
    fila('RNC / Cédula:', d.rnc_cliente, M, y + 52, 285);
    fila('NCF:', d.ncf, 310, y + 36, D);
    fila('Condición de pago:', d.condicion_pago, 310, y + 62, D);
    fila('Lugar del evento:', d.lugar, 310, y + 88, D);
    return 244;
  }

  /* --------------------------------------------------------------- tabla */
  var COL_CANT = 330, COL_PU = 452, COL_TOT = D;

  function cabeceraTabla(doc, y) {
    doc.setFillColor(GRIS_CL[0], GRIS_CL[1], GRIS_CL[2]);
    doc.rect(M, y, ANCHO, 26, 'F');
    linea(doc, M, y, D, TINTA, 1.1);
    linea(doc, M, y + 26, D, LINEA, 0.7);
    var yt = y + 17;
    txt(doc, 'DESCRIPCIÓN', M + 11, yt, { tam: 8.5, peso: 'bold', espaciado: 0.8 });
    txt(doc, 'CANTIDAD', COL_CANT, yt, { tam: 8.5, peso: 'bold',
                                         align: 'right', espaciado: 0.8 });
    txt(doc, 'PRECIO UNIT. (RD$)', COL_PU, yt, { tam: 8.5, peso: 'bold',
                                                 align: 'right', espaciado: 0.8 });
    txt(doc, 'TOTAL (RD$)', COL_TOT - 11, yt, { tam: 8.5, peso: 'bold',
                                                align: 'right', espaciado: 0.8 });
    return y + 26;
  }

  function dibujarLineas(doc, d, y, pagina, nuevaPagina) {
    var LIMITE = 620;
    d.lineas.forEach(function (l) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      var detalle = l.detalle
        ? doc.splitTextToSize(l.detalle, 250) : [];
      var alto = 22 + detalle.length * 11;
      if (y + alto > LIMITE) {
        y = nuevaPagina();
      }
      txt(doc, l.descripcion, M + 11, y + 15, { tam: 10.5, peso: 'bold' });
      txt(doc, l.cantidad, COL_CANT, y + 15, { tam: 10.5, align: 'right' });
      txt(doc, miles(l.precio_unitario), COL_PU, y + 15,
          { tam: 10.5, align: 'right' });
      txt(doc, miles(l.total), COL_TOT - 11, y + 15,
          { tam: 10.5, peso: 'bold', align: 'right' });
      detalle.forEach(function (t, i) {
        txt(doc, t, M + 11, y + 28 + i * 11, { tam: 9, color: GRIS });
      });
      y += alto;
      linea(doc, M, y, D, LINEA, 0.6);
    });
    return y;
  }

  /* -------------------------------------------------------------- totales */
  function totales(doc, d, y) {
    var x1 = 310;
    var yy = y + 26;
    txt(doc, 'Subtotal', x1, yy, { tam: 10, color: GRIS });
    txt(doc, 'RD$ ' + miles(d.subtotal), D, yy, { tam: 10.5, align: 'right' });
    if (d.itbis > 0) {
      yy += 24;
      txt(doc, 'ITBIS (' + d.itbis_pct + ' %)', x1, yy, { tam: 10, color: GRIS });
      txt(doc, 'RD$ ' + miles(d.itbis), D, yy, { tam: 10.5, align: 'right' });
    }
    if (d.descuento > 0) {
      yy += 24;
      txt(doc, 'Descuento', x1, yy, { tam: 10, color: GRIS });
      txt(doc, '- RD$ ' + miles(d.descuento), D, yy, { tam: 10.5, align: 'right' });
    }
    yy += 14;
    doc.setFillColor(VERDE[0], VERDE[1], VERDE[2]);
    doc.rect(x1, yy, D - x1, 38, 'F');
    txt(doc, 'TOTAL GENERAL', x1 + 14, yy + 24,
        { tam: 9.8, peso: 'bold', color: [255, 255, 255], espaciado: 0.8 });
    txt(doc, 'RD$ ' + miles(d.total), D - 14, yy + 24,
        { tam: 13.5, peso: 'bold', color: [255, 255, 255], align: 'right' });
    return yy + 38;
  }

  /* --------------------------------------------------------- firmas y pie */
  function firmas(doc, d) {
    var yl = 676;
    if (d.sello) {
      try { doc.addImage(d.sello, 'JPEG', 98, 546, 134, 134); } catch (e) { /* sigue */ }
    }
    linea(doc, M, yl, 285, TINTA, 0.9);
    linea(doc, 310, yl, D, TINTA, 0.9);
    txt(doc, 'Firma autorizada y sello', M, yl + 14, { tam: 10, peso: 'bold' });
    txt(doc, d.negocio, M, yl + 28, { tam: 9, color: GRIS });
    txt(doc, 'Aceptado por el cliente', 310, yl + 14, { tam: 10, peso: 'bold' });
    txt(doc, 'Nombre, firma y fecha', 310, yl + 28, { tam: 9, color: GRIS });
  }

  function pie(doc, d, pagina, total) {
    linea(doc, M, 736, D, LINEA, 0.7);
    var y = 752;
    txt(doc, 'Cotizaciones: ', M, y, { tam: 9, color: GRIS });
    var x = M + doc.getTextWidth('Cotizaciones: ');
    txt(doc, d.telefono, x, y, { tam: 9, peso: 'bold' });
    if (d.instagram) {
      txt(doc, d.instagram, 250, y, { tam: 9, color: GRIS });
    }
    txt(doc, 'Página ' + pagina + ' de ' + total, D, y,
        { tam: 9, color: GRIS, align: 'right' });
  }

  /* ------------------------------------------------------------ construir */
  function construir(d) {
    var jsPDFns = window.jspdf || window.jsPDF;
    var Ctor = jsPDFns.jsPDF || jsPDFns;
    var doc = new Ctor({ unit: 'pt', format: 'letter', compress: true });
    var paginas = 1;

    function nuevaPagina() {
      doc.addPage();
      paginas++;
      encabezado(doc, d, paginas);
      return cabeceraTabla(doc, 170);
    }

    encabezado(doc, d, 1);
    var y = bloqueDatos(doc, d);
    y = cabeceraTabla(doc, y + 22);
    y = dibujarLineas(doc, d, y, 1, nuevaPagina);
    totales(doc, d, y);
    firmas(doc, d);
    for (var i = 1; i <= paginas; i++) {
      doc.setPage(i);
      pie(doc, d, i, paginas);
    }
    return doc;
  }

  function preparar(d) {
    return Promise.all([cargarImagen('marca/logo.jpg'),
                        cargarImagen('marca/sello.jpg')])
      .then(function (r) {
        d.logo = r[0];
        d.sello = r[1];
        return construir(d);
      });
  }

  return { preparar: preparar, miles: miles, fechaLarga: fechaLarga };
})();
