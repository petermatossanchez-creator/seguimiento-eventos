/* =========================================================================
   SEGUIMIENTO DE EVENTOS  -  Picaderas y Buffets
   La hoja de calculo de Google es el servidor; esta app es solo la interfaz.
   ========================================================================= */
'use strict';

var VERSION = '3.3.1';

var LS = {
  cfg: 'sev.cfg', cat: 'sev.catalogo', ev: 'sev.eventos',
  cola: 'sev.cola', fecha: 'sev.sync', fiscal: 'sev.fiscal'
};

/* Escrituras que se pueden guardar como pendientes sin conexion: todas
   apuntan a un registro que ya existe en el servidor. Crear o borrar un
   evento siempre exige conexion, para no generar identificadores locales
   que despues no cuadren con la hoja. */
var ENCOLABLES = ['checklist.marcar', 'checklist.crear', 'checklist.borrar',
                  'consumos.crear', 'consumos.borrar', 'eventos.estado',
                  'eventos.actualizar', 'pagos.crear', 'pagos.borrar',
                  'lineas.crear', 'lineas.borrar'];

var estado = {
  url: '', token: '', usuario: '', demo: false,
  catalogo: null, eventos: [], cola: [], sync: '',
  vista: 'panel', detalle: null, tab: 'checklist',
  filtro: '', buscar: '', catTab: 'recetas', cargando: false,
  nuevasLineas: []
};

/* El servidor avisa qué sabe hacer. Así la app no se rompe si la hoja todavía
   tiene una versión anterior del código de Apps Script. */
function puede(c) {
  var caps = (estado.catalogo && estado.catalogo.capacidades) || [];
  return caps.indexOf(c) >= 0;
}

/* Los clientes no son una tabla aparte: se deducen del historial de eventos.
   Una sola fuente de verdad, cero sincronización que se pueda desfasar. */
function clientes() {
  var m = {};
  estado.eventos.forEach(function (e) {
    var n = String(e.cliente || '').trim();
    if (!n) { return; }
    var k = n.toLowerCase();
    if (!m[k]) {
      m[k] = { nombre: n, contacto: '', lugar: '', eventos: 0,
               facturado: 0, pagado: 0, ultima: '' };
    }
    var c = m[k];
    c.eventos++;
    c.facturado += num(e.precio_cotizado);
    c.pagado += num(e.pagado);
    if (e.contacto) { c.contacto = e.contacto; }
    if (e.lugar) { c.lugar = e.lugar; }
    if (String(e.fecha_evento) > c.ultima) { c.ultima = String(e.fecha_evento); }
  });
  return Object.keys(m).map(function (k) { return m[k]; })
    .sort(function (a, b) { return String(b.ultima).localeCompare(String(a.ultima)); });
}

/* Filtros rápidos de agenda, lo que de verdad se mira a diario. */
var RAPIDOS = [
  { k: '', t: 'Todos' },
  { k: '@hoy', t: 'Hoy' },
  { k: '@semana', t: 'Próximos 7 días' },
  { k: '@activos', t: 'En curso' },
  { k: '@cobrar', t: 'Por cobrar' }
];

function pasaFiltro(e, f) {
  if (!f) { return true; }
  if (f.charAt(0) !== '@') { return e.estado === f; }
  var d = diasDesdeHoy(e.fecha_evento);
  if (f === '@hoy') { return d === 0 && e.estado !== 'Cancelado'; }
  if (f === '@semana') {
    return d !== null && d >= 0 && d <= 7 && e.estado !== 'Cancelado';
  }
  if (f === '@activos') {
    return ['Confirmado', 'En produccion', 'Montado'].indexOf(e.estado) >= 0;
  }
  if (f === '@cobrar') {
    return e.estado !== 'Cancelado' && num(e.precio_cotizado) > 0 &&
           num(e.pagado) + 0.01 < num(e.precio_cotizado);
  }
  return true;
}

/* ---------------------------------------------------------------- utiles */
function $(s, r) { return (r || document).querySelector(s); }
function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

function esc(v) {
  return String(v === null || v === undefined ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

var fmtDOP = null;
try {
  fmtDOP = new Intl.NumberFormat('es-DO', {
    style: 'currency', currency: 'DOP', minimumFractionDigits: 2
  });
} catch (e) { fmtDOP = null; }

function dinero(n) {
  n = Number(n) || 0;
  if (fmtDOP) { return fmtDOP.format(n); }
  return 'RD$' + n.toFixed(2);
}
function dinero0(n) {
  n = Number(n) || 0;
  return 'RD$' + Math.round(n).toLocaleString('es-DO');
}
function pct(n) {
  if (n === '' || n === null || n === undefined || isNaN(n)) { return '—'; }
  return (Number(n) * 100).toFixed(1).replace('.', ',') + '%';
}
function num(v) { var n = Number(String(v === undefined ? '' : v).replace(/,/g, '')); return isNaN(n) ? 0 : n; }

function fecha(iso) {
  if (!iso) { return '—'; }
  var p = String(iso).substring(0, 10).split('-');
  if (p.length !== 3) { return String(iso); }
  return p[2] + '/' + p[1] + '/' + p[0];
}
function hoyISO() {
  var d = new Date();
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) +
         '-' + ('0' + d.getDate()).slice(-2);
}
function diasDesdeHoy(iso) {
  if (!iso) { return null; }
  var a = new Date(hoyISO() + 'T00:00:00');
  var b = new Date(String(iso).substring(0, 10) + 'T00:00:00');
  if (isNaN(b.getTime())) { return null; }
  return Math.round((b - a) / 86400000);
}
function claseEstado(e) {
  var m = {
    'Cotizado': 'e-cotizado', 'Confirmado': 'e-confirmado',
    'En produccion': 'e-produccion', 'Montado': 'e-montado',
    'Entregado': 'e-entregado', 'Cobrado': 'e-cobrado',
    'Cancelado': 'e-cancelado'
  };
  return m[e] || 'e-cotizado';
}

function leerLS(k, pordefecto) {
  try {
    var v = localStorage.getItem(k);
    return v ? JSON.parse(v) : pordefecto;
  } catch (e) { return pordefecto; }
}
function guardarLS(k, v) {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sin espacio */ }
}

var avisoT = null;
function aviso(msg, tipo) {
  var el = $('#aviso');
  el.textContent = msg;
  el.className = 'aviso' + (tipo ? ' ' + tipo : '');
  clearTimeout(avisoT);
  avisoT = setTimeout(function () { el.className = 'aviso oculto'; }, 3600);
}

/* ---------- conexion sin teclear ----------
   Un enlace de conexion lleva la direccion del servidor y el token metidos en
   el parametro "s". La app los guarda en el telefono y limpia la direccion,
   para que el token no quede a la vista ni en el historial del navegador. */
function _b64url(txt) {
  return btoa(unescape(encodeURIComponent(txt)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function _deB64url(txt) {
  var t = String(txt).replace(/-/g, '+').replace(/_/g, '/');
  while (t.length % 4) { t += '='; }
  return decodeURIComponent(escape(atob(t)));
}

function crearEnlaceConexion(incluirNombre) {
  var datos = [estado.url, estado.token];
  if (incluirNombre) { datos.push(estado.usuario || ''); }
  return location.origin + location.pathname + '?s=' + _b64url(datos.join('|'));
}

function leerEnlaceConexion() {
  try {
    var m = /[?&]s=([^&]+)/.exec(location.search);
    if (!m) { return null; }
    var p = _deB64url(decodeURIComponent(m[1])).split('|');
    if (p.length < 2 || !p[0] || !p[1]) { return null; }
    return { url: p[0], token: p[1], usuario: p[2] || '' };
  } catch (e) { return null; }
}

function _limpiarDireccion() {
  try {
    if (history.replaceState) {
      history.replaceState({}, '', location.pathname);
    }
  } catch (e) { /* nada */ }
}

/* ------------------------------------------------------------- transporte */
function esFalloDeRed(err) {
  var m = String(err && err.message ? err.message : err).toLowerCase();
  return !navigator.onLine || m.indexOf('failed to fetch') >= 0 ||
         m.indexOf('networkerror') >= 0 || m.indexOf('load failed') >= 0 ||
         m.indexOf('tiempo de espera') >= 0;
}

function api(accion, extra) {
  if (estado.demo) { return demoApi(accion, extra || {}); }
  if (!estado.url || !estado.token) {
    return Promise.reject(new Error('Falta configurar la URL y el token en Ajustes.'));
  }
  var cuerpo = { accion: accion, token: estado.token, usuario: estado.usuario || '' };
  var ex = extra || {};
  for (var k in ex) { if (Object.prototype.hasOwnProperty.call(ex, k)) { cuerpo[k] = ex[k]; } }

  var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
  var reloj = setTimeout(function () { if (ctrl) { ctrl.abort(); } }, 45000);

  /* Content-Type text/plain a proposito: evita la peticion previa CORS,
     que las aplicaciones web de Apps Script no saben atender. */
  return fetch(estado.url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(cuerpo),
    redirect: 'follow',
    signal: ctrl ? ctrl.signal : undefined
  }).then(function (r) {
    clearTimeout(reloj);
    if (!r.ok) { throw new Error('El servidor respondio ' + r.status + '.'); }
    return r.text();
  }).then(function (t) {
    var d;
    try { d = JSON.parse(t); }
    catch (e) {
      throw new Error('Respuesta no valida. Revise que la implementacion este ' +
                      'publicada con acceso para "Cualquier persona".');
    }
    if (!d.ok) { throw new Error(d.error || 'Error del servidor.'); }
    return d.datos;
  }).catch(function (e) {
    clearTimeout(reloj);
    if (e && e.name === 'AbortError') {
      throw new Error('Se agoto el tiempo de espera del servidor.');
    }
    throw e;
  });
}

/* Escritura con cola: si no hay red y la accion lo permite, queda pendiente. */
function escribir(accion, extra, resumen) {
  return api(accion, extra).catch(function (err) {
    if (esFalloDeRed(err) && ENCOLABLES.indexOf(accion) >= 0 && !estado.demo) {
      estado.cola.push({
        accion: accion, extra: extra, resumen: resumen || accion,
        ts: new Date().toISOString()
      });
      guardarLS(LS.cola, estado.cola);
      pintarChip();
      var e2 = new Error('PENDIENTE');
      e2.pendiente = true;
      throw e2;
    }
    throw err;
  });
}

function sincronizar() {
  if (!estado.cola.length || estado.demo) { return Promise.resolve(0); }
  if (!navigator.onLine) { return Promise.resolve(0); }
  var enviados = 0;
  function paso() {
    if (!estado.cola.length) { return Promise.resolve(); }
    var t = estado.cola[0];
    return api(t.accion, t.extra).then(function () {
      estado.cola.shift();
      guardarLS(LS.cola, estado.cola);
      enviados++;
      return paso();
    }).catch(function (err) {
      if (esFalloDeRed(err)) { return; }        // se reintenta mas tarde
      estado.cola.shift();                       // dato rechazado: no insistir
      guardarLS(LS.cola, estado.cola);
      aviso('Un pendiente fue rechazado: ' + err.message, 'mal');
      return paso();
    });
  }
  return paso().then(function () {
    pintarChip();
    return enviados;
  });
}

/* ------------------------------------------------------------ navegacion */
var TITULOS = {
  panel: 'Panel', eventos: 'Eventos', nuevo: 'Nuevo evento',
  catalogo: 'Catálogo', ajustes: 'Ajustes', detalle: 'Ficha del evento'
};

function ir(vista) {
  estado.vista = vista;
  $$('.vista').forEach(function (s) { s.classList.remove('activa'); });
  var v = $('#v-' + vista);
  if (v) { v.classList.add('activa'); }
  $('#titulo').textContent = TITULOS[vista] || '';
  $('#btn-atras').hidden = (vista !== 'detalle');
  $$('#barra-inf button').forEach(function (b) {
    b.classList.toggle('activa', b.dataset.vista === vista);
  });
  window.scrollTo(0, 0);
}

function pintarBannerDemo() {
  var b = document.getElementById('banner-demo');
  if (!estado.demo) { if (b) { b.parentNode.removeChild(b); } return; }
  if (b) { return; }
  b = document.createElement('div');
  b.id = 'banner-demo';
  b.style.cssText = 'background:#FFF4D6;border:1px solid #F0E0B8;color:#9C6500;' +
    'border-radius:12px;padding:11px 13px;margin:0 0 12px;font-size:12.5px;' +
    'line-height:1.45';
  b.innerHTML = '<strong>MODO DEMOSTRACIÓN.</strong> Lo que ve son datos de ' +
    'ejemplo y <strong>nada de lo que escriba aquí llega a su hoja de ' +
    'cálculo</strong>. ' +
    '<button type="button" id="banner-demo-ir" style="margin-top:8px;' +
    'display:block;background:#1B4332;color:#fff;border:0;border-radius:9px;' +
    'padding:9px 14px;font-size:13px;font-weight:700;cursor:pointer">' +
    'Conectar con mi hoja</button>';
  var cont = document.getElementById('contenido');
  cont.insertBefore(b, cont.firstChild);
  document.getElementById('banner-demo-ir').addEventListener('click', function () {
    ir('ajustes');
    pintarAjustes();
  });
}

function pintarChip() {
  var c = $('#chip-con');
  if (estado.demo) { c.textContent = 'DEMO'; c.className = 'chip demo'; return; }
  if (!estado.url || !estado.token) { c.textContent = 'Sin configurar'; c.className = 'chip off'; return; }
  if (estado.cola.length) {
    c.textContent = estado.cola.length + ' pendiente' + (estado.cola.length > 1 ? 's' : '');
    c.className = 'chip pend'; return;
  }
  if (!navigator.onLine) { c.textContent = 'Sin conexión'; c.className = 'chip off'; return; }
  c.textContent = estado.cargando ? 'Actualizando…' : 'En línea';
  c.className = 'chip';
}

/* ----------------------------------------------------------------- PANEL */
function kpisDe(eventos) {
  var vivos = eventos.filter(function (e) { return e.estado !== 'Cancelado'; });
  var suma = function (a, c) { return function (t, x) { return t + num(x[c]); }; };
  var precio = vivos.reduce(suma(0, 'precio_cotizado'), 0);
  var costoC = vivos.reduce(suma(0, 'costo_cotizado'), 0);
  var cerrados = vivos.filter(function (e) {
    return ['Entregado', 'Cobrado'].indexOf(e.estado) >= 0;
  });
  var pCer = cerrados.reduce(suma(0, 'precio_cotizado'), 0);
  var cReal = cerrados.reduce(suma(0, 'costo_real'), 0);
  return {
    total: eventos.length,
    proximos: vivos.filter(function (e) {
      var d = diasDesdeHoy(e.fecha_evento);
      return d !== null && d >= 0 &&
             ['Cotizado', 'Confirmado', 'En produccion', 'Montado'].indexOf(e.estado) >= 0;
    }).length,
    precio: precio, costoC: costoC,
    margenC: precio > 0 ? (precio - costoC) / precio : null,
    margenR: pCer > 0 ? (pCer - cReal) / pCer : null,
    cerrados: cerrados.length,
    pagado: vivos.reduce(suma(0, 'pagado'), 0),
    porCobrar: vivos.reduce(suma(0, 'precio_cotizado'), 0) -
               vivos.reduce(suma(0, 'pagado'), 0),
    conSaldo: vivos.filter(function (e) { return e.alerta_saldo; }).length,
    desvios: vivos.filter(function (e) { return e.alerta_desvio; }).length,
    sinConsumos: vivos.filter(function (e) { return e.alerta_sin_consumos; }).length
  };
}

function pintarPanel() {
  var k = kpisDe(estado.eventos);
  var malMargen = (k.margenR !== null && k.margenC !== null && k.margenR < k.margenC - 0.005);
  $('#panel-kpis').innerHTML = [
    tarjetaKpi('Eventos próximos', k.proximos, 'Confirmados o en producción'),
    tarjetaKpi('Eventos registrados', k.total, 'En toda la hoja'),
    tarjetaKpi('Ventas cotizadas', dinero0(k.precio), 'Eventos no cancelados', '', true),
    tarjetaKpi('Margen cotizado', pct(k.margenC), 'Según lo presupuestado'),
    tarjetaKpi('Margen real cerrado', pct(k.margenR),
               k.cerrados + ' evento(s) entregados o cobrados',
               malMargen ? 'malo' : (k.margenR !== null ? 'bueno' : '')),
    tarjetaKpi('Eventos con desvío', k.desvios, 'Costo real sobre lo cotizado',
               k.desvios ? 'malo' : 'bueno')
  ].concat(puede('pagos') ? [
    tarjetaKpi('Cobrado', dinero0(k.pagado), 'Pagos registrados', 'bueno'),
    tarjetaKpi('Por cobrar', dinero0(k.porCobrar),
               k.conSaldo + ' evento(s) ya servidos con saldo',
               k.porCobrar > 0 ? 'malo' : 'bueno')
  ] : []).join('');

  var prox = estado.eventos.filter(function (e) {
    var d = diasDesdeHoy(e.fecha_evento);
    return e.estado !== 'Cancelado' && d !== null && d >= -1;
  }).sort(function (a, b) {
    return String(a.fecha_evento).localeCompare(String(b.fecha_evento));
  }).slice(0, 6);
  $('#panel-proximos').innerHTML = prox.length
    ? prox.map(itemEvento).join('')
    : '<p class="vacio">No hay eventos próximos.</p>';

  var av = [];
  if (!estado.url && !estado.demo) {
    av.push(linea('grave', 'Todavía no ha configurado la conexión. Vaya a Ajustes.'));
  }
  if (estado.cola.length) {
    av.push(linea('', estado.cola.length + ' cambio(s) esperan conexión para enviarse.'));
  }
  if (k.desvios) {
    av.push(linea('grave', k.desvios + ' evento(s) gastaron más de lo cotizado.'));
  }
  if (k.sinConsumos) {
    av.push(linea('', k.sinConsumos + ' evento(s) ya entregados no tienen consumos registrados: su margen real no se puede calcular.'));
  }
  if (malMargen) {
    av.push(linea('grave', 'El margen real de los eventos cerrados (' + pct(k.margenR) +
                  ') está por debajo del cotizado (' + pct(k.margenC) + ').'));
  }
  if (!av.length) { av.push(linea('bien', 'Sin avisos: el seguimiento está al día.')); }
  $('#panel-avisos').innerHTML = av.join('');

  var cat = estado.catalogo;
  $('#panel-catalogo').textContent = cat
    ? ('Catálogo en memoria: ' + (cat.recetas || []).length + ' recetas y ' +
       (cat.insumos || []).length + ' insumos.' +
       (estado.sync ? ' Última actualización: ' + estado.sync : ''))
    : 'Catálogo no cargado todavía.';
}

function tarjetaKpi(et, vl, sub, clase, ancho) {
  return '<div class="kpi ' + (clase || '') + (ancho ? ' ancho' : '') + '">' +
         '<div class="et">' + esc(et) + '</div>' +
         '<div class="vl">' + esc(vl) + '</div>' +
         '<div class="sub">' + esc(sub) + '</div></div>';
}
function linea(clase, txt) {
  return '<div class="alerta-linea ' + clase + '">' + esc(txt) + '</div>';
}

/* --------------------------------------------------------------- EVENTOS */
function itemEvento(e) {
  var d = diasDesdeHoy(e.fecha_evento);
  var cuando = d === 0 ? 'Hoy' : (d === 1 ? 'Mañana'
            : (d !== null && d > 1 ? 'En ' + d + ' días'
            : (d !== null && d < 0 ? 'Hace ' + Math.abs(d) + ' días' : '')));
  var avance = Math.round(num(e.avance) * 100);
  var cerrado = ['Entregado', 'Cobrado'].indexOf(e.estado) >= 0;
  var margen = (cerrado && num(e.precio_cotizado) > 0 && num(e.costo_real) > 0)
    ? pct(e.margen_real) : pct(e.margen_cotizado);
  var margenMalo = cerrado && num(e.costo_real) > 0 &&
                   num(e.margen_real) < num(e.margen_cotizado) - 0.005;
  return '<button class="item" data-id="' + esc(e.id) + '">' +
    '<div class="item-sup"><span class="item-num">' + esc(e.numero || '') + '</span>' +
      '<span class="etiqueta ' + claseEstado(e.estado) + '">' + esc(e.estado) + '</span>' +
      (e.alerta_desvio ? '<span class="etiqueta e-cancelado" style="background:var(--mal-cl);color:var(--mal)">desvío</span>' : '') +
    '</div>' +
    '<div class="item-tit">' + esc(e.cliente) + '</div>' +
    '<div class="item-sub">' + esc(fecha(e.fecha_evento)) +
      (cuando ? ' · ' + esc(cuando) : '') +
      (num(e.personas) ? ' · ' + num(e.personas) + ' pers.' : '') +
      (e.lugar ? ' · ' + esc(e.lugar) : '') + '</div>' +
    '<div class="item-pie">' +
      '<span class="barra"><i style="width:' + avance + '%"></i></span>' +
      '<span class="mini">' + num(e.tareas_hechas) + '/' + num(e.tareas_total) + '</span>' +
      '<span class="mini" style="font-weight:700;color:' +
        (margenMalo ? 'var(--mal)' : 'var(--verde)') + '">' + esc(margen) + '</span>' +
    '</div></button>';
}

function pintarClientes() {
  var dl = $('#lista-clientes');
  if (!dl) { return; }
  dl.innerHTML = clientes().map(function (c) {
    return '<option value="' + esc(c.nombre) + '"></option>';
  }).join('');
}

function pintarEventos() {
  pintarClientes();
  var ESTADOS = (estado.catalogo && estado.catalogo.estados) ||
    ['Cotizado', 'Confirmado', 'En produccion', 'Montado', 'Entregado', 'Cobrado', 'Cancelado'];
  $('#filtros').innerHTML = RAPIDOS.map(function (r) {
      return '<button class="pastilla' + (estado.filtro === r.k ? ' activa' : '') +
             '" data-f="' + esc(r.k) + '">' + esc(r.t) + '</button>';
    }).concat(ESTADOS.map(function (s) {
      return '<button class="pastilla' + (estado.filtro === s ? ' activa' : '') +
             '" data-f="' + esc(s) + '">' + esc(s) + '</button>';
    })).join('');

  var q = estado.buscar.toLowerCase();
  var lista = estado.eventos.filter(function (e) {
    if (!pasaFiltro(e, estado.filtro)) { return false; }
    if (!q) { return true; }
    return (String(e.cliente) + ' ' + String(e.numero) + ' ' + String(e.lugar) + ' ' +
            String(e.descripcion)).toLowerCase().indexOf(q) >= 0;
  });
  $('#lista-eventos').innerHTML = lista.length
    ? lista.map(itemEvento).join('')
    : '<p class="vacio">No hay eventos que coincidan.</p>';
}

/* -------------------------------------------------------------- CATALOGO */
function pintarCatalogo() {
  var cat = estado.catalogo;
  var cont = $('#lista-catalogo');
  if (!cat) {
    cont.innerHTML = '<p class="vacio">Catálogo no cargado. Use «Recargar catálogo» en Ajustes.</p>';
    return;
  }
  var q = ($('#buscar-cat').value || '').toLowerCase();
  var html;
  if (estado.catTab === 'recetas') {
    var r = (cat.recetas || []).filter(function (x) {
      return !q || (String(x.nombre) + ' ' + String(x.cod) + ' ' +
                    String(x.categoria)).toLowerCase().indexOf(q) >= 0;
    });
    html = r.map(function (x) {
      var n = (cat.detalle || []).filter(function (y) {
        return y.cod_receta === x.cod;
      }).length;
      return '<button class="reng" data-receta="' + esc(x.cod) + '" ' +
        'style="text-align:left;cursor:pointer;width:100%">' +
        '<div class="cuerpo">' +
        '<div class="t">' + esc(x.nombre) + '</div>' +
        '<div class="s">' + esc(x.cod) + ' · ' + esc(x.categoria) +
          ' · rinde ' + num(x.rendimiento_base) + ' ' + esc(x.unidad_rendimiento) +
          ' · ' + n + ' insumo(s) · costo ' + dinero(x.costo_unitario) +
          '</div></div>' +
        '<div class="m">' + dinero(x.precio_sugerido) + '</div>' +
        '<span class="x" style="color:var(--suave)">&#8250;</span></button>';
    }).join('');
    if (r.length) {
      html = '<p class="nota" style="margin-bottom:4px">A la derecha, el precio de venta sugerido por ' +
             'unidad de rendimiento, con el margen objetivo ya aplicado.</p>' + html;
    }
  } else {
    var i = (cat.insumos || []).filter(function (x) {
      return !q || (String(x.nombre) + ' ' + String(x.cod) + ' ' +
                    String(x.categoria)).toLowerCase().indexOf(q) >= 0;
    });
    html = i.map(function (x) {
      return '<button class="reng" data-insumo="' + esc(x.cod) + '" ' +
        'style="text-align:left;cursor:pointer;width:100%">' +
        '<div class="cuerpo">' +
        '<div class="t">' + esc(x.nombre) + '</div>' +
        '<div class="s">' + esc(x.cod) + ' · ' + esc(x.categoria) +
          ' · compra ' + dinero(x.costo_vigente) + ' / ' + esc(x.unidad) +
          ' · merma ' + pct(x.merma) + '</div></div>' +
        '<div class="m">' + dinero(x.costo_neto) + '</div>' +
        '<span class="x" style="color:var(--suave)">&#8250;</span></button>';
    }).join('');
    if (i.length) {
      html = '<p class="nota" style="margin-bottom:4px">A la derecha, el costo neto aprovechable: ' +
             'lo que de verdad cuesta cada unidad útil después de la merma.</p>' + html;
    }
  }
  cont.innerHTML = html || '<p class="vacio">Sin resultados.</p>';
}

/* --------------------------------------------------------------- DETALLE */
function abrirDetalle(id) {
  ir('detalle');
  $('#detalle-cab').innerHTML = '<p class="vacio">Cargando la ficha…</p>';
  $('#detalle-finanzas').innerHTML = '';
  $('#detalle-cuerpo').innerHTML = '';
  estado.cargando = true; pintarChip();
  api('eventos.obtener', { id: id }).then(function (d) {
    estado.detalle = d;
    estado.tab = 'checklist';
    pintarDetalle();
  }).catch(function (err) {
    $('#detalle-cab').innerHTML = '<p class="vacio">No se pudo abrir la ficha.<br>' +
                                  esc(err.message) + '</p>';
  }).then(function () { estado.cargando = false; pintarChip(); });
}

function pintarDetalle() {
  var d = estado.detalle;
  if (!d) { return; }
  var e = d.evento;
  var ESTADOS = (estado.catalogo && estado.catalogo.estados) ||
    ['Cotizado', 'Confirmado', 'En produccion', 'Montado', 'Entregado', 'Cobrado', 'Cancelado'];

  $('#detalle-cab').innerHTML = '<div class="cab-evento">' +
    '<div class="num">' + esc(e.numero || '') + ' · ' + esc(e.tipo || '') + '</div>' +
    '<h2>' + esc(e.cliente) + '</h2>' +
    '<div class="meta">' + esc(fecha(e.fecha_evento)) +
      (e.hora ? ' · ' + esc(e.hora) : '') +
      (num(e.personas) ? ' · ' + num(e.personas) + ' personas' : '') +
      (e.lugar ? '<br>' + esc(e.lugar) : '') +
      (e.contacto ? '<br>' + esc(e.contacto) : '') +
      (e.descripcion ? '<br>' + esc(e.descripcion) : '') + '</div>' +
    '<select id="sel-estado">' + ESTADOS.map(function (s) {
      return '<option value="' + esc(s) + '"' + (s === e.estado ? ' selected' : '') +
             '>' + esc(s) + '</option>';
    }).join('') + '</select>' +
    '<div style="display:flex;gap:8px;margin-top:9px">' +
      '<button type="button" id="btn-editar-evento" class="btn-chico" ' +
        'style="flex:1;background:rgba(255,255,255,.17);color:#fff;border:0">' +
        'Editar datos</button>' +
      '<button type="button" id="btn-resumen" class="btn-chico" ' +
        'style="flex:1;background:rgba(255,255,255,.17);color:#fff;border:0">' +
        'Resumen para el cliente</button>' +
    '</div></div>';

  var cR = num(e.costo_real), cC = num(e.costo_cotizado), p = num(e.precio_cotizado);
  var cerrado = ['Entregado', 'Cobrado'].indexOf(e.estado) >= 0;
  var desvioMalo = cC > 0 && cR > cC;
  var margenMalo = cerrado && cR > 0 && p > 0 &&
                   num(e.margen_real) < num(e.margen_cotizado) - 0.005;
  /* Mientras el evento no esté cerrado, el costo real está incompleto por
     definición: se muestra como provisional para no leerlo como resultado. */
  var provisional = !cerrado;
  $('#detalle-finanzas').innerHTML = '<div class="finanzas">' +
    fin('Precio cotizado', dinero0(p)) +
    fin('Costo cotizado', dinero0(cC)) +
    fin('Costo real registrado', cR ? dinero0(cR) : '—',
        desvioMalo ? 'malo' : (cR && cerrado ? 'bueno' : '')) +
    fin(provisional ? 'Falta por gastar' : 'Desvío',
        cC > 0
          ? (provisional
              ? dinero0(Math.max(cC - cR, 0)) + ' del presupuesto'
              : (cR > cC ? '+' : '') + dinero0(cR - cC) + ' (' + pct(e.desvio_pct) + ')')
          : '—',
        desvioMalo ? 'malo' : '') +
    fin('Margen cotizado', pct(e.margen_cotizado)) +
    fin(provisional ? 'Margen provisional' : 'Margen real',
        cR ? pct(e.margen_real) : '—',
        margenMalo ? 'malo' : (cR && cerrado ? 'bueno' : '')) +
    (puede('pagos')
      ? fin('Cobrado', num(e.pagado) ? dinero0(e.pagado) : '\u2014',
            num(e.pagado) >= p && p > 0 ? 'bueno' : '') +
        fin('Saldo pendiente', p > 0 ? dinero0(num(e.saldo)) : '\u2014',
            num(e.saldo) > 0.01 && p > 0 ? 'malo' : 'bueno')
      : '') +
    fin('Avance del checklist', num(e.tareas_hechas) + ' de ' + num(e.tareas_total) +
        ' (' + Math.round(num(e.avance) * 100) + '%)', '', true) +
    '</div>' +
    (e.alerta_saldo
      ? linea('grave', 'El evento esta ' + e.estado.toLowerCase() + ' y todavia ' +
              'queda un saldo de ' + dinero0(num(e.saldo)) + ' por cobrar.')
      : '') +
    (provisional && cR > 0
      ? linea('', 'Margen provisional: solo cuenta los ' + num(e.consumos_registrados) +
              ' consumo(s) ya registrados. Será el margen real cuando el evento ' +
              'pase a Entregado o Cobrado con todos sus gastos cargados.')
      : '') +
    (e.alerta_sin_consumos
      ? linea('grave', 'Este evento está ' + e.estado.toLowerCase() +
              ' pero no tiene ningún consumo registrado: su margen real no se puede calcular.')
      : '') +
    (desvioMalo
      ? linea('grave', 'El costo real ya supera lo cotizado en ' + dinero0(cR - cC) + '.')
      : '');

  var pest = [['checklist', 'Checklist'], ['consumos', 'Consumos'],
              ['cotizado', 'Cotizado']];
  if (puede('pagos')) { pest.push(['pagos', 'Pagos']); }
  var hay = false;
  pest.forEach(function (x) { if (x[0] === estado.tab) { hay = true; } });
  if (!hay) { estado.tab = 'checklist'; }
  $('#detalle-pestanas').innerHTML = pest.map(function (x) {
    return '<button class="pastilla' + (estado.tab === x[0] ? ' activa' : '') +
           '" data-tab="' + x[0] + '">' + x[1] + '</button>';
  }).join('');
  pintarPestana();
}

function fin(et, vl, clase, ancho) {
  return '<div class="fin ' + (clase || '') + (ancho ? ' ancho' : '') + '">' +
         '<div class="et">' + esc(et) + '</div>' +
         '<div class="vl">' + esc(vl) + '</div></div>';
}

function pintarPestana() {
  var d = estado.detalle, cuerpo = $('#detalle-cuerpo');
  if (!d) { return; }

  if (estado.tab === 'checklist') {
    var t = d.checklist || [];
    cuerpo.innerHTML = '<div class="lista">' +
      (t.length ? t.map(function (x) {
        var ok = String(x.hecho).toUpperCase() === 'SI';
        return '<label class="tarea' + (ok ? ' lista-ok' : '') + '">' +
          '<input type="checkbox" data-tarea="' + esc(x.id) + '"' + (ok ? ' checked' : '') + '>' +
          '<span class="tx">' + esc(x.tarea) +
          (ok && x.hecho_por ? '<span class="quien">' + esc(x.hecho_por) + ' · ' +
             esc(String(x.hecho_en || '').replace('T', ' ')) + '</span>' : '') +
          '</span></label>';
      }).join('') : '<p class="vacio">Sin tareas. Agregue la primera.</p>') +
      '</div><button class="btn-secundario" id="btn-nueva-tarea">Agregar tarea</button>';

  } else if (estado.tab === 'consumos') {
    var c = d.consumos || [];
    var total = c.reduce(function (a, x) { return a + num(x.total); }, 0);
    cuerpo.innerHTML =
      '<button class="btn-primario" id="btn-nuevo-consumo" style="margin-top:0">Registrar consumo</button>' +
      (c.length ? '<div class="total-linea" style="margin:11px 0"><span>Costo real acumulado</span>' +
          '<span>' + dinero(total) + '</span></div>' : '') +
      '<div class="lista">' + (c.length ? c.map(function (x) {
        return '<div class="reng"><div class="cuerpo">' +
          '<div class="t">' + esc(x.descripcion || x.cod) + '</div>' +
          '<div class="s">' + esc(x.tipo) +
            (num(x.cantidad) ? ' · ' + num(x.cantidad) + ' ' + esc(x.unidad || '') +
              ' × ' + dinero(x.costo_unitario) : '') +
            (x.registrado_por ? ' · ' + esc(x.registrado_por) : '') + '</div></div>' +
          '<div class="m">' + dinero(x.total) + '</div>' +
          '<button class="x" data-borrar-consumo="' + esc(x.id) + '" aria-label="Borrar">&#10005;</button>' +
          '</div>';
      }).join('') : '<p class="vacio">Todavía no hay consumos. Sin ellos no se puede ' +
                    'calcular el margen real de este evento.</p>') + '</div>';

  } else if (estado.tab === 'cotizado') {
    var l = d.lineas || [];
    var t2 = l.reduce(function (a, x) { return a + num(x.total); }, 0);
    cuerpo.innerHTML =
      (puede('lineas')
        ? '<button class="btn-primario" id="btn-nueva-linea" style="margin-top:0">' +
          'Agregar linea a la cotizacion</button>'
        : '') +
      '<p class="nota" style="margin:9px 0">Lo que se le cotizo al cliente. ' +
      'Estas lineas son las que aparecen en el resumen que le envia.</p>' +
      '<div class="lista">' + (l.length ? l.map(function (x) {
        return '<div class="reng"><div class="cuerpo">' +
          '<div class="t">' + esc(x.descripcion) + '</div>' +
          '<div class="s">' + num(x.cantidad) + ' ' + esc(x.unidad || '') +
            ' x ' + dinero(x.precio_unitario) +
            (x.cod_receta ? ' - ' + esc(x.cod_receta) : '') + '</div></div>' +
          '<div class="m">' + dinero(x.total) + '</div>' +
          (puede('lineas')
            ? '<button class="x" data-borrar-linea="' + esc(x.id) +
              '" aria-label="Borrar">&#10005;</button>' : '') +
          '</div>';
      }).join('') : '<p class="vacio">Esta cotizacion no tiene lineas de detalle.</p>') +
      '</div>' + (l.length ? '<div class="total-linea" style="margin-top:11px">' +
        '<span>Total de las lineas</span><span>' + dinero(t2) + '</span></div>' +
        (Math.abs(t2 - num(d.evento.precio_cotizado)) > 0.5
          ? linea('', 'Las lineas suman ' + dinero0(t2) + ' y el precio cotizado ' +
                  'del evento es ' + dinero0(num(d.evento.precio_cotizado)) +
                  '. Revise cual de los dos esta desactualizado.')
          : '') : '');

  } else if (estado.tab === 'pagos') {
    var pg = d.pagos || [];
    var pagado = pg.reduce(function (a, x) { return a + num(x.monto); }, 0);
    var precio = num(d.evento.precio_cotizado);
    var saldo = precio - pagado;
    cuerpo.innerHTML =
      '<button class="btn-primario" id="btn-nuevo-pago" style="margin-top:0">' +
      'Registrar un pago</button>' +
      '<div class="finanzas" style="margin:11px 0">' +
        fin('Precio cotizado', dinero0(precio)) +
        fin('Cobrado', dinero0(pagado), pagado >= precio && precio > 0 ? 'bueno' : '') +
        fin('Saldo pendiente', dinero0(saldo),
            saldo > 0.01 ? 'malo' : 'bueno', true) +
      '</div>' +
      (precio > 0
        ? '<div style="display:flex;align-items:center;gap:9px;margin-bottom:11px">' +
          '<span class="barra"><i style="width:' +
          Math.min(100, Math.round(pagado / precio * 100)) + '%"></i></span>' +
          '<span class="mini">' + Math.round(pagado / precio * 100) +
          '% cobrado</span></div>'
        : '') +
      '<div class="lista">' + (pg.length ? pg.map(function (x) {
        return '<div class="reng"><div class="cuerpo">' +
          '<div class="t">' + dinero(x.monto) + ' - ' + esc(x.metodo) + '</div>' +
          '<div class="s">' + esc(fecha(x.fecha)) +
            (x.nota ? ' - ' + esc(x.nota) : '') +
            (x.registrado_por ? ' - ' + esc(x.registrado_por) : '') + '</div></div>' +
          '<button class="x" data-borrar-pago="' + esc(x.id) +
          '" aria-label="Borrar">&#10005;</button></div>';
      }).join('') : '<p class="vacio">Sin pagos registrados todavia.</p>') + '</div>';
  }
}

/* ----------------------------------------------------------- hoja inferior */
function abrirHoja(titulo, html) {
  $('#hoja-titulo').textContent = titulo;
  $('#hoja-cuerpo').innerHTML = html;
  $('#hoja').classList.remove('oculta');
  $('#velo').classList.remove('oculto');
}
function cerrarHoja() {
  $('#hoja').classList.add('oculta');
  $('#velo').classList.add('oculto');
}

function hojaConsumo() {
  var ins = (estado.catalogo && estado.catalogo.insumos) || [];
  var tipos = (estado.catalogo && estado.catalogo.tipos_consumo) ||
    ['Insumo', 'Mano de obra', 'Transporte', 'Empaques', 'Alquiler', 'Otro'];
  abrirHoja('Registrar consumo real',
    '<form id="form-consumo">' +
    '<label>Tipo de costo<select name="tipo">' +
      tipos.map(function (t) { return '<option>' + esc(t) + '</option>'; }).join('') +
    '</select></label>' +
    '<label>Tomar del catálogo<select name="cod"><option value="">— escribir a mano —</option>' +
      ins.map(function (x) {
        return '<option value="' + esc(x.cod) + '">' + esc(x.nombre) + ' (' +
               dinero(x.costo_neto) + '/' + esc(x.unidad) + ')</option>';
      }).join('') + '</select></label>' +
    '<label>Descripción<input name="descripcion" autocomplete="off" placeholder="Qué se compró o se pagó"></label>' +
    '<div class="fila-2">' +
      '<label>Cantidad<input name="cantidad" type="number" step="any" min="0" inputmode="decimal" value="1"></label>' +
      '<label>Unidad<input name="unidad" autocomplete="off" placeholder="Libra, hora…"></label>' +
    '</div>' +
    '<label>Costo unitario<input name="costo_unitario" type="number" step="any" min="0" inputmode="decimal" placeholder="0.00"></label>' +
    '<p class="margen-previo" id="consumo-total">Total: RD$0.00</p>' +
    '<button type="submit" class="btn-primario">Guardar consumo</button></form>');

  var f = $('#form-consumo');
  function recalc() {
    $('#consumo-total').textContent = 'Total: ' +
      dinero(num(f.cantidad.value) * num(f.costo_unitario.value));
  }
  f.cantidad.addEventListener('input', recalc);
  f.costo_unitario.addEventListener('input', recalc);
  f.cod.addEventListener('change', function () {
    var x = ins.filter(function (y) { return y.cod === f.cod.value; })[0];
    if (x) {
      f.descripcion.value = x.nombre;
      f.unidad.value = x.unidad || '';
      f.costo_unitario.value = x.costo_neto;
      if (f.tipo.value === 'Insumo' || true) {
        var hay = Array.prototype.some.call(f.tipo.options, function (o) { return o.value === 'Insumo'; });
        if (hay) { f.tipo.value = 'Insumo'; }
      }
      recalc();
    }
  });
  f.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var cantidad = num(f.cantidad.value), cu = num(f.costo_unitario.value);
    if (!f.descripcion.value.trim() && !f.cod.value) {
      aviso('Escriba una descripción o elija un insumo.', 'mal'); return;
    }
    if (cantidad * cu <= 0) { aviso('El total no puede ser cero.', 'mal'); return; }
    var consumo = {
      evento_id: estado.detalle.evento.id, tipo: f.tipo.value, cod: f.cod.value,
      descripcion: f.descripcion.value.trim() || f.cod.value,
      cantidad: cantidad, unidad: f.unidad.value.trim(),
      costo_unitario: cu, total: cantidad * cu
    };
    var btn = $('button[type=submit]', f);
    btn.disabled = true; btn.textContent = 'Guardando…';
    escribir('consumos.crear', { consumo: consumo }, 'Consumo: ' + consumo.descripcion)
      .then(function () {
        cerrarHoja();
        aviso('Consumo registrado.', 'bien');
        return refrescarDetalle();
      })
      .catch(function (err) {
        if (err.pendiente) {
          cerrarHoja();
          aviso('Sin conexión: el consumo quedó pendiente de envío.');
          /* reflejo local para que la ficha no se vea vacia */
          estado.detalle.consumos.unshift(Object.assign({
            id: 'local-' + Date.now(), registrado_por: estado.usuario, registrado_en: ''
          }, consumo));
          recalcularLocal();
          pintarDetalle();
          return;
        }
        btn.disabled = false; btn.textContent = 'Guardar consumo';
        aviso(err.message, 'mal');
      });
  });
}

function hojaTarea() {
  abrirHoja('Agregar tarea al checklist',
    '<form id="form-tarea"><label>Tarea' +
    '<input name="tarea" autocomplete="off" placeholder="Qué hay que hacer" required></label>' +
    '<button type="submit" class="btn-primario">Agregar</button></form>');
  $('#form-tarea').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var txt = ev.target.tarea.value.trim();
    if (!txt) { return; }
    escribir('checklist.crear',
      { tarea: { evento_id: estado.detalle.evento.id, tarea: txt } }, 'Tarea: ' + txt)
      .then(function () { cerrarHoja(); aviso('Tarea agregada.', 'bien'); return refrescarDetalle(); })
      .catch(function (err) {
        cerrarHoja();
        aviso(err.pendiente ? 'Sin conexión: la tarea quedó pendiente.' : err.message,
              err.pendiente ? '' : 'mal');
      });
  });
}

/* ================= FICHAS DEL CATALOGO ================= */

function _rec(cod) {
  return ((estado.catalogo && estado.catalogo.recetas) || [])
    .filter(function (x) { return x.cod === cod; })[0];
}
function _ins(cod) {
  return ((estado.catalogo && estado.catalogo.insumos) || [])
    .filter(function (x) { return x.cod === cod; })[0];
}
function _lineasDe(cod) {
  return ((estado.catalogo && estado.catalogo.detalle) || [])
    .filter(function (x) { return x.cod_receta === cod; });
}

/* Tras cualquier cambio el servidor rehace los costos: hay que recargar. */
function trasCambioCatalogo(msg, volverA) {
  return api('catalogo', {}).then(function (d) {
    estado.catalogo = d;
    guardarLS(LS.cat, d);
    pintarCatalogo();
    aviso(msg, 'bien');
    if (volverA) { volverA(); } else { cerrarHoja(); }
  }).catch(function (err) { aviso(err.message, 'mal'); });
}

function _guardando(form, texto) {
  var b = $('button[type=submit]', form);
  if (b) { b.disabled = true; b.textContent = texto || 'Guardando…'; }
}

/* ---------- ficha de una receta: desglose y modificacion ---------- */
function hojaReceta(cod) {
  var r = _rec(cod);
  if (!r) { return; }
  var ls = _lineasDe(cod);
  var total = ls.reduce(function (a, x) { return a + num(x.costo_linea); }, 0);
  var editable = puede('catalogo_edit');

  abrirHoja(r.nombre,
    '<div class="finanzas" style="margin-bottom:11px">' +
      fin('Rendimiento', num(r.rendimiento_base) + ' ' + esc(r.unidad_rendimiento)) +
      fin('Categoria', esc(r.categoria)) +
      fin('Costo de la receta', dinero(total)) +
      fin('Costo unitario', dinero(r.costo_unitario) + ' / ' +
          esc(String(r.unidad_rendimiento).toLowerCase())) +
      fin('Precio de venta sugerido', dinero(r.precio_sugerido), 'bueno', true) +
    '</div>' +
    (editable
      ? '<div class="fila-2" style="margin-bottom:11px">' +
        '<button type="button" class="btn-secundario" id="rec-editar" ' +
        'style="margin:0">Modificar la ficha</button>' +
        '<button type="button" class="btn-primario" id="rec-add" ' +
        'style="margin:0">Agregar insumo</button></div>'
      : '') +
    '<p class="nota" style="margin:0 0 7px">Desglose para ' +
      num(r.rendimiento_base) + ' ' + esc(r.unidad_rendimiento) +
      '. Las cantidades son netas; el costo ya incluye la merma.</p>' +
    '<div class="lista">' + (ls.length ? ls.map(function (x) {
      return '<div class="reng">' +
        '<div class="cuerpo"><div class="t">' + esc(x.nombre_insumo || x.cod_insumo) +
        '</div><div class="s">' + num(x.cantidad) + ' ' + esc(x.unidad) +
        ' × ' + dinero(x.costo_neto) + ' · merma ' + pct(x.merma) + '</div></div>' +
        '<div class="m">' + dinero(x.costo_linea) + '</div>' +
        (editable
          ? '<button class="x" data-rec-linea="' + esc(x.cod_insumo) +
            '" aria-label="Modificar" style="color:var(--verde)">&#9998;</button>' +
            '<button class="x" data-rec-quitar="' + esc(x.cod_insumo) +
            '" aria-label="Quitar">&#10005;</button>'
          : '') + '</div>';
    }).join('') : '<p class="vacio">Esta receta no tiene insumos registrados.</p>') +
    '</div>' +
    '<div class="total-linea" style="margin-top:11px">' +
      '<span>Costo total de la receta</span><span>' + dinero(total) + '</span></div>');

  var cuerpo = $('#hoja-cuerpo');
  if (editable) {
    $('#rec-editar').addEventListener('click', function () { hojaRecetaEditar(cod); });
    $('#rec-add').addEventListener('click', function () { hojaRecetaLinea(cod, null); });
  }
  cuerpo.addEventListener('click', function (ev) {
    var e1 = ev.target.closest('[data-rec-linea]');
    if (e1) { hojaRecetaLinea(cod, e1.dataset.recLinea); return; }
    var e2 = ev.target.closest('[data-rec-quitar]');
    if (!e2) { return; }
    var ci = e2.dataset.recQuitar;
    var l = ls.filter(function (x) { return x.cod_insumo === ci; })[0];
    if (!confirm('¿Quitar «' + (l ? l.nombre_insumo : ci) + '» de esta receta?\n\n' +
                 'El costo de la receta y su precio sugerido se recalculan.')) { return; }
    api('recetas.linea.borrar', { cod_receta: cod, cod_insumo: ci })
      .then(function () {
        return trasCambioCatalogo('Insumo quitado de la receta.',
                                  function () { hojaReceta(cod); });
      })
      .catch(function (err) { aviso(err.message, 'mal'); });
  });
}

/* ---------- modificar la cabecera de la receta ---------- */
function hojaRecetaEditar(cod) {
  var r = _rec(cod);
  var unidades = (estado.catalogo && estado.catalogo.config &&
                  []) || ['Porciones', 'Unidades', 'Bandejas', 'Personas',
                          'Vasos', 'Tazas', 'Litros'];
  abrirHoja('Modificar ' + r.cod,
    '<form id="form-rec">' +
    '<label>Nombre<input name="nombre" value="' + esc(r.nombre) + '"></label>' +
    '<label>Categoria de servicio<select name="categoria">' +
      ['PICADERA', 'BUFFET', 'BASE'].map(function (c) {
        return '<option' + (c === r.categoria ? ' selected' : '') + '>' + c +
               '</option>';
      }).join('') + '</select></label>' +
    '<div class="fila-2">' +
      '<label>Rendimiento base<input name="rendimiento_base" type="number" ' +
        'step="any" min="0" inputmode="decimal" value="' +
        num(r.rendimiento_base) + '"></label>' +
      '<label>Unidad<select name="unidad_rendimiento">' +
        unidades.map(function (u) {
          return '<option' + (u === r.unidad_rendimiento ? ' selected' : '') +
                 '>' + u + '</option>';
        }).join('') + '</select></label>' +
    '</div>' +
    '<label>Unidades por bandeja<input name="unidades_por_bandeja" ' +
      'type="number" step="any" min="0" inputmode="decimal" value="' +
      num(r.unidades_por_bandeja) + '"></label>' +
    '<p class="nota">Al cambiar el rendimiento, el costo por porcion y el ' +
      'precio sugerido se recalculan solos.</p>' +
    '<button type="submit" class="btn-primario">Guardar</button>' +
    '<button type="button" class="btn-secundario" id="rec-volver">Volver al desglose</button>' +
    '</form>');
  $('#rec-volver').addEventListener('click', function () { hojaReceta(cod); });
  $('#form-rec').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var fd = new FormData(ev.target), c = {};
    fd.forEach(function (v, k) { c[k] = typeof v === 'string' ? v.trim() : v; });
    if (!c.nombre) { aviso('El nombre no puede quedar vacio.', 'mal'); return; }
    if (num(c.rendimiento_base) <= 0) {
      aviso('El rendimiento debe ser mayor que cero.', 'mal'); return;
    }
    _guardando(ev.target);
    api('recetas.actualizar', { cod: cod, cambios: c })
      .then(function () {
        return trasCambioCatalogo('Receta modificada.',
                                  function () { hojaReceta(cod); });
      })
      .catch(function (err) { aviso(err.message, 'mal'); hojaReceta(cod); });
  });
}

/* ---------- agregar o cambiar un insumo de la receta ---------- */
function hojaRecetaLinea(cod, codInsumo) {
  var ins = (estado.catalogo && estado.catalogo.insumos) || [];
  var actual = codInsumo
    ? _lineasDe(cod).filter(function (x) { return x.cod_insumo === codInsumo; })[0]
    : null;
  abrirHoja(actual ? 'Cambiar cantidad' : 'Agregar insumo a la receta',
    '<form id="form-rl">' +
    (actual
      ? '<p class="nota" style="margin-top:0"><strong>' +
        esc(actual.nombre_insumo) + '</strong> · ' + dinero(actual.costo_neto) +
        ' por ' + esc(actual.unidad) + '</p>'
      : '<label>Insumo<select name="cod_insumo">' +
        '<option value="">— elija un insumo —</option>' +
        ins.map(function (x) {
          return '<option value="' + esc(x.cod) + '">' + esc(x.nombre) + ' (' +
                 dinero(x.costo_neto) + ' / ' + esc(x.unidad) + ')</option>';
        }).join('') + '</select></label>') +
    '<label>Cantidad neta para toda la receta' +
      '<input name="cantidad" type="number" step="any" min="0" ' +
      'inputmode="decimal" value="' + (actual ? num(actual.cantidad) : '') +
      '"></label>' +
    '<p class="margen-previo" id="rl-costo">Costo de la linea: —</p>' +
    '<button type="submit" class="btn-primario">Guardar</button>' +
    '<button type="button" class="btn-secundario" id="rl-volver">Volver al desglose</button>' +
    '</form>');
  var f = $('#form-rl');
  function recalc() {
    var neto = actual ? num(actual.costo_neto)
      : (_ins(f.cod_insumo ? f.cod_insumo.value : '') || {}).costo_neto || 0;
    $('#rl-costo').textContent = 'Costo de la linea: ' +
      dinero(num(f.cantidad.value) * num(neto));
  }
  f.cantidad.addEventListener('input', recalc);
  if (f.cod_insumo) { f.cod_insumo.addEventListener('change', recalc); }
  recalc();
  $('#rl-volver').addEventListener('click', function () { hojaReceta(cod); });
  f.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var ci = actual ? actual.cod_insumo : f.cod_insumo.value;
    if (!ci) { aviso('Elija un insumo.', 'mal'); return; }
    if (num(f.cantidad.value) <= 0) {
      aviso('La cantidad debe ser mayor que cero.', 'mal'); return;
    }
    _guardando(ev.target);
    api('recetas.linea.guardar',
        { cod_receta: cod, cod_insumo: ci, cantidad: num(f.cantidad.value) })
      .then(function () {
        return trasCambioCatalogo('Receta actualizada.',
                                  function () { hojaReceta(cod); });
      })
      .catch(function (err) { aviso(err.message, 'mal'); hojaReceta(cod); });
  });
}

/* ---------- ficha de un insumo ---------- */
function hojaInsumo(cod) {
  var x = _ins(cod);
  if (!x) { return; }
  var usos = ((estado.catalogo && estado.catalogo.detalle) || [])
    .filter(function (d) { return d.cod_insumo === cod; });
  var editable = puede('catalogo_edit');
  abrirHoja(x.nombre,
    '<div class="finanzas" style="margin-bottom:11px">' +
      fin('Codigo', esc(x.cod)) +
      fin('Categoria', esc(x.categoria)) +
      fin('Precio de compra', dinero(x.costo_vigente) + ' / ' + esc(x.unidad)) +
      fin('Merma', pct(x.merma)) +
      fin('Costo neto aprovechable', dinero(x.costo_neto), 'bueno', true) +
    '</div>' +
    '<p class="nota" style="margin:0 0 9px">' +
      (x.proveedor ? 'Proveedor: ' + esc(x.proveedor) + '. ' : '') +
      'Se usa en <strong>' + usos.length + '</strong> receta(s).' +
      (usos.length ? ' Al cambiar su precio, todas se recalculan.' : '') + '</p>' +
    (usos.length
      ? '<div class="lista" style="margin-bottom:11px">' + usos.map(function (u) {
          var r = _rec(u.cod_receta) || {};
          return '<div class="reng"><div class="cuerpo">' +
            '<div class="t">' + esc(r.nombre || u.cod_receta) + '</div>' +
            '<div class="s">' + num(u.cantidad) + ' ' + esc(u.unidad) +
            '</div></div><div class="m">' + dinero(u.costo_linea) + '</div></div>';
        }).join('') + '</div>'
      : '') +
    (editable
      ? '<button type="button" class="btn-primario" id="ins-editar">' +
        'Modificar este insumo</button>' +
        '<button type="button" class="btn-peligro" id="ins-borrar">Borrar insumo</button>'
      : ''));
  if (!editable) { return; }
  $('#ins-editar').addEventListener('click', function () { hojaInsumoEditar(cod); });
  $('#ins-borrar').addEventListener('click', function () {
    var aviso1 = usos.length
      ? 'Este insumo se usa en ' + usos.length + ' receta(s). Si lo borra, se ' +
        'quita tambien de ellas y sus costos bajan.\n\n'
      : '';
    if (!confirm(aviso1 + '¿Borrar «' + x.nombre + '» del catalogo?')) { return; }
    api('insumos.borrar', { cod: cod, forzar: usos.length > 0 })
      .then(function () { return trasCambioCatalogo('Insumo borrado.'); })
      .catch(function (err) { aviso(err.message, 'mal'); });
  });
}

/* ---------- crear o modificar un insumo ---------- */
function hojaInsumoEditar(cod) {
  var x = cod ? _ins(cod) : null;
  var cats = (estado.catalogo && estado.catalogo.insumos || [])
    .map(function (i) { return i.categoria; });
  var unicas = [];
  cats.concat(['PROTEINAS', 'LACTEOS', 'VEGETALES', 'VIVERES',
               'HARINAS Y SECOS', 'CONDIMENTOS', 'BEBIDAS', 'EMPAQUES',
               'DESECHABLES', 'OTROS']).forEach(function (c) {
    if (c && unicas.indexOf(c) < 0) { unicas.push(c); }
  });
  abrirHoja(x ? 'Modificar ' + x.cod : 'Insumo nuevo',
    '<form id="form-ins">' +
    (x ? '' : '<label>Codigo<input name="cod" autocomplete="off" ' +
         'placeholder="ING-100"></label>') +
    '<label>Nombre<input name="nombre" autocomplete="off" value="' +
      esc(x ? x.nombre : '') + '"></label>' +
    '<label>Categoria<select name="categoria">' +
      unicas.map(function (c) {
        return '<option' + (x && c === x.categoria ? ' selected' : '') + '>' +
               esc(c) + '</option>';
      }).join('') + '</select></label>' +
    '<div class="fila-2">' +
      '<label>Precio de compra<input name="costo_vigente" type="number" ' +
        'step="any" min="0" inputmode="decimal" value="' +
        (x ? num(x.costo_vigente) : '') + '"></label>' +
      '<label>Unidad<input name="unidad" autocomplete="off" value="' +
        esc(x ? x.unidad : '') + '" placeholder="Libra"></label>' +
    '</div>' +
    '<label>Merma (0.15 = 15%)<input name="merma" type="number" step="any" ' +
      'min="0" max="0.95" inputmode="decimal" value="' +
      (x ? num(x.merma) : '0') + '"></label>' +
    '<label>Proveedor<input name="proveedor" autocomplete="off" value="' +
      esc(x ? x.proveedor : '') + '"></label>' +
    '<p class="margen-previo" id="ins-neto">Costo neto: —</p>' +
    '<button type="submit" class="btn-primario">Guardar</button>' +
    (x ? '<button type="button" class="btn-secundario" id="ins-volver">Volver</button>'
       : '') + '</form>');
  var f = $('#form-ins');
  function recalc() {
    var m = Math.min(Math.max(num(f.merma.value), 0), 0.95);
    var n = num(f.costo_vigente.value) / (1 - m);
    $('#ins-neto').textContent = 'Costo neto aprovechable: ' + dinero(n) +
      (f.unidad.value ? ' por ' + f.unidad.value : '');
  }
  ['costo_vigente', 'merma', 'unidad'].forEach(function (k) {
    f[k].addEventListener('input', recalc);
  });
  recalc();
  if (x) { $('#ins-volver').addEventListener('click', function () { hojaInsumo(cod); }); }
  f.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var fd = new FormData(ev.target), d = {};
    fd.forEach(function (v, k) { d[k] = typeof v === 'string' ? v.trim() : v; });
    if (!d.nombre) { aviso('Escriba el nombre.', 'mal'); return; }
    if (!x && !d.cod) { aviso('Escriba un codigo para el insumo.', 'mal'); return; }
    d.costo_vigente = num(d.costo_vigente);
    d.merma = num(d.merma);
    _guardando(ev.target);
    var pr = x
      ? api('insumos.actualizar', { cod: cod, cambios: d })
      : api('insumos.crear', { insumo: d });
    pr.then(function () {
      return trasCambioCatalogo(x ? 'Insumo modificado.' : 'Insumo agregado.',
                                x ? function () { hojaInsumo(cod); } : null);
    }).catch(function (err) {
      aviso(err.message, 'mal');
      var b = $('button[type=submit]', f);
      if (b) { b.disabled = false; b.textContent = 'Guardar'; }
    });
  });
}

/* ---------- editar los datos del evento ---------- */
function hojaEditarEvento() {
  var e = estado.detalle.evento;
  var campo = function (n, et, tipo, val, extra) {
    return '<label>' + et + '<input name="' + n + '" type="' + tipo + '" ' +
      (extra || '') + ' value="' + esc(val === undefined || val === null ? '' : val) +
      '"></label>';
  };
  abrirHoja('Editar datos del evento',
    '<form id="form-editar">' +
    campo('cliente', 'Cliente', 'text', e.cliente) +
    campo('contacto', 'Teléfono / contacto', 'tel', e.contacto) +
    '<label>Tipo de servicio<select name="tipo">' +
      ['PICADERA', 'BUFFET', 'MIXTO'].map(function (t) {
        return '<option' + (t === e.tipo ? ' selected' : '') + '>' + t + '</option>';
      }).join('') + '</select></label>' +
    '<div class="fila-2">' +
      campo('fecha_evento', 'Fecha', 'date', String(e.fecha_evento || '').substring(0, 10)) +
      campo('hora', 'Hora', 'text', e.hora) +
    '</div>' +
    campo('lugar', 'Lugar', 'text', e.lugar) +
    campo('personas', 'Personas / unidades', 'number', num(e.personas),
          'min="0" step="any" inputmode="numeric"') +
    '<div class="fila-2">' +
      campo('costo_cotizado', 'Costo cotizado', 'number', num(e.costo_cotizado),
            'min="0" step="any" inputmode="decimal"') +
      campo('precio_cotizado', 'Precio cotizado', 'number', num(e.precio_cotizado),
            'min="0" step="any" inputmode="decimal"') +
    '</div>' +
    '<label>Descripción<textarea name="descripcion" rows="2">' +
      esc(e.descripcion || '') + '</textarea></label>' +
    '<label>Notas internas<textarea name="notas" rows="2">' +
      esc(e.notas || '') + '</textarea></label>' +
    '<button type="submit" class="btn-primario">Guardar cambios</button></form>');

  $('#form-editar').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var fd = new FormData(ev.target), cambios = {};
    fd.forEach(function (v, k) { cambios[k] = typeof v === 'string' ? v.trim() : v; });
    if (!cambios.cliente || !cambios.fecha_evento) {
      aviso('El cliente y la fecha no pueden quedar vacíos.', 'mal'); return;
    }
    var btn = $('button[type=submit]', ev.target);
    btn.disabled = true; btn.textContent = 'Guardando…';
    escribir('eventos.actualizar', { id: e.id, cambios: cambios }, 'Editar evento')
      .then(function () {
        cerrarHoja(); aviso('Datos actualizados.', 'bien');
        return refrescarDetalle();
      })
      .catch(function (err) {
        if (err.pendiente) {
          Object.keys(cambios).forEach(function (k) { e[k] = cambios[k]; });
          cerrarHoja(); recalcularLocal(); pintarDetalle();
          aviso('Sin conexión: los cambios quedaron pendientes.');
          return;
        }
        btn.disabled = false; btn.textContent = 'Guardar cambios';
        aviso(err.message, 'mal');
      });
  });
}

/* ---------- linea de cotizacion (sirve para un evento o para uno nuevo) ---------- */
function hojaLinea(modo) {
  var recs = (estado.catalogo && estado.catalogo.recetas) || [];
  abrirHoja('Agregar línea a la cotización',
    '<form id="form-linea">' +
    '<label>Tomar del recetario<select name="cod">' +
      '<option value="">— escribir a mano —</option>' +
      recs.map(function (r) {
        return '<option value="' + esc(r.cod) + '">' + esc(r.nombre) + ' (' +
               dinero(r.precio_sugerido) + ' / ' + esc(r.unidad_rendimiento) +
               ')</option>';
      }).join('') + '</select></label>' +
    '<label>Descripción<input name="descripcion" autocomplete="off" ' +
      'placeholder="Lo que verá el cliente"></label>' +
    '<div class="fila-2">' +
      '<label>Cantidad<input name="cantidad" type="number" step="any" min="0" ' +
        'inputmode="decimal" value="1"></label>' +
      '<label>Unidad<input name="unidad" autocomplete="off" ' +
        'placeholder="Porciones"></label>' +
    '</div>' +
    '<div class="fila-2">' +
      '<label>Precio de venta unitario<input name="precio_unitario" type="number" ' +
        'step="any" min="0" inputmode="decimal" placeholder="0.00"></label>' +
      '<label>Costo unitario<input name="costo_unitario" type="number" ' +
        'step="any" min="0" inputmode="decimal" placeholder="0.00"></label>' +
    '</div>' +
    '<p class="margen-previo" id="linea-total">Total: RD$0.00</p>' +
    '<button type="submit" class="btn-primario">Agregar</button></form>');

  var f = $('#form-linea');
  function recalc() {
    var c = num(f.cantidad.value);
    var pv = c * num(f.precio_unitario.value);
    var co = c * num(f.costo_unitario.value);
    var m = pv > 0 ? (pv - co) / pv : 0;
    var el = $('#linea-total');
    el.textContent = 'Venta: ' + dinero(pv) + '   ·   Costo: ' + dinero(co) +
                     '   ·   Margen: ' + pct(m);
    el.className = 'margen-previo' + (pv > 0 && m < 0.1 ? ' malo' : '');
  }
  ['cantidad', 'precio_unitario', 'costo_unitario'].forEach(function (n) {
    f[n].addEventListener('input', recalc);
  });
  f.cod.addEventListener('change', function () {
    var r = recs.filter(function (x) { return x.cod === f.cod.value; })[0];
    if (!r) { return; }
    f.descripcion.value = r.nombre;
    f.unidad.value = r.unidad_rendimiento || '';
    f.precio_unitario.value = r.precio_sugerido;
    f.costo_unitario.value = r.costo_unitario;
    recalc();
  });

  f.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var cant = num(f.cantidad.value), pu = num(f.precio_unitario.value);
    var desc = f.descripcion.value.trim() || f.cod.value;
    if (!desc) { aviso('Escriba una descripción.', 'mal'); return; }
    if (cant <= 0 || pu <= 0) { aviso('Cantidad y precio deben ser mayores que cero.', 'mal'); return; }
    var l = {
      cod_receta: f.cod.value, descripcion: desc, cantidad: cant,
      unidad: f.unidad.value.trim(), precio_unitario: pu, total: cant * pu,
      costo_unitario: num(f.costo_unitario.value)
    };
    if (modo === 'nuevo') {
      estado.nuevasLineas.push(l);
      cerrarHoja(); pintarNuevasLineas();
      aviso('Línea agregada.', 'bien');
      return;
    }
    l.evento_id = estado.detalle.evento.id;
    var btn = $('button[type=submit]', f);
    btn.disabled = true; btn.textContent = 'Agregando…';
    escribir('lineas.crear', { linea: l }, 'Línea: ' + desc)
      .then(function () {
        cerrarHoja(); aviso('Línea agregada.', 'bien');
        return refrescarDetalle();
      })
      .catch(function (err) {
        if (err.pendiente) {
          cerrarHoja(); aviso('Sin conexión: la línea quedó pendiente.');
          return;
        }
        btn.disabled = false; btn.textContent = 'Agregar';
        aviso(err.message, 'mal');
      });
  });
}

/* ---------- registrar un pago ---------- */
function hojaPago() {
  var e = estado.detalle.evento;
  var metodos = (estado.catalogo && estado.catalogo.metodos_pago) ||
                ['Efectivo', 'Transferencia', 'Tarjeta', 'Cheque', 'Otro'];
  var saldo = num(e.saldo);
  abrirHoja('Registrar un pago',
    '<form id="form-pago">' +
    '<p class="nota" style="margin-top:0">Saldo pendiente: <strong>' +
      dinero(saldo) + '</strong></p>' +
    '<label>Monto recibido<input name="monto" type="number" step="any" min="0" ' +
      'inputmode="decimal" value="' + (saldo > 0 ? saldo : '') + '"></label>' +
    '<div class="fila-2">' +
      '<label>Fecha<input name="fecha" type="date" value="' + hoyISO() + '"></label>' +
      '<label>Método<select name="metodo">' +
        metodos.map(function (m) { return '<option>' + esc(m) + '</option>'; }).join('') +
      '</select></label>' +
    '</div>' +
    '<label>Nota<input name="nota" autocomplete="off" ' +
      'placeholder="Anticipo, saldo final, número de transferencia…"></label>' +
    '<div class="fila-2" style="margin-top:12px">' +
      '<button type="button" class="btn-secundario" id="pago-mitad" ' +
        'style="margin:0">50% de anticipo</button>' +
      '<button type="button" class="btn-secundario" id="pago-todo" ' +
        'style="margin:0">Saldo completo</button>' +
    '</div>' +
    '<button type="submit" class="btn-primario">Guardar pago</button></form>');

  var f = $('#form-pago');
  $('#pago-mitad').addEventListener('click', function () {
    f.monto.value = Math.round(num(e.precio_cotizado) * 50) / 100;
  });
  $('#pago-todo').addEventListener('click', function () { f.monto.value = saldo; });

  f.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var monto = num(f.monto.value);
    if (monto <= 0) { aviso('El monto debe ser mayor que cero.', 'mal'); return; }
    if (monto > saldo + 0.01 && saldo > 0 &&
        !confirm('El monto (' + dinero(monto) + ') supera el saldo pendiente (' +
                 dinero(saldo) + ').\n\n¿Lo registro de todas formas?')) { return; }
    var pago = {
      evento_id: e.id, monto: monto, fecha: f.fecha.value || hoyISO(),
      metodo: f.metodo.value, nota: f.nota.value.trim()
    };
    var btn = $('button[type=submit]', f);
    btn.disabled = true; btn.textContent = 'Guardando…';
    escribir('pagos.crear', { pago: pago }, 'Pago: ' + monto)
      .then(function () {
        cerrarHoja(); aviso('Pago registrado.', 'bien');
        return refrescarDetalle();
      })
      .catch(function (err) {
        if (err.pendiente) {
          estado.detalle.pagos = estado.detalle.pagos || [];
          estado.detalle.pagos.unshift(JSON.parse(JSON.stringify(pago)));
          cerrarHoja(); recalcularLocal(); pintarDetalle();
          aviso('Sin conexión: el pago quedó pendiente de envío.');
          return;
        }
        btn.disabled = false; btn.textContent = 'Guardar pago';
        aviso(err.message, 'mal');
      });
  });
}

/* ---------- resumen en texto para enviarle al cliente ---------- */
function textoResumen() {
  var d = estado.detalle, e = d.evento;
  var neg = (estado.catalogo && estado.catalogo.config &&
             estado.catalogo.config.negocio) || 'Nuestro servicio';
  var t = [];
  t.push(neg.toUpperCase());
  t.push('Cotización ' + (e.numero || ''));
  t.push('');
  t.push('Cliente: ' + e.cliente);
  t.push('Fecha del servicio: ' + fecha(e.fecha_evento) + (e.hora ? ' - ' + e.hora : ''));
  if (num(e.personas)) { t.push('Personas: ' + num(e.personas)); }
  if (e.lugar) { t.push('Lugar: ' + e.lugar); }
  if (e.descripcion) { t.push('Servicio: ' + e.descripcion); }
  var l = d.lineas || [];
  if (l.length) {
    t.push('');
    t.push('DETALLE');
    l.forEach(function (x) {
      t.push('- ' + x.descripcion + ': ' + num(x.cantidad) + ' ' +
             (x.unidad || '') + ' x ' + dinero(x.precio_unitario) +
             ' = ' + dinero(x.total));
    });
  }
  t.push('');
  t.push('TOTAL: ' + dinero(num(e.precio_cotizado)));
  if (puede('pagos') && num(e.pagado) > 0) {
    t.push('Abonado: ' + dinero(num(e.pagado)));
    t.push('Saldo pendiente: ' + dinero(num(e.saldo)));
  }
  var cfg = (estado.catalogo && estado.catalogo.config) || {};
  if (cfg.telefono) { t.push(''); t.push('Contacto: ' + cfg.telefono); }
  return t.join('\n');
}

/* ---------- cotizacion formal en PDF ---------- */
function _datosFiscales(id) {
  var todos = leerLS(LS.fiscal, {});
  return todos[id] || {};
}
function _guardarFiscales(id, d) {
  var todos = leerLS(LS.fiscal, {});
  todos[id] = d;
  guardarLS(LS.fiscal, todos);
}

function _lineasParaPDF() {
  var d = estado.detalle, e = d.evento;
  var ls = (d.lineas || []).map(function (x) {
    return {
      descripcion: x.descripcion,
      detalle: '',
      cantidad: num(x.cantidad) + (x.unidad ? ' ' + x.unidad : ''),
      precio_unitario: num(x.precio_unitario),
      total: num(x.total)
    };
  });
  if (!ls.length) {
    var per = num(e.personas) || 1;
    ls.push({
      descripcion: e.descripcion || ('Servicio de ' + String(e.tipo).toLowerCase()),
      detalle: '',
      cantidad: num(e.personas) ? num(e.personas) + ' personas' : '1',
      precio_unitario: num(e.precio_cotizado) / per,
      total: num(e.precio_cotizado)
    });
  }
  return ls;
}

function hojaResumen() {
  abrirHoja('Resumen para el cliente',
    '<p class="nota" style="margin-top:0">Elija como quiere entregarselo. ' +
    'Ninguna de las dos opciones muestra costos ni margenes.</p>' +
    '<button type="button" class="btn-primario" id="op-pdf" ' +
    'style="margin-top:4px">Cotizacion formal en PDF</button>' +
    '<button type="button" class="btn-secundario" id="op-txt">' +
    'Solo texto para WhatsApp</button>');
  $('#op-pdf').addEventListener('click', hojaCotizacionDatos);
  $('#op-txt').addEventListener('click', hojaResumenTexto);
}

function hojaCotizacionDatos() {
  var e = estado.detalle.evento;
  var g = _datosFiscales(e.id);
  var cfg = (estado.catalogo && estado.catalogo.config) || {};
  var itbisGuardado = leerLS('sev.itbis', { aplica: true, pct: 18 });
  abrirHoja('Datos de la cotización',
    '<form id="form-cot">' +
    '<div class="fila-2">' +
      '<label>N.º de documento<input name="numero" value="' +
        esc(g.numero || e.numero || '') + '"></label>' +
      '<label>Fecha<input name="fecha" type="date" value="' +
        esc(g.fecha || hoyISO()) + '"></label>' +
    '</div>' +
    '<label>Cliente<input name="cliente" value="' + esc(e.cliente) + '"></label>' +
    '<label>RNC / Cédula del cliente<input name="rnc_cliente" ' +
      'autocomplete="off" value="' + esc(g.rnc_cliente || '') +
      '" placeholder="Dejar vacío para llenarlo a mano"></label>' +
    '<label>NCF<input name="ncf" autocomplete="off" value="' +
      esc(g.ncf || '') + '" placeholder="Dejar vacío para llenarlo a mano"></label>' +
    '<label>Condición de pago<input name="condicion_pago" autocomplete="off" ' +
      'value="' + esc(g.condicion_pago || '') + '" placeholder="50% de anticipo"></label>' +
    '<label>Lugar del evento<input name="lugar" autocomplete="off" value="' +
      esc(g.lugar || e.lugar || '') + '"></label>' +
    '<label class="check"><input type="checkbox" name="itbis"' +
      (itbisGuardado.aplica ? ' checked' : '') +
      '><span>Agregar ITBIS</span></label>' +
    '<label>Porcentaje de ITBIS<input name="itbis_pct" type="number" ' +
      'step="any" min="0" max="100" inputmode="decimal" value="' +
      num(itbisGuardado.pct || 18) + '"></label>' +
    '<p class="nota">Los conceptos salen de las líneas de la pestaña ' +
      '<strong>Cotizado</strong>. Si no hay lineas, se emite una sola con la ' +
      'descripcion del evento.</p>' +
    '<button type="submit" class="btn-primario">Ver la cotización</button>' +
    '</form>');
  $('#form-cot').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var fd = new FormData(ev.target), g2 = {};
    fd.forEach(function (v, k) { g2[k] = typeof v === 'string' ? v.trim() : v; });
    g2.itbis = !!ev.target.itbis.checked;
    _guardarFiscales(e.id, g2);
    guardarLS('sev.itbis', { aplica: g2.itbis, pct: num(g2.itbis_pct) });

    var lineas = _lineasParaPDF();
    var sub = lineas.reduce(function (a, x) { return a + num(x.total); }, 0);
    var pct = g2.itbis ? num(g2.itbis_pct) : 0;
    var imp = Math.round(sub * pct) / 100;
    var datos = {
      negocio: cfg.negocio || 'Bocadillos Rich Taste',
      subtitulo: cfg.subtitulo || 'CATERING - PICADERAS - BUFFET - EVENTOS',
      documento: cfg.documento || 'COTIZACIÓN / FACTURA',
      leyenda_fiscal: cfg.leyenda_fiscal || 'CON COMPROBANTE FISCAL (NCF)',
      telefono: cfg.telefono || '', instagram: cfg.instagram || '',
      rnc: cfg.rnc || '',
      numero: g2.numero, fecha: g2.fecha, cliente: g2.cliente,
      rnc_cliente: g2.rnc_cliente, ncf: g2.ncf,
      condicion_pago: g2.condicion_pago, lugar: g2.lugar,
      lineas: lineas, subtotal: sub, itbis_pct: pct, itbis: imp,
      descuento: 0, total: sub + imp
    };
    var btn = $('button[type=submit]', ev.target);
    btn.disabled = true; btn.textContent = 'Generando...';
    PDF.preparar(datos).then(function (doc) {
      hojaCotizacionPreview(doc, datos);
    }).catch(function (err) {
      btn.disabled = false; btn.textContent = 'Ver la cotización';
      aviso('No se pudo generar el PDF: ' + err.message, 'mal');
    });
  });
}

function hojaCotizacionPreview(doc, datos) {
  var nombre = 'Cotizacion_' + String(datos.numero).replace(/[^\w-]+/g, '_') +
               '_' + String(datos.cliente).replace(/[^\w]+/g, '-').substring(0, 28) +
               '.pdf';
  var blob = doc.output('blob');
  var url = URL.createObjectURL(blob);
  abrirHoja('Vista previa',
    '<p class="nota" style="margin-top:0">Revise que todo este correcto antes ' +
    'de enviarla. Total: <strong>RD$ ' + PDF.miles(datos.total) + '</strong></p>' +
    '<iframe id="pdf-vista" src="' + url + '" ' +
    'style="width:100%;height:58vh;border:1px solid var(--linea);' +
    'border-radius:12px;background:#fff"></iframe>' +
    '<div class="fila-2" style="margin-top:12px">' +
      '<button type="button" class="btn-secundario" id="pdf-volver" ' +
      'style="margin:0">Corregir datos</button>' +
      '<button type="button" class="btn-secundario" id="pdf-bajar" ' +
      'style="margin:0">Descargar</button>' +
    '</div>' +
    '<button type="button" class="btn-primario" id="pdf-enviar">Enviar al cliente</button>' +
    '<p class="nota">Enviar abre el menu de compartir del telefono con el PDF ' +
    'adjunto, para que lo mande por WhatsApp, correo o donde quiera.</p>');

  $('#pdf-volver').addEventListener('click', function () {
    URL.revokeObjectURL(url);
    hojaCotizacionDatos();
  });
  $('#pdf-bajar').addEventListener('click', function () {
    doc.save(nombre);
    aviso('PDF descargado.', 'bien');
  });
  $('#pdf-enviar').addEventListener('click', function () {
    var archivo = null;
    try {
      archivo = new File([blob], nombre, { type: 'application/pdf' });
    } catch (e) { archivo = null; }
    var texto = 'Cotización ' + datos.numero + ' - ' + datos.negocio +
                '. Total: RD$ ' + PDF.miles(datos.total) + '.';
    if (archivo && navigator.canShare && navigator.canShare({ files: [archivo] })
        && navigator.share) {
      navigator.share({ files: [archivo], title: 'Cotización ' + datos.numero,
                        text: texto })
        .then(function () { aviso('Cotización enviada.', 'bien'); })
        .catch(function (err) {
          if (err && err.name === 'AbortError') { return; }
          doc.save(nombre);
          aviso('No se pudo compartir; se descargó el PDF.', '');
        });
      return;
    }
    doc.save(nombre);
    aviso('Este navegador no permite compartir archivos: se descargó el PDF ' +
          'para que lo adjunte usted.', '');
  });
}

function hojaResumenTexto() {
  var txt = textoResumen();
  abrirHoja('Resumen para el cliente',
    '<p class="nota" style="margin-top:0">Este texto no incluye costos internos ' +
    'ni márgenes: solo lo que el cliente debe ver.</p>' +
    '<textarea id="resumen-txt" rows="14" style="width:100%;font-size:13px;' +
    'padding:11px;border:1px solid #D9C56A;border-radius:11px;background:#FFFDF2">' +
    esc(txt) + '</textarea>' +
    '<button type="button" class="btn-primario" id="btn-copiar">Copiar texto</button>' +
    '<p class="nota">Luego péguelo en WhatsApp, en un correo o donde lo necesite.</p>');
  $('#btn-copiar').addEventListener('click', function () {
    var ta = $('#resumen-txt');
    ta.select();
    var ok = false;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(ta.value).then(function () {
        aviso('Texto copiado.', 'bien');
      }).catch(function () { aviso('Selecciónelo y cópielo a mano.', 'mal'); });
      return;
    }
    try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
    aviso(ok ? 'Texto copiado.' : 'Selecciónelo y cópielo a mano.', ok ? 'bien' : 'mal');
  });
}

/* ---------- lineas de la cotizacion al crear un evento ---------- */
function pintarNuevasLineas() {
  var cont = $('#nuevo-lineas');
  if (!cont) { return; }
  var ls = estado.nuevasLineas;
  var venta = ls.reduce(function (a, x) { return a + num(x.total); }, 0);
  var costo = ls.reduce(function (a, x) {
    return a + num(x.cantidad) * num(x.costo_unitario);
  }, 0);
  cont.innerHTML = ls.length ? ls.map(function (x, i) {
    return '<div class="reng"><div class="cuerpo">' +
      '<div class="t">' + esc(x.descripcion) + '</div>' +
      '<div class="s">' + num(x.cantidad) + ' ' + esc(x.unidad || '') +
      ' x ' + dinero(x.precio_unitario) + '</div></div>' +
      '<div class="m">' + dinero(x.total) + '</div>' +
      '<button class="x" data-quitar-linea="' + i + '" aria-label="Quitar">&#10005;</button>' +
      '</div>';
  }).join('') : '<p class="vacio">Sin líneas. Puede dejarlo así y escribir el costo ' +
                'y el precio a mano más abajo.</p>';
  var fn = $('#form-nuevo');
  if (ls.length) {
    fn.costo_cotizado.value = Math.round(costo * 100) / 100;
    fn.precio_cotizado.value = Math.round(venta * 100) / 100;
    fn.costo_cotizado.dispatchEvent(new Event('input'));
  }
}

function recalcularLocal() {
  var d = estado.detalle;
  if (!d) { return; }
  var cR = (d.consumos || []).reduce(function (a, x) { return a + num(x.total); }, 0);
  var p = num(d.evento.precio_cotizado), cC = num(d.evento.costo_cotizado);
  var hechas = (d.checklist || []).filter(function (t) {
    return String(t.hecho).toUpperCase() === 'SI';
  }).length;
  var pg = (d.pagos || []).reduce(function (a, x) { return a + num(x.monto); }, 0);
  d.evento.pagado = pg;
  d.evento.pagos_registrados = (d.pagos || []).length;
  d.evento.saldo = p - pg;
  d.evento.pagado_pct = p > 0 ? pg / p : 0;
  d.evento.costo_real = cR;
  d.evento.desvio_costo = cR - cC;
  d.evento.desvio_pct = cC > 0 ? (cR - cC) / cC : 0;
  d.evento.margen_real = p > 0 ? (p - cR) / p : 0;
  d.evento.tareas_hechas = hechas;
  d.evento.tareas_total = (d.checklist || []).length;
  d.evento.avance = d.evento.tareas_total ? hechas / d.evento.tareas_total : 0;
}

function refrescarDetalle() {
  if (estado.demo) { return abrirDetalleSilencioso(); }
  if (!navigator.onLine) { recalcularLocal(); pintarDetalle(); return Promise.resolve(); }
  return abrirDetalleSilencioso();
}
function abrirDetalleSilencioso() {
  var id = estado.detalle && estado.detalle.evento.id;
  if (!id) { return Promise.resolve(); }
  return api('eventos.obtener', { id: id }).then(function (d) {
    estado.detalle = d; pintarDetalle();
    return cargarEventos(true);
  }).catch(function () { recalcularLocal(); pintarDetalle(); });
}

/* ------------------------------------------------------------- CARGA DE DATOS */
function cargarEventos(silencioso) {
  if (!estado.demo && (!estado.url || !estado.token)) {
    pintarPanel(); pintarEventos(); return Promise.resolve();
  }
  if (!silencioso) { estado.cargando = true; pintarChip(); }
  return api('eventos.listar', {}).then(function (d) {
    estado.eventos = d.eventos || [];
    guardarLS(LS.ev, estado.eventos);
    estado.sync = new Date().toLocaleString('es-DO');
    guardarLS(LS.fecha, estado.sync);
    pintarPanel(); pintarEventos();
  }).catch(function (err) {
    pintarPanel(); pintarEventos();
    if (!silencioso) {
      aviso(esFalloDeRed(err) ? 'Sin conexión: se muestra la última copia guardada.'
                              : err.message, esFalloDeRed(err) ? '' : 'mal');
    }
  }).then(function () {
    estado.cargando = false; pintarChip();
  });
}

function cargarCatalogo(forzar) {
  if (!forzar && estado.catalogo) { return Promise.resolve(); }
  if (!estado.demo && (!estado.url || !estado.token)) { return Promise.resolve(); }
  return api('catalogo', {}).then(function (d) {
    estado.catalogo = d;
    guardarLS(LS.cat, d);
    if (forzar) { aviso('Catálogo actualizado.', 'bien'); }
    pintarCatalogo(); pintarPanel(); pintarNegocio();
  }).catch(function (err) {
    if (forzar) { aviso(err.message, 'mal'); }
  });
}

/* --------------------------------------------------------------- AJUSTES */
var CAMPOS_NEGOCIO = [
  ['negocio', 'Nombre del negocio — arriba, en verde',
   'Bocadillos Rich Taste'],
  ['subtitulo', 'Linea de servicios — debajo del nombre',
   'CATERING - PICADERAS - BUFFET - EVENTOS'],
  ['rnc', 'RNC del negocio — se imprime como «RNC: ...»',
   'Solo el numero, sin escribir RNC'],
  ['telefono', 'Telefono de cotizaciones — pie de pagina', '829-000-0000'],
  ['instagram', 'Instagram — pie de pagina', '@sucuenta'],
  ['documento', 'Titulo del documento — arriba a la derecha',
   'COTIZACION / FACTURA'],
  ['leyenda_fiscal', 'Leyenda fiscal — debajo del titulo, a la derecha',
   'CON COMPROBANTE FISCAL (NCF)']
];

function pintarNegocio() {
  var cont = $('#negocio-campos');
  if (!cont) { return; }
  if (!puede('config')) {
    cont.innerHTML = '<p class="nota">Su servidor todavia no permite guardar ' +
      'estos datos desde la app.</p>';
    $('#btn-negocio').hidden = true;
    return;
  }
  var cfg = (estado.catalogo && estado.catalogo.config) || {};
  cont.innerHTML = CAMPOS_NEGOCIO.map(function (x) {
    return '<label>' + esc(x[1]) + '<input name="' + x[0] + '" autocomplete="off" ' +
      'placeholder="' + esc(x[2]) + '" value="' + esc(cfg[x[0]] || '') +
      '"></label>';
  }).join('');
  $('#btn-negocio').hidden = false;
}

function guardarNegocio() {
  var cont = $('#negocio-campos');
  var cambios = {};
  CAMPOS_NEGOCIO.forEach(function (x) {
    var el = cont.querySelector('[name="' + x[0] + '"]');
    if (el) { cambios[x[0]] = el.value.trim(); }
  });
  var b = $('#btn-negocio');
  b.disabled = true; b.textContent = 'Guardando...';
  api('config.guardar', { cambios: cambios }).then(function () {
    return cargarCatalogo(true);
  }).then(function () {
    pintarNegocio();
    aviso('Datos del negocio guardados. Ya salen en la cotizacion.', 'bien');
  }).catch(function (err) {
    aviso(err.message, 'mal');
  }).then(function () {
    b.disabled = false; b.textContent = 'Guardar datos del negocio';
  });
}

function pintarAjustes() {
  pintarNegocio();
  var f = $('#form-ajustes');
  f.url.value = estado.url; f.token.value = estado.token;
  f.usuario.value = estado.usuario; f.demo.checked = estado.demo;
  var cat = estado.catalogo;
  $('#ajustes-cache').textContent =
    (cat ? (cat.recetas || []).length + ' recetas y ' + (cat.insumos || []).length + ' insumos'
         : 'Sin catálogo') +
    ' · ' + estado.eventos.length + ' eventos en caché' +
    ' · ' + estado.cola.length + ' cambio(s) pendiente(s)' +
    (estado.sync ? ' · última sincronización ' + estado.sync : '');
  $('#version-app').textContent = 'Versión ' + VERSION +
    (estado.demo ? ' · modo demostración' : '');
}

function guardarAjustes(ev) {
  ev.preventDefault();
  var f = ev.target;
  var url = f.url.value.trim();
  if (url && !/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(url)) {
    if (!confirm('La URL no tiene la forma habitual de una aplicación web de Apps Script ' +
                 '(debe terminar en /exec). ¿La guardo de todas formas?')) { return; }
  }
  estado.url = url;
  estado.token = f.token.value.trim();
  estado.usuario = f.usuario.value.trim();
  estado.demo = !!f.demo.checked;
  guardarLS(LS.cfg, { url: estado.url, token: estado.token,
                      usuario: estado.usuario, demo: estado.demo });
  pintarChip();
  pintarBannerDemo();
  aviso('Ajustes guardados.', 'bien');
  cargarCatalogo(true).then(function () { return cargarEventos(); });
}

function probarConexion() {
  var b = $('#btn-probar');
  b.disabled = true; b.textContent = 'Probando…';
  var url = $('#form-ajustes').url.value.trim();
  var token = $('#form-ajustes').token.value.trim();
  var guardadas = [estado.url, estado.token];
  estado.url = url; estado.token = token;
  api('ping', {})
    .then(function () { return api('resumen', {}); })
    .then(function (d) {
      $('#ajustes-estado').textContent = 'Conexión correcta. La hoja tiene ' +
        d.total_eventos + ' evento(s) y el catálogo se cargó el ' +
        (d.version_catalogo || 'nunca') + '.';
      aviso('Conexión correcta.', 'bien');
    })
    .catch(function (err) {
      estado.url = guardadas[0]; estado.token = guardadas[1];
      $('#ajustes-estado').textContent = 'No se pudo conectar: ' + err.message;
      aviso('No se pudo conectar.', 'mal');
    })
    .then(function () { b.disabled = false; b.textContent = 'Probar conexión'; });
}

/* ----------------------------------------------------------- MODO DEMO */
var demo = null;
function demoInit() {
  demo = {
    config: { negocio: 'Sabor Criollo Picaderas & Buffet', moneda: 'RD$',
              margen_picadera: '0.20', margen_buffet: '0.50', margen_mixto: '0.35',
              alerta_desvio: '0.05', version_catalogo: hoyISO() },
    estados: ['Cotizado', 'Confirmado', 'En produccion', 'Montado', 'Entregado',
              'Cobrado', 'Cancelado'],
    tipos_consumo: ['Insumo', 'Mano de obra', 'Transporte', 'Empaques', 'Alquiler', 'Otro'],
    recetas: [
      { cod: 'REC-001', nombre: 'Queso frito en cubos', categoria: 'PICADERA', tipo: 'Fritura', unidad_rendimiento: 'Porciones', rendimiento_base: 40, unidades_por_bandeja: 40, costo_unitario: 34.26, precio_sugerido: 42.83 },
      { cod: 'REC-003', nombre: 'Chicharron de pollo', categoria: 'PICADERA', tipo: 'Fritura', unidad_rendimiento: 'Porciones', rendimiento_base: 30, unidades_por_bandeja: 30, costo_unitario: 47.19, precio_sugerido: 58.99 },
      { cod: 'REC-006', nombre: 'Pastelitos de carne', categoria: 'PICADERA', tipo: 'Fritura', unidad_rendimiento: 'Unidades', rendimiento_base: 50, unidades_por_bandeja: 25, costo_unitario: 38.55, precio_sugerido: 48.19 },
      { cod: 'REC-022', nombre: 'Pollo guisado', categoria: 'BUFFET', tipo: 'Guiso', unidad_rendimiento: 'Porciones', rendimiento_base: 50, unidades_por_bandeja: 50, costo_unitario: 62.92, precio_sugerido: 125.84 },
      { cod: 'REC-020', nombre: 'Arroz blanco', categoria: 'BUFFET', tipo: 'Hervido', unidad_rendimiento: 'Porciones', rendimiento_base: 50, unidades_por_bandeja: 50, costo_unitario: 13.11, precio_sugerido: 26.22 },
      { cod: 'REC-032', nombre: 'Flan de leche', categoria: 'BUFFET', tipo: 'Postre', unidad_rendimiento: 'Porciones', rendimiento_base: 40, unidades_por_bandeja: 40, costo_unitario: 24.63, precio_sugerido: 49.26 }
    ],
    insumos: [
      { cod: 'ING-001', nombre: 'Queso de freir', categoria: 'LACTEOS', unidad: 'Libra', costo_vigente: 250, merma: 0.02, costo_neto: 255.102, proveedor: 'Lacteos del Valle' },
      { cod: 'ING-003', nombre: 'Pechuga de pollo', categoria: 'PROTEINAS', unidad: 'Libra', costo_vigente: 138, merma: 0.06, costo_neto: 146.81, proveedor: 'Pollo Cibao' },
      { cod: 'ING-029', nombre: 'Yuca', categoria: 'VEGETALES', unidad: 'Libra', costo_vigente: 45, merma: 0.21625, costo_neto: 57.4163, proveedor: 'Mercado Nuevo' },
      { cod: 'ING-044', nombre: 'Aceite vegetal', categoria: 'CONDIMENTOS', unidad: 'Litro', costo_vigente: 232.4967, merma: 0.01, costo_neto: 234.8451, proveedor: 'Colmado Ramirez' },
      { cod: 'ING-070', nombre: 'Bandeja de aluminio grande', categoria: 'EMPAQUES', unidad: 'Unidad', costo_vigente: 54, merma: 0, costo_neto: 54, proveedor: 'Desechables RD' }
    ],
    plantillas: [], usuarios: [{ id: 'u1', nombre: 'Demostración', rol: 'admin' }],
    capacidades: ['pagos', 'lineas', 'editar'],
    metodos_pago: ['Efectivo', 'Transferencia', 'Tarjeta', 'Cheque', 'Otro'],
    eventos: [], lineas: [], consumos: [], checklist: [], pagos: []
  };
  var d1 = new Date(); d1.setDate(d1.getDate() + 8);
  var d2 = new Date(); d2.setDate(d2.getDate() + 22);
  var d3 = new Date(); d3.setDate(d3.getDate() - 12);
  var iso = function (d) {
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) +
           '-' + ('0' + d.getDate()).slice(-2);
  };
  demoEvento('EV-2026-001', 'Luis Fernandez', 'PICADERA', iso(d1), 60,
             18445.87, 23057.34, 'Confirmado', 'Arroyo Hondo, Santo Domingo',
             [['REC-001', 'Queso frito en cubos', 120, 'Porciones', 71.74],
              ['REC-003', 'Chicharron de pollo', 90, 'Porciones', 96.07]],
             [['Insumo', 'Queso de freir', 15, 'Libra', 255.10],
              ['Mano de obra', 'Cocina (10 horas)', 10, 'Hora', 150]]);
  demoEvento('EV-2026-002', 'Rosa Perez', 'BUFFET', iso(d2), 80,
             73479.18, 146958.36, 'Cotizado', 'Salon Los Jardines',
             [['REC-022', 'Pollo guisado', 80, 'Porciones', 184.62],
              ['REC-020', 'Arroz blanco', 80, 'Porciones', 38.46]], []);
  demoEvento('EV-2026-003', 'Banco del Progreso', 'PICADERA', iso(d3), 45,
             8800, 11000, 'Cobrado', 'Oficinas del cliente',
             [['REC-006', 'Pastelitos de carne', 50, 'Unidades', 97.80]],
             [['Insumo', 'Compra de insumos en el mercado', 1, 'Compra', 6100],
              ['Mano de obra', 'Cocina y entrega', 8, 'Hora', 150],
              ['Transporte', 'Combustible y peaje', 1, 'Viaje', 900],
              ['Empaques', 'Bandejas y desechables', 1, 'Lote', 1450]]);
}

function demoEvento(numero, cliente, tipo, fechaEv, personas, costoC, precioC,
                    est, lugar, lineas, consumos) {
  var id = 'd' + (demo.eventos.length + 1);
  demo.eventos.push({
    id: id, numero: numero, cliente: cliente, contacto: '809-555-0100', tipo: tipo,
    descripcion: tipo === 'BUFFET' ? 'Servicio de buffet con montaje y personal'
                                   : 'Pedido de picaderas con entrega',
    fecha_evento: fechaEv, hora: '7:00 p.m.', lugar: lugar, personas: personas,
    costo_cotizado: costoC, precio_cotizado: precioC, estado: est, notas: '',
    creado_por: 'Demostración', creado_en: '', actualizado_en: ''
  });
  (lineas || []).forEach(function (l, i) {
    demo.lineas.push({
      id: id + 'l' + i, evento_id: id, cod_receta: l[0], descripcion: l[1],
      cantidad: l[2], unidad: l[3], precio_unitario: l[4], total: l[2] * l[4]
    });
  });
  (consumos || []).forEach(function (c, i) {
    demo.consumos.push({
      id: id + 'c' + i, evento_id: id, tipo: c[0], cod: '', descripcion: c[1],
      cantidad: c[2], unidad: c[3], costo_unitario: c[4], total: c[2] * c[4],
      registrado_por: 'Demostración', registrado_en: ''
    });
  });
  var tareas = tipo === 'BUFFET'
    ? ['Confirmar menu, invitados y hora', 'Confirmar personal', 'Comprar insumos',
       'Registrar consumos reales', 'Produccion en cocina', 'Cargar equipos',
       'Montaje en el lugar', 'Servicio', 'Desmontaje', 'Cierre y cobro']
    : ['Confirmar cantidad con el cliente', 'Comprar insumos',
       'Registrar consumos reales', 'Preparar y freir', 'Montar bandejas',
       'Cargar transporte', 'Entregar y firmar', 'Cobrar'];
  var hechas = est === 'Cobrado' ? tareas.length
             : (est === 'Confirmado' ? 3 : (est === 'Cotizado' ? 1 : 0));
  tareas.forEach(function (t, i) {
    demo.checklist.push({
      id: id + 't' + i, evento_id: id, orden: i + 1, tarea: t,
      hecho: i < hechas ? 'SI' : '', hecho_por: i < hechas ? 'Demostración' : '',
      hecho_en: ''
    });
  });
}

function demoEnriquecer(ev) {
  var mios = demo.consumos.filter(function (c) { return c.evento_id === ev.id; });
  var tareas = demo.checklist.filter(function (c) { return c.evento_id === ev.id; });
  var cR = mios.reduce(function (a, c) { return a + num(c.total); }, 0);
  var p = num(ev.precio_cotizado), cC = num(ev.costo_cotizado);
  var hechas = tareas.filter(function (t) { return String(t.hecho).toUpperCase() === 'SI'; }).length;
  var o = {};
  for (var k in ev) { if (Object.prototype.hasOwnProperty.call(ev, k)) { o[k] = ev[k]; } }
  o.costo_real = cR;
  o.consumos_registrados = mios.length;
  o.desvio_costo = cR - cC;
  o.desvio_pct = cC > 0 ? (cR - cC) / cC : 0;
  o.margen_cotizado = p > 0 ? (p - cC) / p : 0;
  o.margen_real = p > 0 ? (p - cR) / p : 0;
  o.ganancia_real = p - cR;
  o.tareas_total = tareas.length;
  o.tareas_hechas = hechas;
  o.avance = tareas.length ? hechas / tareas.length : 0;
  o.alerta_desvio = cC > 0 && cR > cC * 1.05;
  o.alerta_sin_consumos = ['Entregado', 'Cobrado'].indexOf(ev.estado) >= 0 && !mios.length;
  var cob = demo.pagos.filter(function (c) { return c.evento_id === ev.id; });
  var pagado = cob.reduce(function (a, c) { return a + num(c.monto); }, 0);
  o.pagado = pagado;
  o.pagos_registrados = cob.length;
  o.saldo = p - pagado;
  o.pagado_pct = p > 0 ? pagado / p : 0;
  o.alerta_saldo = ['Entregado', 'Cobrado'].indexOf(ev.estado) >= 0 &&
                   p > 0 && pagado + 0.01 < p;
  return o;
}

function demoApi(accion, p) {
  if (!demo) { demoInit(); }
  var id = function () { return 'x' + Math.random().toString(36).substring(2, 10); };
  var buscar = function (arr, i) {
    return arr.filter(function (x) { return x.id === i; })[0];
  };
  var quitar = function (arr, i) {
    var k = arr.map(function (x) { return x.id; }).indexOf(i);
    if (k >= 0) { arr.splice(k, 1); }
  };
  return new Promise(function (resolver, rechazar) {
    setTimeout(function () {
      try {
        switch (accion) {
          case 'ping': return resolver({ servidor: 'demo' });
          case 'catalogo': return resolver({
            config: demo.config, estados: demo.estados,
            capacidades: demo.capacidades, metodos_pago: demo.metodos_pago,
            tipos_consumo: demo.tipos_consumo, recetas: demo.recetas,
            insumos: demo.insumos, plantillas: demo.plantillas,
            usuarios: demo.usuarios
          });
          case 'resumen': return resolver({
            total_eventos: demo.eventos.length, version_catalogo: hoyISO()
          });
          case 'eventos.listar':
            return resolver({
              eventos: demo.eventos.map(demoEnriquecer).sort(function (a, b) {
                return String(b.fecha_evento).localeCompare(String(a.fecha_evento));
              })
            });
          case 'eventos.obtener': {
            var ev = buscar(demo.eventos, p.id);
            if (!ev) { throw new Error('Evento no encontrado.'); }
            var f = function (x) { return x.evento_id === p.id; };
            return resolver({
              evento: demoEnriquecer(ev),
              lineas: demo.lineas.filter(f),
              consumos: demo.consumos.filter(f),
              checklist: demo.checklist.filter(f).sort(function (a, b) {
                return a.orden - b.orden;
              }),
              pagos: demo.pagos.filter(f)
            });
          }
          case 'eventos.crear': {
            var d = p.evento || {}, nid = id();
            demo.eventos.push({
              id: nid, numero: 'EV-DEMO-' + (demo.eventos.length + 1),
              cliente: d.cliente, contacto: d.contacto || '', tipo: d.tipo || 'PICADERA',
              descripcion: d.descripcion || '', fecha_evento: d.fecha_evento,
              hora: d.hora || '', lugar: d.lugar || '', personas: num(d.personas),
              costo_cotizado: num(d.costo_cotizado), precio_cotizado: num(d.precio_cotizado),
              estado: 'Cotizado', notas: '', creado_por: estado.usuario,
              creado_en: '', actualizado_en: ''
            });
            var ts = (d.tipo === 'BUFFET')
              ? ['Confirmar menu, invitados y hora', 'Confirmar personal',
                 'Comprar insumos', 'Registrar consumos reales', 'Produccion',
                 'Cargar equipos', 'Montaje', 'Servicio', 'Desmontaje', 'Cobro']
              : ['Confirmar cantidad con el cliente', 'Comprar insumos',
                 'Registrar consumos reales', 'Preparar', 'Montar bandejas',
                 'Transporte', 'Entrega', 'Cobro'];
            ts.forEach(function (t, i) {
              demo.checklist.push({ id: id(), evento_id: nid, orden: i + 1, tarea: t,
                                    hecho: '', hecho_por: '', hecho_en: '' });
            });
            var lns = (p.lineas || []).map(function (l) {
              return {
                id: id(), evento_id: nid, cod_receta: l.cod_receta || '',
                descripcion: l.descripcion || '', cantidad: num(l.cantidad),
                unidad: l.unidad || '', precio_unitario: num(l.precio_unitario),
                total: num(l.total) || num(l.cantidad) * num(l.precio_unitario)
              };
            });
            lns.forEach(function (l) { demo.lineas.push(l); });
            return resolver({ id: nid, numero: 'EV-DEMO', tareas: ts.length,
                              lineas: lns.length });
          }
          case 'eventos.estado': {
            var e2 = buscar(demo.eventos, p.id);
            if (e2) { e2.estado = p.estado; }
            return resolver({ id: p.id, estado: p.estado });
          }
          case 'eventos.borrar':
            quitar(demo.eventos, p.id);
            ['lineas', 'consumos', 'checklist', 'pagos'].forEach(function (t) {
              demo[t] = demo[t].filter(function (x) { return x.evento_id !== p.id; });
            });
            return resolver({ id: p.id, borrado: true });
          case 'consumos.crear': {
            var c = p.consumo || {};
            var nc = {
              id: id(), evento_id: c.evento_id, tipo: c.tipo || 'Otro', cod: c.cod || '',
              descripcion: c.descripcion || '', cantidad: num(c.cantidad),
              unidad: c.unidad || '', costo_unitario: num(c.costo_unitario),
              total: num(c.total), registrado_por: estado.usuario || 'Demostración',
              registrado_en: ''
            };
            demo.consumos.unshift(nc);
            return resolver(nc);
          }
          case 'consumos.borrar':
            quitar(demo.consumos, p.id);
            return resolver({ id: p.id, borrado: true });
          case 'checklist.crear': {
            var t2 = p.tarea || {};
            var n = demo.checklist.filter(function (x) {
              return x.evento_id === t2.evento_id;
            }).length;
            var nt = { id: id(), evento_id: t2.evento_id, orden: n + 1,
                       tarea: t2.tarea, hecho: '', hecho_por: '', hecho_en: '' };
            demo.checklist.push(nt);
            return resolver(nt);
          }
          case 'checklist.marcar': {
            var tt = buscar(demo.checklist, p.id);
            if (tt) {
              var ok = (p.hecho === true);
              tt.hecho = ok ? 'SI' : '';
              tt.hecho_por = ok ? (estado.usuario || 'Demostración') : '';
            }
            return resolver({ id: p.id, hecho: p.hecho });
          }
          case 'eventos.actualizar': {
            var eu = buscar(demo.eventos, p.id);
            if (eu) {
              Object.keys(p.cambios || {}).forEach(function (k) {
                eu[k] = ['personas', 'costo_cotizado', 'precio_cotizado'].indexOf(k) >= 0
                  ? num(p.cambios[k]) : p.cambios[k];
              });
            }
            return resolver({ id: p.id });
          }
          case 'lineas.crear': {
            var nl = p.linea || {};
            nl.id = id();
            nl.total = num(nl.total) || num(nl.cantidad) * num(nl.precio_unitario);
            demo.lineas.push(nl);
            return resolver(nl);
          }
          case 'lineas.borrar':
            quitar(demo.lineas, p.id);
            return resolver({ id: p.id, borrado: true });
          case 'pagos.crear': {
            var np = p.pago || {};
            np.id = id();
            np.monto = num(np.monto);
            np.registrado_por = estado.usuario || 'Demostración';
            np.registrado_en = '';
            demo.pagos.unshift(np);
            return resolver(np);
          }
          case 'pagos.borrar':
            quitar(demo.pagos, p.id);
            return resolver({ id: p.id, borrado: true });
          default: throw new Error('En modo demostración no está disponible: ' + accion);
        }
      } catch (err) { rechazar(err); }
    }, 220);
  });
}

/* --------------------------------------------------------------- EVENTOS DOM */
function conectarEventos() {

  $$('#barra-inf button').forEach(function (b) {
    b.addEventListener('click', function () {
      var v = b.dataset.vista;
      ir(v);
      if (v === 'ajustes') { pintarAjustes(); }
      if (v === 'catalogo') { pintarCatalogo(); }
      if (v === 'eventos') { pintarEventos(); }
    });
  });
  $('#btn-atras').addEventListener('click', function () { ir('eventos'); pintarEventos(); });
  $('#chip-con').addEventListener('click', function () {
    if (estado.cola.length) {
      sincronizar().then(function (n) {
        if (n) { aviso(n + ' cambio(s) enviados.', 'bien'); return cargarEventos(); }
        aviso('Todavía no se pudieron enviar los pendientes.');
      });
    } else { cargarEventos(); }
  });

  /* lista de eventos */
  $('#lista-eventos').addEventListener('click', function (ev) {
    var b = ev.target.closest('.item');
    if (b) { abrirDetalle(b.dataset.id); }
  });
  $('#panel-proximos').addEventListener('click', function (ev) {
    var b = ev.target.closest('.item');
    if (b) { abrirDetalle(b.dataset.id); }
  });
  $('#filtros').addEventListener('click', function (ev) {
    var b = ev.target.closest('.pastilla');
    if (!b) { return; }
    estado.filtro = b.dataset.f || '';
    pintarEventos();
  });
  var tBuscar = null;
  $('#buscar').addEventListener('input', function (ev) {
    clearTimeout(tBuscar);
    var v = ev.target.value;
    tBuscar = setTimeout(function () { estado.buscar = v; pintarEventos(); }, 180);
  });

  /* catalogo */
  $('#filtros-cat').addEventListener('click', function (ev) {
    var b = ev.target.closest('.pastilla');
    if (!b) { return; }
    estado.catTab = b.dataset.cat;
    $$('#filtros-cat .pastilla').forEach(function (x) {
      x.classList.toggle('activa', x === b);
    });
    pintarCatalogo();
  });
  var tCat = null;
  $('#buscar-cat').addEventListener('input', function () {
    clearTimeout(tCat); tCat = setTimeout(pintarCatalogo, 180);
  });
  $('#lista-catalogo').addEventListener('click', function (ev) {
    var r = ev.target.closest('[data-receta]');
    if (r) { hojaReceta(r.dataset.receta); return; }
    var i = ev.target.closest('[data-insumo]');
    if (i) { hojaInsumo(i.dataset.insumo); }
  });
  $('#btn-nuevo-insumo').addEventListener('click', function () {
    if (!estado.catalogo) { aviso('El catalogo no se ha cargado.', 'mal'); return; }
    if (!puede('catalogo_edit')) {
      aviso('Su servidor todavia no permite editar el catalogo.', 'mal'); return;
    }
    hojaInsumoEditar(null);
  });

  /* nuevo evento */
  var fn = $('#form-nuevo');
  function previoMargen() {
    var c = num(fn.costo_cotizado.value), p = num(fn.precio_cotizado.value);
    var el = $('#nuevo-margen');
    if (!p) { el.textContent = 'Margen de la cotización: —'; el.className = 'margen-previo'; return; }
    var m = (p - c) / p;
    var tipo = fn.tipo.value;
    var obj = tipo === 'BUFFET' ? 0.5 : (tipo === 'MIXTO' ? 0.35 : 0.2);
    el.textContent = 'Margen de la cotización: ' + pct(m) +
      '  ·  objetivo ' + pct(obj) +
      (m < obj - 0.005 ? '  ·  por debajo del objetivo' : '  ·  cumple');
    el.className = 'margen-previo' + (m < obj - 0.005 ? ' malo' : '');
  }
  fn.costo_cotizado.addEventListener('input', previoMargen);
  fn.precio_cotizado.addEventListener('input', previoMargen);
  fn.tipo.addEventListener('change', previoMargen);
  fn.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var fd = new FormData(fn), o = {};
    fd.forEach(function (v, k) { o[k] = typeof v === 'string' ? v.trim() : v; });
    if (!o.cliente || !o.fecha_evento) {
      aviso('El cliente y la fecha son obligatorios.', 'mal'); return;
    }
    if (!estado.demo && !navigator.onLine) {
      aviso('Crear un evento necesita conexión. Inténtelo cuando tenga señal.', 'mal');
      return;
    }
    var btn = $('button[type=submit]', fn);
    btn.disabled = true; btn.textContent = 'Creando…';
    api('eventos.crear', { evento: o, lineas: estado.nuevasLineas })
      .then(function (r) {
      fn.reset();
      estado.nuevasLineas = [];
      pintarNuevasLineas();
      previoMargen();
      aviso('Evento creado con ' + r.tareas + ' tareas.', 'bien');
      return cargarEventos().then(function () {
        if (r.id) { abrirDetalle(r.id); } else { ir('eventos'); pintarEventos(); }
      });
    }).catch(function (err) {
      aviso(err.message, 'mal');
    }).then(function () {
      btn.disabled = false; btn.textContent = 'Crear evento';
    });
  });

  /* detalle: pestanas */
  $('#detalle-pestanas').addEventListener('click', function (ev) {
    var b = ev.target.closest('.pastilla');
    if (!b) { return; }
    estado.tab = b.dataset.tab;
    $$('#detalle-pestanas .pastilla').forEach(function (x) {
      x.classList.toggle('activa', x === b);
    });
    pintarPestana();
  });

  /* detalle: acciones delegadas */
  $('#detalle-cab').addEventListener('change', function (ev) {
    if (ev.target.id !== 'sel-estado') { return; }
    var nuevo = ev.target.value, anterior = estado.detalle.evento.estado;
    escribir('eventos.estado', { id: estado.detalle.evento.id, estado: nuevo },
             'Estado -> ' + nuevo)
      .then(function () {
        estado.detalle.evento.estado = nuevo;
        aviso('Estado actualizado a ' + nuevo + '.', 'bien');
        return refrescarDetalle();
      })
      .catch(function (err) {
        if (err.pendiente) {
          estado.detalle.evento.estado = nuevo;
          recalcularLocal(); pintarDetalle();
          aviso('Sin conexión: el cambio de estado quedó pendiente.');
          return;
        }
        ev.target.value = anterior;
        aviso(err.message, 'mal');
      });
  });

  $('#detalle-cuerpo').addEventListener('click', function (ev) {
    if (ev.target.id === 'btn-nueva-tarea') { hojaTarea(); return; }
    if (ev.target.id === 'btn-nuevo-consumo') { hojaConsumo(); return; }
    var bx = ev.target.closest('[data-borrar-consumo]');
    if (bx) {
      var cid = bx.dataset.borrarConsumo;
      var c = (estado.detalle.consumos || []).filter(function (x) { return x.id === cid; })[0];
      if (!confirm('¿Borrar el consumo «' + (c ? c.descripcion : '') + '» de ' +
                   dinero(c ? c.total : 0) + '?\n\nSe elimina de la hoja de cálculo y ' +
                   'el costo real del evento baja.')) { return; }
      escribir('consumos.borrar', { id: cid }, 'Borrar consumo')
        .then(function () { aviso('Consumo borrado.', 'bien'); return refrescarDetalle(); })
        .catch(function (err) {
          if (err.pendiente) {
            estado.detalle.consumos = estado.detalle.consumos.filter(function (x) {
              return x.id !== cid;
            });
            recalcularLocal(); pintarDetalle();
            aviso('Sin conexión: el borrado quedó pendiente.');
            return;
          }
          aviso(err.message, 'mal');
        });
    }
  });

  $('#detalle-cuerpo').addEventListener('change', function (ev) {
    var chk = ev.target.closest('[data-tarea]');
    if (!chk) { return; }
    var tid = chk.dataset.tarea, hecho = chk.checked;
    var t = (estado.detalle.checklist || []).filter(function (x) { return x.id === tid; })[0];
    if (t) {
      t.hecho = hecho ? 'SI' : '';
      t.hecho_por = hecho ? (estado.usuario || '') : '';
      recalcularLocal(); pintarDetalle();
    }
    escribir('checklist.marcar', { id: tid, hecho: hecho }, 'Tarea marcada')
      .then(function () { return cargarEventos(true); })
      .catch(function (err) {
        if (err.pendiente) { aviso('Sin conexión: la marca quedó pendiente.'); return; }
        if (t) { t.hecho = hecho ? '' : 'SI'; recalcularLocal(); pintarDetalle(); }
        aviso(err.message, 'mal');
      });
  });

  $('#btn-borrar-evento').addEventListener('click', function () {
    var e = estado.detalle && estado.detalle.evento;
    if (!e) { return; }
    if (!estado.demo && !navigator.onLine) {
      aviso('Borrar un evento necesita conexión.', 'mal'); return;
    }
    if (!confirm('¿Borrar el evento ' + e.numero + ' de ' + e.cliente + '?\n\n' +
                 'Se borran también sus líneas cotizadas, consumos y checklist. ' +
                 'Esto no se puede deshacer.')) { return; }
    if (!confirm('Confirme otra vez: se eliminarán ' +
                 num(e.consumos_registrados) + ' consumo(s) y ' +
                 num(e.tareas_total) + ' tarea(s) de la hoja de cálculo.')) { return; }
    api('eventos.borrar', { id: e.id }).then(function () {
      aviso('Evento borrado.', 'bien');
      estado.detalle = null;
      ir('eventos');
      return cargarEventos();
    }).catch(function (err) { aviso(err.message, 'mal'); });
  });

  /* ajustes */
  $('#form-ajustes').addEventListener('submit', guardarAjustes);
  $('#btn-probar').addEventListener('click', probarConexion);
  $('#btn-recargar').addEventListener('click', function () {
    cargarCatalogo(true).then(pintarAjustes);
  });
  $('#btn-sincronizar').addEventListener('click', function () {
    sincronizar().then(function (n) {
      aviso(n ? n + ' cambio(s) enviados.' : 'No hay pendientes que enviar.',
            n ? 'bien' : '');
      return cargarEventos().then(pintarAjustes);
    });
  });
  $('#btn-negocio').addEventListener('click', guardarNegocio);
  $('#btn-enlace').addEventListener('click', function () {
    if (!estado.url || !estado.token) {
      aviso('Primero conecte esta app con su hoja.', 'mal'); return;
    }
    var enlace = crearEnlaceConexion(false);
    abrirHoja('Enlace para conectar otro teléfono',
      '<p class="nota" style="margin-top:0">Mándele este enlace a la persona. ' +
      'Al abrirlo en su teléfono, la app queda conectada sola: no tiene que ' +
      'escribir la dirección ni el token.</p>' +
      '<textarea id="enlace-txt" rows="5" style="width:100%;font-size:12px;' +
      'padding:11px;border:1px solid #D9C56A;border-radius:11px;' +
      'background:#FFFDF2;word-break:break-all">' + esc(enlace) + '</textarea>' +
      '<button type="button" class="btn-primario" id="enlace-copiar">' +
      'Copiar el enlace</button>' +
      '<p class="nota"><strong>Trátelo como una contraseña.</strong> Quien ' +
      'tenga este enlace entra a sus datos. Mándelo por un mensaje directo, ' +
      'no lo publique en ningún grupo ni página.</p>');
    $('#enlace-copiar').addEventListener('click', function () {
      var ta = $('#enlace-txt');
      ta.select();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(ta.value)
          .then(function () { aviso('Enlace copiado.', 'bien'); })
          .catch(function () { aviso('Selecciónelo y cópielo a mano.', 'mal'); });
        return;
      }
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      aviso(ok ? 'Enlace copiado.' : 'Selecciónelo y cópielo a mano.',
            ok ? 'bien' : 'mal');
    });
  });
  $('#btn-actualizar').addEventListener('click', forzarActualizacion);
  $('#btn-limpiar').addEventListener('click', function () {
    if (estado.cola.length &&
        !confirm('Hay ' + estado.cola.length + ' cambio(s) pendientes que se perderán. ' +
                 '¿Continuar?')) { return; }
    if (!confirm('¿Borrar la copia local de catálogo, eventos y pendientes?\n\n' +
                 'Su hoja de cálculo no se toca.')) { return; }
    [LS.cat, LS.ev, LS.cola, LS.fecha].forEach(function (k) {
      try { localStorage.removeItem(k); } catch (e) { /* nada */ }
    });
    if (window.caches && caches.keys) {
      caches.keys().then(function (ks) {
        ks.forEach(function (k) { caches.delete(k); });
      }).catch(function () { /* nada */ });
    }
    estado.catalogo = null; estado.eventos = []; estado.cola = []; estado.sync = '';
    pintarChip(); pintarPanel(); pintarEventos(); pintarCatalogo(); pintarAjustes();
    aviso('Datos locales borrados.', 'bien');
  });

  /* hoja inferior */
  $('#hoja-cerrar').addEventListener('click', cerrarHoja);
  $('#velo').addEventListener('click', cerrarHoja);

  /* conexion */
  window.addEventListener('online', function () {
    pintarChip();
    sincronizar().then(function (n) {
      if (n) { aviso(n + ' cambio(s) enviados al recuperar la conexión.', 'bien'); }
      return cargarEventos(true);
    });
  });
  window.addEventListener('offline', pintarChip);

  /* ---- acciones de la cabecera de la ficha ---- */
  $('#detalle-cab').addEventListener('click', function (ev) {
    if (ev.target.id === 'btn-editar-evento') { hojaEditarEvento(); }
    if (ev.target.id === 'btn-resumen') { hojaResumen(); }
  });

  /* ---- lineas y pagos dentro de la ficha ---- */
  $('#detalle-cuerpo').addEventListener('click', function (ev) {
    if (ev.target.id === 'btn-nueva-linea') { hojaLinea(); return; }
    if (ev.target.id === 'btn-nuevo-pago') { hojaPago(); return; }

    var bl = ev.target.closest('[data-borrar-linea]');
    if (bl) {
      var lid = bl.dataset.borrarLinea;
      var ln = (estado.detalle.lineas || []).filter(function (x) {
        return x.id === lid;
      })[0];
      if (!confirm('¿Borrar la línea «' + (ln ? ln.descripcion : '') + '»?')) { return; }
      escribir('lineas.borrar', { id: lid }, 'Borrar línea')
        .then(function () { aviso('Línea borrada.', 'bien'); return refrescarDetalle(); })
        .catch(function (err) {
          if (err.pendiente) {
            estado.detalle.lineas = estado.detalle.lineas.filter(function (x) {
              return x.id !== lid;
            });
            pintarDetalle(); aviso('Sin conexión: el borrado quedó pendiente.');
            return;
          }
          aviso(err.message, 'mal');
        });
      return;
    }

    var bp = ev.target.closest('[data-borrar-pago]');
    if (bp) {
      var pid = bp.dataset.borrarPago;
      var pa = (estado.detalle.pagos || []).filter(function (x) {
        return x.id === pid;
      })[0];
      if (!confirm('¿Borrar el pago de ' + dinero(pa ? pa.monto : 0) + '?\n\n' +
                   'Se elimina de la hoja y el saldo pendiente vuelve a subir.')) { return; }
      escribir('pagos.borrar', { id: pid }, 'Borrar pago')
        .then(function () { aviso('Pago borrado.', 'bien'); return refrescarDetalle(); })
        .catch(function (err) {
          if (err.pendiente) {
            estado.detalle.pagos = estado.detalle.pagos.filter(function (x) {
              return x.id !== pid;
            });
            recalcularLocal(); pintarDetalle();
            aviso('Sin conexión: el borrado quedó pendiente.');
            return;
          }
          aviso(err.message, 'mal');
        });
    }
  });

  /* ---- lineas del formulario de alta ---- */
  $('#btn-agregar-linea-nueva').addEventListener('click', function () {
    if (!estado.catalogo || !(estado.catalogo.recetas || []).length) {
      aviso('El catálogo todavía no se ha cargado.', 'mal'); return;
    }
    hojaLinea('nuevo');
  });
  $('#nuevo-lineas').addEventListener('click', function (ev) {
    var q = ev.target.closest('[data-quitar-linea]');
    if (!q) { return; }
    estado.nuevasLineas.splice(Number(q.dataset.quitarLinea), 1);
    pintarNuevasLineas();
  });

  /* ---- al elegir un cliente conocido, rellenar lo que ya sabemos ---- */
  $('#form-nuevo').cliente.addEventListener('change', function (ev) {
    var n = String(ev.target.value || '').trim().toLowerCase();
    var c = clientes().filter(function (x) {
      return x.nombre.toLowerCase() === n;
    })[0];
    if (!c) { return; }
    var fn2 = $('#form-nuevo');
    if (!fn2.contacto.value && c.contacto) { fn2.contacto.value = c.contacto; }
    if (!fn2.lugar.value && c.lugar) { fn2.lugar.value = c.lugar; }
    aviso('Cliente conocido: ' + c.eventos + ' evento(s), ' +
          dinero0(c.facturado) + ' facturado.', 'bien');
  });
}

/* Ultimo recurso: borra el programa guardado y vuelve a pedirlo a la red.
   No toca la configuracion ni los pendientes. */
function forzarActualizacion() {
  var b = $('#btn-actualizar');
  if (b) { b.disabled = true; b.textContent = 'Buscando…'; }
  var tareas = [];
  if ('serviceWorker' in navigator) {
    tareas.push(navigator.serviceWorker.getRegistrations().then(function (rs) {
      return Promise.all(rs.map(function (r) { return r.unregister(); }));
    }).catch(function () { return null; }));
  }
  if (window.caches && caches.keys) {
    tareas.push(caches.keys().then(function (ks) {
      return Promise.all(ks.map(function (k) { return caches.delete(k); }));
    }).catch(function () { return null; }));
  }
  Promise.all(tareas).then(function () {
    aviso('Descargando la versión más reciente…', 'bien');
    setTimeout(function () {
      location.replace(location.pathname + '?r=' + Date.now());
    }, 700);
  });
}

/* ------------------------------------------------------------------ ARRANQUE */
function arrancar() {
  var cfg = leerLS(LS.cfg, {});
  estado.url = cfg.url || '';
  estado.token = cfg.token || '';
  estado.usuario = cfg.usuario || '';
  estado.demo = !!cfg.demo;
  estado.catalogo = leerLS(LS.cat, null);
  estado.eventos = leerLS(LS.ev, []);
  estado.cola = leerLS(LS.cola, []);
  estado.sync = leerLS(LS.fecha, '');

  /* Conexion automatica, por orden de prioridad:
       1. lo que ya este guardado en este telefono
       2. un enlace de conexion (?s=...)
       3. las credenciales incrustadas en config.js            */
  var autoconectado = '';
  if (!estado.url || !estado.token) {
    var porEnlace = leerEnlaceConexion();
    var inc = window.SEV_CONFIG || null;
    var fuente = porEnlace ||
      (inc && inc.url && inc.token
        ? { url: inc.url, token: inc.token, usuario: inc.usuario || '' }
        : null);
    if (fuente) {
      estado.url = fuente.url;
      estado.token = fuente.token;
      if (fuente.usuario && !estado.usuario) { estado.usuario = fuente.usuario; }
      estado.demo = false;
      guardarLS(LS.cfg, { url: estado.url, token: estado.token,
                          usuario: estado.usuario, demo: false });
      autoconectado = porEnlace ? 'enlace' : 'incrustada';
    }
  }
  if (leerEnlaceConexion()) { _limpiarDireccion(); }

  /* Sin configurar NO se activa la demostración sola: se lleva al usuario a
     Ajustes. Antes arrancaba en demo y la gente creía estar guardando en su
     hoja cuando en realidad era una simulación. */
  var sinConfigurar = !estado.url && !estado.token && !estado.demo;

  conectarEventos();
  pintarChip();
  pintarBannerDemo();
  pintarPanel();
  pintarEventos();
  pintarAjustes();

  $('#splash').classList.add('oculto');

  if (autoconectado) {
    aviso(autoconectado === 'enlace'
      ? 'Conectado con su hoja. Ya no hace falta escribir nada más.'
      : 'Conectado automáticamente con su hoja.', 'bien');
  }

  if (sinConfigurar) {
    ir('ajustes');
    pintarAjustes();
    $('#ajustes-estado').innerHTML =
      '<strong>Falta conectar la app con su hoja de cálculo.</strong><br>' +
      'Escriba arriba la dirección que termina en /exec y el token, y pulse ' +
      'Guardar. Si solo quiere ver cómo funciona antes de conectarla, marque ' +
      'la casilla de modo demostración: en ese modo nada se guarda en su hoja.';
  }

  cargarCatalogo(false)
    .then(function () { return sincronizar(); })
    .then(function () { return cargarEventos(); })
    .then(function () { pintarCatalogo(); pintarAjustes(); });

  var seguro = location.protocol === 'https:' ||
               location.hostname === 'localhost' ||
               location.hostname === '127.0.0.1';
  if ('serviceWorker' in navigator && seguro) {
    navigator.serviceWorker.register('sw.js').catch(function () { /* opcional */ });
    /* Si entra en servicio una version distinta de la que cargo esta pagina,
       se recarga una sola vez para que el usuario quede en la mas reciente. */
    var yaRecargado = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (yaRecargado) { return; }
      yaRecargado = true;
      location.reload();
    });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', arrancar);
} else {
  arrancar();
}
