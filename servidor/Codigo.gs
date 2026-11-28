/**
 * SERVIDOR DE SEGUIMIENTO DE EVENTOS  -  Picaderas y Buffets
 * ===========================================================
 * La hoja de calculo es la base de datos. Este script es el API que la app
 * del celular usa para leer, escribir y borrar informacion.
 *
 * PRIMER USO:
 *   1. Ejecute la funcion  instalar()  una sola vez desde el editor.
 *      Crea todas las pestanas y genera su token de acceso.
 *   2. Implemente > Nueva implementacion > Aplicacion web
 *        Ejecutar como:      Yo
 *        Quien tiene acceso: Cualquier persona
 *   3. Copie la URL que termina en /exec y el token que imprime instalar().
 *
 * SEGURIDAD: el script corre con SU cuenta, por lo que la hoja nunca queda
 * publica. El token es lo unico que autoriza a la app. Si se filtra, ejecute
 * rotarToken() y actualice la app.
 */

// --------------------------------------------------------------------------
// ESQUEMA DE LA BASE DE DATOS (una pestana por tabla)
// --------------------------------------------------------------------------
const ESQUEMA = {
  CONFIG: ['clave', 'valor', 'descripcion'],

  USUARIOS: ['id', 'nombre', 'pin', 'rol', 'activo'],

  CAT_RECETAS: ['cod', 'nombre', 'categoria', 'tipo', 'unidad_rendimiento',
                'rendimiento_base', 'unidades_por_bandeja', 'costo_unitario',
                'precio_sugerido', 'actualizado'],

  CAT_INSUMOS: ['cod', 'nombre', 'categoria', 'unidad', 'costo_vigente',
                'merma', 'costo_neto', 'proveedor', 'actualizado'],

  CAT_RECETA_DET: ['cod_receta', 'cod_insumo', 'nombre_insumo', 'unidad',
                   'cantidad', 'merma', 'costo_neto', 'costo_linea'],

  EVENTOS: ['id', 'numero', 'cliente', 'contacto', 'tipo', 'descripcion',
            'fecha_evento', 'hora', 'lugar', 'personas', 'costo_cotizado',
            'precio_cotizado', 'estado', 'notas', 'creado_por', 'creado_en',
            'actualizado_en'],

  EVENTO_LINEAS: ['id', 'evento_id', 'cod_receta', 'descripcion', 'cantidad',
                  'unidad', 'precio_unitario', 'total'],

  CONSUMOS: ['id', 'evento_id', 'tipo', 'cod', 'descripcion', 'cantidad',
             'unidad', 'costo_unitario', 'total', 'registrado_por',
             'registrado_en'],

  CHECKLIST: ['id', 'evento_id', 'orden', 'tarea', 'hecho', 'hecho_por',
              'hecho_en'],

  PAGOS: ['id', 'evento_id', 'fecha', 'monto', 'metodo', 'nota',
          'registrado_por', 'registrado_en'],

  PLANTILLA_CHECKLIST: ['tipo', 'orden', 'tarea'],

  BITACORA: ['id', 'fecha', 'usuario', 'accion', 'entidad', 'entidad_id',
             'detalle']
};

const ESTADOS = ['Cotizado', 'Confirmado', 'En produccion', 'Montado',
                 'Entregado', 'Cobrado', 'Cancelado'];

const TIPOS_CONSUMO = ['Insumo', 'Mano de obra', 'Transporte', 'Empaques',
                       'Alquiler', 'Otro'];

const METODOS_PAGO = ['Efectivo', 'Transferencia', 'Tarjeta', 'Cheque', 'Otro'];

/* Lo que esta version del servidor sabe hacer. La app lo consulta para
   habilitar o esconder modulos y asi no romperse con servidores viejos. */
const CAPACIDADES = ['pagos', 'lineas', 'editar', 'catalogo_edit', 'config'];

const CONFIG_INICIAL = [
  ['token', '', 'Token de acceso de la app. No lo comparta.'],
  ['negocio', 'Bocadillos Rich Taste', 'Nombre del negocio'],
  ['subtitulo', 'CATERING - PICADERAS - BUFFET - EVENTOS', 'Linea bajo el nombre'],
  ['telefono', '829-817-2026', 'Telefono de cotizaciones'],
  ['instagram', '@bocadillosrt', 'Usuario de Instagram'],
  ['rnc', '', 'RNC del negocio'],
  ['documento', 'COTIZACIÓN / FACTURA', 'Titulo del documento'],
  ['leyenda_fiscal', 'CON COMPROBANTE FISCAL (NCF)', 'Linea bajo el titulo'],
  ['moneda', 'RD$', 'Simbolo de la moneda'],
  ['margen_picadera', '0.20', 'Margen objetivo de picaderas'],
  ['margen_buffet', '0.50', 'Margen objetivo de buffets'],
  ['margen_mixto', '0.35', 'Margen objetivo de servicios mixtos'],
  ['alerta_desvio', '0.05', 'Desvio de costo que dispara alerta (5%)'],
  ['version_catalogo', '', 'Fecha de la ultima carga del catalogo']
];

const PLANTILLAS_INICIALES = [
  ['PICADERA', 1, 'Confirmar cantidad y tipos de picadera con el cliente'],
  ['PICADERA', 2, 'Comprar insumos segun lista de la ficha tecnica'],
  ['PICADERA', 3, 'Registrar consumos reales de la compra'],
  ['PICADERA', 4, 'Preparar y freir'],
  ['PICADERA', 5, 'Montar bandejas y tapar'],
  ['PICADERA', 6, 'Cargar transporte'],
  ['PICADERA', 7, 'Entregar y hacer firmar la recepcion'],
  ['PICADERA', 8, 'Cobrar'],
  ['BUFFET', 1, 'Confirmar menu, cantidad de invitados y hora'],
  ['BUFFET', 2, 'Confirmar personal de cocina y de servicio'],
  ['BUFFET', 3, 'Comprar insumos segun lista de la ficha tecnica'],
  ['BUFFET', 4, 'Registrar consumos reales de la compra'],
  ['BUFFET', 5, 'Produccion en cocina'],
  ['BUFFET', 6, 'Cargar equipos, manteleria y desechables'],
  ['BUFFET', 7, 'Montaje en el lugar'],
  ['BUFFET', 8, 'Servicio'],
  ['BUFFET', 9, 'Desmontaje y recogida de equipos'],
  ['BUFFET', 10, 'Cierre con el cliente y cobro'],
  ['MIXTO', 1, 'Confirmar alcance de picadera y buffet'],
  ['MIXTO', 2, 'Comprar insumos'],
  ['MIXTO', 3, 'Registrar consumos reales'],
  ['MIXTO', 4, 'Produccion'],
  ['MIXTO', 5, 'Montaje'],
  ['MIXTO', 6, 'Servicio y entrega'],
  ['MIXTO', 7, 'Desmontaje'],
  ['MIXTO', 8, 'Cobro']
];

// --------------------------------------------------------------------------
// INSTALACION
// --------------------------------------------------------------------------
function instalar() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const creadas = [];

  Object.keys(ESQUEMA).forEach(function (nombre) {
    let hoja = ss.getSheetByName(nombre);
    if (!hoja) {
      hoja = ss.insertSheet(nombre);
      creadas.push(nombre);
    }
    const cols = ESQUEMA[nombre];
    const actuales = hoja.getLastColumn() > 0
      ? hoja.getRange(1, 1, 1, hoja.getLastColumn()).getValues()[0]
      : [];
    if (actuales.join('|') !== cols.join('|')) {
      hoja.getRange(1, 1, 1, cols.length).setValues([cols]);
    }
    hoja.getRange(1, 1, 1, cols.length)
        .setFontWeight('bold')
        .setBackground('#1B4332')
        .setFontColor('#FFFFFF');
    hoja.setFrozenRows(1);
  });

  // Semillas
  if (_leer('CONFIG').length === 0) {
    _hoja('CONFIG').getRange(2, 1, CONFIG_INICIAL.length, 3)
                   .setValues(CONFIG_INICIAL);
  }
  if (_leer('PLANTILLA_CHECKLIST').length === 0) {
    _hoja('PLANTILLA_CHECKLIST')
      .getRange(2, 1, PLANTILLAS_INICIALES.length, 3)
      .setValues(PLANTILLAS_INICIALES);
  }
  if (_leer('USUARIOS').length === 0) {
    _agregar('USUARIOS', {
      id: _id(), nombre: 'Administracion', pin: '1234',
      rol: 'admin', activo: 'SI'
    });
  }

  let token = _config('token');
  if (!token) {
    token = rotarToken();
  }

  // Quitar la hoja por defecto si quedo vacia
  const h1 = ss.getSheetByName('Hoja 1') || ss.getSheetByName('Sheet1');
  if (h1 && ss.getSheets().length > 1 && h1.getLastRow() === 0) {
    ss.deleteSheet(h1);
  }

  const msg = 'INSTALACION COMPLETA\n\n'
            + 'Pestanas creadas: ' + (creadas.length ? creadas.join(', ') : 'ninguna nueva')
            + '\n\nTOKEN DE ACCESO:\n' + token
            + '\n\nGuarde este token: la app lo necesita para conectarse.';
  Logger.log(msg);
  try { SpreadsheetApp.getUi().alert(msg); } catch (err) { /* sin interfaz */ }
  return token;
}

function rotarToken() {
  const token = Utilities.getUuid().replace(/-/g, '').substring(0, 24);
  _setConfig('token', token);
  Logger.log('Nuevo token: ' + token);
  return token;
}

/** Borra TODOS los datos de seguimiento y deja el catalogo y la config. */
function vaciarSeguimiento() {
  ['EVENTOS', 'EVENTO_LINEAS', 'CONSUMOS', 'CHECKLIST', 'PAGOS', 'BITACORA']
    .forEach(function (t) {
      const hoja = _hoja(t);
      if (hoja.getLastRow() > 1) {
        hoja.deleteRows(2, hoja.getLastRow() - 1);
      }
    });
  Logger.log('Datos de seguimiento borrados.');
}

// --------------------------------------------------------------------------
// PUNTOS DE ENTRADA HTTP
// --------------------------------------------------------------------------
function doGet(e) {
  return _responder(e, (e && e.parameter) ? e.parameter : {});
}

function doPost(e) {
  let cuerpo = {};
  try {
    if (e && e.postData && e.postData.contents) {
      cuerpo = JSON.parse(e.postData.contents);
    }
  } catch (err) {
    return _json({ ok: false, error: 'Cuerpo JSON no valido: ' + err.message });
  }
  return _responder(e, cuerpo);
}

function _responder(e, p) {
  try {
    const accion = String(p.accion || '').trim();
    if (accion === 'ping') {
      return _json({ ok: true, datos: { servidor: 'ok', version: '3.1.0',
                                        capacidades: CAPACIDADES } });
    }
    if (!accion) {
      return _json({ ok: false, error: 'Falta el parametro "accion".' });
    }
    const esperado = _config('token');
    if (!esperado) {
      return _json({ ok: false, error: 'El servidor no tiene token. Ejecute instalar().' });
    }
    if (String(p.token || '') !== String(esperado)) {
      return _json({ ok: false, error: 'Token invalido.' });
    }
    const fn = ACCIONES[accion];
    if (!fn) {
      return _json({ ok: false, error: 'Accion desconocida: ' + accion });
    }
    if (ESCRITURAS.indexOf(accion) >= 0) {
      const lock = LockService.getScriptLock();
      if (!lock.tryLock(25000)) {
        return _json({ ok: false, error: 'El servidor esta ocupado. Intente de nuevo.' });
      }
      try {
        return _json({ ok: true, datos: fn(p) });
      } finally {
        lock.releaseLock();
      }
    }
    return _json({ ok: true, datos: fn(p) });
  } catch (err) {
    return _json({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

// --------------------------------------------------------------------------
// ACCIONES
// --------------------------------------------------------------------------
const ESCRITURAS = [
  'eventos.crear', 'eventos.actualizar', 'eventos.estado', 'eventos.borrar',
  'lineas.crear', 'lineas.borrar',
  'consumos.crear', 'consumos.borrar',
  'checklist.crear', 'checklist.marcar', 'checklist.borrar',
  'pagos.crear', 'pagos.borrar',
  'config.guardar',
  'insumos.crear', 'insumos.actualizar', 'insumos.borrar',
  'recetas.actualizar', 'recetas.linea.guardar', 'recetas.linea.borrar',
  'catalogo.cargar'
];

const ACCIONES = {

  // ---------------- catalogo y configuracion ----------------
  'catalogo': function () {
    const cfg = {};
    _leer('CONFIG').forEach(function (r) {
      if (r.clave && r.clave !== 'token') { cfg[r.clave] = r.valor; }
    });
    return {
      config: cfg,
      capacidades: CAPACIDADES,
      estados: ESTADOS,
      tipos_consumo: TIPOS_CONSUMO,
      metodos_pago: METODOS_PAGO,
      recetas: _leer('CAT_RECETAS'),
      insumos: _leer('CAT_INSUMOS'),
      detalle: _leer('CAT_RECETA_DET'),
      plantillas: _leer('PLANTILLA_CHECKLIST'),
      usuarios: _leer('USUARIOS')
        .filter(function (u) { return String(u.activo).toUpperCase() === 'SI'; })
        .map(function (u) { return { id: u.id, nombre: u.nombre, rol: u.rol }; })
    };
  },

  /** Reemplaza el catalogo completo con lo exportado del Excel. */
  'catalogo.cargar': function (p) {
    const recetas = p.recetas || [];
    const insumos = p.insumos || [];
    if (!recetas.length && !insumos.length) {
      throw new Error('No se recibio ninguna receta ni insumo.');
    }
    const detalle = p.detalle || [];
    if (recetas.length) { _reemplazar('CAT_RECETAS', recetas); }
    if (insumos.length) { _reemplazar('CAT_INSUMOS', insumos); }
    if (detalle.length) { _reemplazar('CAT_RECETA_DET', detalle); }
    _setConfig('version_catalogo', _ahora());
    _bitacora(p, 'catalogo.cargar', 'CATALOGO', '',
              recetas.length + ' recetas, ' + insumos.length + ' insumos y ' +
              detalle.length + ' lineas');
    return { recetas: recetas.length, insumos: insumos.length,
             detalle: detalle.length };
  },

  'usuarios.validar': function (p) {
    const u = _leer('USUARIOS').filter(function (x) {
      return String(x.activo).toUpperCase() === 'SI'
          && String(x.pin) === String(p.pin || '');
    })[0];
    if (!u) { throw new Error('PIN incorrecto.'); }
    return { id: u.id, nombre: u.nombre, rol: u.rol };
  },

  // ---------------- eventos ----------------
  'eventos.listar': function (p) {
    const consumos = _leer('CONSUMOS');
    const checklist = _leer('CHECKLIST');
    const pagos = _leer('PAGOS');
    let eventos = _leer('EVENTOS');
    if (p.estado) {
      eventos = eventos.filter(function (x) { return x.estado === p.estado; });
    }
    if (p.desde) {
      eventos = eventos.filter(function (x) { return String(x.fecha_evento) >= String(p.desde); });
    }
    if (p.hasta) {
      eventos = eventos.filter(function (x) { return String(x.fecha_evento) <= String(p.hasta); });
    }
    if (p.buscar) {
      const q = String(p.buscar).toLowerCase();
      eventos = eventos.filter(function (x) {
        return (String(x.cliente) + ' ' + String(x.numero) + ' ' +
                String(x.descripcion) + ' ' + String(x.lugar)).toLowerCase().indexOf(q) >= 0;
      });
    }
    eventos = eventos.map(function (ev) {
      return _enriquecer(ev, consumos, checklist, pagos);
    });
    eventos.sort(function (a, b) {
      return String(b.fecha_evento).localeCompare(String(a.fecha_evento));
    });
    return { eventos: eventos };
  },

  'eventos.obtener': function (p) {
    const ev = _buscar('EVENTOS', p.id);
    if (!ev) { throw new Error('Evento no encontrado.'); }
    const filtro = function (x) { return x.evento_id === p.id; };
    const consumos = _leer('CONSUMOS').filter(filtro);
    const checklist = _leer('CHECKLIST').filter(filtro)
      .sort(function (a, b) { return Number(a.orden) - Number(b.orden); });
    const pagos = _leer('PAGOS').filter(filtro);
    return {
      evento: _enriquecer(ev, consumos, checklist, pagos),
      lineas: _leer('EVENTO_LINEAS').filter(filtro),
      consumos: consumos.sort(function (a, b) {
        return String(b.registrado_en).localeCompare(String(a.registrado_en));
      }),
      checklist: checklist,
      pagos: pagos.sort(function (a, b) {
        return String(b.fecha).localeCompare(String(a.fecha));
      })
    };
  },

  'eventos.crear': function (p) {
    const d = p.evento || {};
    if (!d.cliente) { throw new Error('Falta el cliente.'); }
    if (!d.fecha_evento) { throw new Error('Falta la fecha del evento.'); }
    const tipo = ESTADOS.indexOf(d.estado) >= 0 ? d.estado : 'Cotizado';
    const ev = {
      id: _id(),
      numero: d.numero || _siguienteNumero(),
      cliente: d.cliente,
      contacto: d.contacto || '',
      tipo: d.tipo || 'PICADERA',
      descripcion: d.descripcion || '',
      fecha_evento: d.fecha_evento,
      hora: d.hora || '',
      lugar: d.lugar || '',
      personas: _num(d.personas),
      costo_cotizado: _num(d.costo_cotizado),
      precio_cotizado: _num(d.precio_cotizado),
      estado: tipo,
      notas: d.notas || '',
      creado_por: p.usuario || '',
      creado_en: _ahora(),
      actualizado_en: _ahora()
    };
    _agregar('EVENTOS', ev);

    // Checklist automatico desde la plantilla del tipo de servicio
    const plantilla = _leer('PLANTILLA_CHECKLIST')
      .filter(function (t) { return String(t.tipo).toUpperCase() === String(ev.tipo).toUpperCase(); })
      .sort(function (a, b) { return Number(a.orden) - Number(b.orden); });
    const filas = plantilla.map(function (t) {
      return { id: _id(), evento_id: ev.id, orden: t.orden, tarea: t.tarea,
               hecho: '', hecho_por: '', hecho_en: '' };
    });
    if (filas.length) { _agregarVarias('CHECKLIST', filas); }

    // Lineas de lo cotizado, si vinieron
    const lineas = (p.lineas || []).map(function (l) {
      return {
        id: _id(), evento_id: ev.id, cod_receta: l.cod_receta || '',
        descripcion: l.descripcion || '', cantidad: _num(l.cantidad),
        unidad: l.unidad || '', precio_unitario: _num(l.precio_unitario),
        total: _num(l.total) || (_num(l.cantidad) * _num(l.precio_unitario))
      };
    });
    if (lineas.length) { _agregarVarias('EVENTO_LINEAS', lineas); }

    _bitacora(p, 'crear', 'EVENTO', ev.id, ev.numero + ' - ' + ev.cliente);
    return { id: ev.id, numero: ev.numero, tareas: filas.length, lineas: lineas.length };
  },

  'eventos.actualizar': function (p) {
    const ev = _buscar('EVENTOS', p.id);
    if (!ev) { throw new Error('Evento no encontrado.'); }
    const cambios = p.cambios || {};
    const permitidos = ['numero', 'cliente', 'contacto', 'tipo', 'descripcion',
                        'fecha_evento', 'hora', 'lugar', 'personas',
                        'costo_cotizado', 'precio_cotizado', 'notas'];
    const aplicar = {};
    permitidos.forEach(function (k) {
      if (Object.prototype.hasOwnProperty.call(cambios, k)) {
        aplicar[k] = ['personas', 'costo_cotizado', 'precio_cotizado'].indexOf(k) >= 0
          ? _num(cambios[k]) : cambios[k];
      }
    });
    aplicar.actualizado_en = _ahora();
    _actualizar('EVENTOS', p.id, aplicar);
    _bitacora(p, 'actualizar', 'EVENTO', p.id, Object.keys(aplicar).join(', '));
    return { id: p.id, campos: Object.keys(aplicar).length - 1 };
  },

  'eventos.estado': function (p) {
    if (ESTADOS.indexOf(p.estado) < 0) {
      throw new Error('Estado no valido: ' + p.estado);
    }
    const ev = _buscar('EVENTOS', p.id);
    if (!ev) { throw new Error('Evento no encontrado.'); }
    _actualizar('EVENTOS', p.id, { estado: p.estado, actualizado_en: _ahora() });
    _bitacora(p, 'estado', 'EVENTO', p.id, ev.estado + ' -> ' + p.estado);
    return { id: p.id, estado: p.estado };
  },

  'eventos.borrar': function (p) {
    const ev = _buscar('EVENTOS', p.id);
    if (!ev) { throw new Error('Evento no encontrado.'); }
    _borrar('EVENTOS', p.id);
    ['EVENTO_LINEAS', 'CONSUMOS', 'CHECKLIST', 'PAGOS'].forEach(function (t) {
      _borrarPorEvento(t, p.id);
    });
    _bitacora(p, 'borrar', 'EVENTO', p.id, ev.numero + ' - ' + ev.cliente);
    return { id: p.id, borrado: true };
  },

  // ---------------- lineas cotizadas ----------------
  'lineas.crear': function (p) {
    const d = p.linea || {};
    if (!d.evento_id) { throw new Error('Falta el evento.'); }
    const l = {
      id: _id(), evento_id: d.evento_id, cod_receta: d.cod_receta || '',
      descripcion: d.descripcion || '', cantidad: _num(d.cantidad),
      unidad: d.unidad || '', precio_unitario: _num(d.precio_unitario),
      total: _num(d.total) || (_num(d.cantidad) * _num(d.precio_unitario))
    };
    _agregar('EVENTO_LINEAS', l);
    _bitacora(p, 'crear', 'LINEA', l.id, l.descripcion);
    return l;
  },

  'lineas.borrar': function (p) {
    _borrar('EVENTO_LINEAS', p.id);
    _bitacora(p, 'borrar', 'LINEA', p.id, '');
    return { id: p.id, borrado: true };
  },

  // ---------------- consumos reales ----------------
  'consumos.crear': function (p) {
    const d = p.consumo || {};
    if (!d.evento_id) { throw new Error('Falta el evento.'); }
    if (!d.descripcion && !d.cod) { throw new Error('Falta la descripcion del consumo.'); }
    const c = {
      id: _id(), evento_id: d.evento_id,
      tipo: TIPOS_CONSUMO.indexOf(d.tipo) >= 0 ? d.tipo : 'Otro',
      cod: d.cod || '', descripcion: d.descripcion || '',
      cantidad: _num(d.cantidad), unidad: d.unidad || '',
      costo_unitario: _num(d.costo_unitario),
      total: _num(d.total) || (_num(d.cantidad) * _num(d.costo_unitario)),
      registrado_por: p.usuario || '', registrado_en: _ahora()
    };
    _agregar('CONSUMOS', c);
    _bitacora(p, 'crear', 'CONSUMO', c.id,
              c.descripcion + ' = ' + c.total);
    return c;
  },

  'consumos.borrar': function (p) {
    const c = _buscar('CONSUMOS', p.id);
    _borrar('CONSUMOS', p.id);
    _bitacora(p, 'borrar', 'CONSUMO', p.id, c ? c.descripcion : '');
    return { id: p.id, borrado: true };
  },

  // ---------------- checklist ----------------
  'checklist.crear': function (p) {
    const d = p.tarea || {};
    if (!d.evento_id || !d.tarea) { throw new Error('Falta el evento o la tarea.'); }
    const existentes = _leer('CHECKLIST')
      .filter(function (x) { return x.evento_id === d.evento_id; });
    const t = {
      id: _id(), evento_id: d.evento_id,
      orden: _num(d.orden) || (existentes.length + 1),
      tarea: d.tarea, hecho: '', hecho_por: '', hecho_en: ''
    };
    _agregar('CHECKLIST', t);
    return t;
  },

  'checklist.marcar': function (p) {
    const hecho = (p.hecho === true || String(p.hecho).toUpperCase() === 'SI');
    _actualizar('CHECKLIST', p.id, {
      hecho: hecho ? 'SI' : '',
      hecho_por: hecho ? (p.usuario || '') : '',
      hecho_en: hecho ? _ahora() : ''
    });
    return { id: p.id, hecho: hecho };
  },

  'checklist.borrar': function (p) {
    _borrar('CHECKLIST', p.id);
    return { id: p.id, borrado: true };
  },

  /* Guarda parametros del negocio (nombre, telefono, instagram...). El token
     nunca se puede cambiar por aqui. */
  'config.guardar': function (p) {
    const c = p.cambios || {};
    let n = 0;
    Object.keys(c).forEach(function (k) {
      if (k === 'token') { return; }
      _setConfig(k, c[k]);
      n++;
    });
    _bitacora(p, 'actualizar', 'CONFIG', '', Object.keys(c).join(', '));
    const out = {};
    _leer('CONFIG').forEach(function (r) {
      if (r.clave && r.clave !== 'token') { out[r.clave] = r.valor; }
    });
    return { guardados: n, config: out };
  },

  // ---------------- edicion del catalogo ----------------
  'insumos.crear': function (p) {
    const d = p.insumo || {};
    const cod = String(d.cod || '').trim();
    if (!cod) { throw new Error('Falta el codigo del insumo.'); }
    if (!d.nombre) { throw new Error('Falta el nombre del insumo.'); }
    if (_filaPorClave('CAT_INSUMOS', 'cod', cod) > 0) {
      throw new Error('Ya existe un insumo con el codigo ' + cod + '.');
    }
    _agregar('CAT_INSUMOS', {
      cod: cod, nombre: d.nombre, categoria: d.categoria || 'OTROS',
      unidad: d.unidad || 'Unidad', costo_vigente: _num(d.costo_vigente),
      merma: _num(d.merma), costo_neto: 0,
      proveedor: d.proveedor || '', actualizado: _hoyISO()
    });
    const r = _recalcularCatalogo();
    _bitacora(p, 'crear', 'INSUMO', cod, d.nombre + ' = ' + _num(d.costo_vigente));
    return r;
  },

  'insumos.actualizar': function (p) {
    const cod = String(p.cod || '').trim();
    const fila = _filaPorClave('CAT_INSUMOS', 'cod', cod);
    if (fila < 0) { throw new Error('No existe el insumo ' + cod + '.'); }
    const c = p.cambios || {};
    const permitidos = ['nombre', 'categoria', 'unidad', 'costo_vigente',
                        'merma', 'proveedor'];
    const hoja = _hoja('CAT_INSUMOS');
    const cols = ESQUEMA.CAT_INSUMOS;
    permitidos.forEach(function (k) {
      if (!Object.prototype.hasOwnProperty.call(c, k)) { return; }
      const v = (k === 'costo_vigente' || k === 'merma') ? _num(c[k]) : c[k];
      hoja.getRange(fila, cols.indexOf(k) + 1).setValue(v);
    });
    hoja.getRange(fila, cols.indexOf('actualizado') + 1).setValue(_hoyISO());
    const r = _recalcularCatalogo();
    _bitacora(p, 'actualizar', 'INSUMO', cod, Object.keys(c).join(', '));
    return r;
  },

  'insumos.borrar': function (p) {
    const cod = String(p.cod || '').trim();
    const fila = _filaPorClave('CAT_INSUMOS', 'cod', cod);
    if (fila < 0) { throw new Error('No existe el insumo ' + cod + '.'); }
    const usos = _leer('CAT_RECETA_DET').filter(function (d) {
      return d.cod_insumo === cod;
    });
    if (usos.length && !p.forzar) {
      throw new Error('Ese insumo se usa en ' + usos.length +
                      ' receta(s). Quitelo de las recetas primero, o confirme ' +
                      'para borrarlo de todas.');
    }
    if (usos.length) { _borrarLineasPor('cod_insumo', cod); }
    _borrarFilaSegura(_hoja('CAT_INSUMOS'), fila);
    const r = _recalcularCatalogo();
    _bitacora(p, 'borrar', 'INSUMO', cod, usos.length + ' linea(s) afectadas');
    return r;
  },

  'recetas.actualizar': function (p) {
    const cod = String(p.cod || '').trim();
    const fila = _filaPorClave('CAT_RECETAS', 'cod', cod);
    if (fila < 0) { throw new Error('No existe la receta ' + cod + '.'); }
    const c = p.cambios || {};
    const permitidos = ['nombre', 'categoria', 'tipo', 'unidad_rendimiento',
                        'rendimiento_base', 'unidades_por_bandeja'];
    const hoja = _hoja('CAT_RECETAS');
    const cols = ESQUEMA.CAT_RECETAS;
    permitidos.forEach(function (k) {
      if (!Object.prototype.hasOwnProperty.call(c, k)) { return; }
      const v = (k === 'rendimiento_base' || k === 'unidades_por_bandeja')
        ? _num(c[k]) : c[k];
      hoja.getRange(fila, cols.indexOf(k) + 1).setValue(v);
    });
    const r = _recalcularCatalogo();
    _bitacora(p, 'actualizar', 'RECETA', cod, Object.keys(c).join(', '));
    return r;
  },

  'recetas.linea.guardar': function (p) {
    const rec = String(p.cod_receta || '').trim();
    const ins = String(p.cod_insumo || '').trim();
    if (!rec || !ins) { throw new Error('Falta la receta o el insumo.'); }
    if (_filaPorClave('CAT_RECETAS', 'cod', rec) < 0) {
      throw new Error('No existe la receta ' + rec + '.');
    }
    if (_filaPorClave('CAT_INSUMOS', 'cod', ins) < 0) {
      throw new Error('No existe el insumo ' + ins + '.');
    }
    const cant = _num(p.cantidad);
    if (cant <= 0) { throw new Error('La cantidad debe ser mayor que cero.'); }
    const fila = _filaLinea(rec, ins);
    if (fila > 0) {
      _hoja('CAT_RECETA_DET')
        .getRange(fila, ESQUEMA.CAT_RECETA_DET.indexOf('cantidad') + 1)
        .setValue(cant);
    } else {
      _agregar('CAT_RECETA_DET', {
        cod_receta: rec, cod_insumo: ins, nombre_insumo: '', unidad: '',
        cantidad: cant, merma: 0, costo_neto: 0, costo_linea: 0
      });
    }
    const r = _recalcularCatalogo();
    _bitacora(p, fila > 0 ? 'actualizar' : 'crear', 'RECETA_LINEA',
              rec + '/' + ins, 'cantidad ' + cant);
    return r;
  },

  'recetas.linea.borrar': function (p) {
    const fila = _filaLinea(String(p.cod_receta || ''), String(p.cod_insumo || ''));
    if (fila < 0) { throw new Error('Esa linea no existe en la receta.'); }
    _borrarFilaSegura(_hoja('CAT_RECETA_DET'), fila);
    const r = _recalcularCatalogo();
    _bitacora(p, 'borrar', 'RECETA_LINEA', p.cod_receta + '/' + p.cod_insumo, '');
    return r;
  },

  // ---------------- pagos y cobros ----------------
  'pagos.crear': function (p) {
    const d = p.pago || {};
    if (!d.evento_id) { throw new Error('Falta el evento.'); }
    if (_num(d.monto) <= 0) { throw new Error('El monto debe ser mayor que cero.'); }
    const pg = {
      id: _id(), evento_id: d.evento_id,
      fecha: d.fecha || _hoyISO(), monto: _num(d.monto),
      metodo: METODOS_PAGO.indexOf(d.metodo) >= 0 ? d.metodo : 'Otro',
      nota: d.nota || '',
      registrado_por: p.usuario || '', registrado_en: _ahora()
    };
    _agregar('PAGOS', pg);
    _bitacora(p, 'crear', 'PAGO', pg.id, pg.metodo + ' = ' + pg.monto);
    return pg;
  },

  'pagos.borrar': function (p) {
    const pg = _buscar('PAGOS', p.id);
    _borrar('PAGOS', p.id);
    _bitacora(p, 'borrar', 'PAGO', p.id, pg ? String(pg.monto) : '');
    return { id: p.id, borrado: true };
  },

  // ---------------- resumen para el panel ----------------
  'resumen': function () {
    const eventos = _leer('EVENTOS');
    const consumos = _leer('CONSUMOS');
    const checklist = _leer('CHECKLIST');
    const pagos = _leer('PAGOS');
    const vivos = eventos.filter(function (e) { return e.estado !== 'Cancelado'; });
    const enr = vivos.map(function (e) {
      return _enriquecer(e, consumos, checklist, pagos);
    });

    const suma = function (arr, campo) {
      return arr.reduce(function (a, x) { return a + _num(x[campo]); }, 0);
    };
    const porEstado = {};
    ESTADOS.forEach(function (s) {
      porEstado[s] = eventos.filter(function (e) { return e.estado === s; }).length;
    });
    const cerrados = enr.filter(function (e) {
      return ['Entregado', 'Cobrado'].indexOf(e.estado) >= 0;
    });
    const hoy = _hoyISO();
    return {
      total_eventos: eventos.length,
      por_estado: porEstado,
      proximos: enr.filter(function (e) {
        return String(e.fecha_evento) >= hoy
            && ['Cotizado', 'Confirmado', 'En produccion'].indexOf(e.estado) >= 0;
      }).length,
      precio_cotizado: suma(enr, 'precio_cotizado'),
      costo_cotizado: suma(enr, 'costo_cotizado'),
      costo_real: suma(enr, 'costo_real'),
      margen_cotizado: suma(enr, 'precio_cotizado') > 0
        ? (suma(enr, 'precio_cotizado') - suma(enr, 'costo_cotizado')) / suma(enr, 'precio_cotizado')
        : 0,
      margen_real_cerrados: suma(cerrados, 'precio_cotizado') > 0
        ? (suma(cerrados, 'precio_cotizado') - suma(cerrados, 'costo_real')) / suma(cerrados, 'precio_cotizado')
        : 0,
      eventos_con_desvio: enr.filter(function (e) { return e.alerta_desvio; }).length,
      cobrado: suma(enr, 'pagado'),
      por_cobrar: suma(enr, 'precio_cotizado') - suma(enr, 'pagado'),
      eventos_con_saldo: enr.filter(function (e) { return e.alerta_saldo; }).length,
      capacidades: CAPACIDADES,
      version_catalogo: _config('version_catalogo')
    };
  },

  'bitacora': function (p) {
    const lim = _num(p.limite) || 100;
    const b = _leer('BITACORA');
    return { registros: b.slice(Math.max(0, b.length - lim)).reverse() };
  }
};

// --------------------------------------------------------------------------
// CALCULOS DERIVADOS
// --------------------------------------------------------------------------
function _enriquecer(ev, consumos, checklist, pagos) {
  const mios = consumos.filter(function (c) { return c.evento_id === ev.id; });
  const tareas = checklist.filter(function (c) { return c.evento_id === ev.id; });
  const cobros = (pagos || []).filter(function (c) { return c.evento_id === ev.id; });
  const costoReal = mios.reduce(function (a, c) { return a + _num(c.total); }, 0);
  const precio = _num(ev.precio_cotizado);
  const costoCot = _num(ev.costo_cotizado);
  const hechas = tareas.filter(function (t) {
    return String(t.hecho).toUpperCase() === 'SI';
  }).length;
  const umbral = Number(_config('alerta_desvio') || 0.05);

  const o = {};
  Object.keys(ev).forEach(function (k) { o[k] = ev[k]; });
  o.costo_real = costoReal;
  o.consumos_registrados = mios.length;
  o.desvio_costo = costoReal - costoCot;
  o.desvio_pct = costoCot > 0 ? (costoReal - costoCot) / costoCot : 0;
  o.margen_cotizado = precio > 0 ? (precio - costoCot) / precio : 0;
  o.margen_real = precio > 0 ? (precio - costoReal) / precio : 0;
  o.ganancia_real = precio - costoReal;
  o.tareas_total = tareas.length;
  o.tareas_hechas = hechas;
  o.avance = tareas.length > 0 ? hechas / tareas.length : 0;
  o.alerta_desvio = costoCot > 0 && costoReal > costoCot * (1 + umbral);
  o.alerta_sin_consumos = ['Entregado', 'Cobrado'].indexOf(ev.estado) >= 0
                          && mios.length === 0;

  const pagado = cobros.reduce(function (a, c) { return a + _num(c.monto); }, 0);
  o.pagado = pagado;
  o.pagos_registrados = cobros.length;
  o.saldo = precio - pagado;
  o.pagado_pct = precio > 0 ? pagado / precio : 0;
  o.alerta_saldo = ['Entregado', 'Cobrado'].indexOf(ev.estado) >= 0
                   && precio > 0 && pagado + 0.01 < precio;
  return o;
}

function _siguienteNumero() {
  const anio = new Date().getFullYear();
  const pref = 'EV-' + anio + '-';
  const nums = _leer('EVENTOS')
    .map(function (e) { return String(e.numero || ''); })
    .filter(function (n) { return n.indexOf(pref) === 0; })
    .map(function (n) { return parseInt(n.substring(pref.length), 10) || 0; });
  const max = nums.length ? Math.max.apply(null, nums) : 0;
  return pref + ('00' + (max + 1)).slice(-3);
}

// --------------------------------------------------------------------------
// ACCESO A LA HOJA
// --------------------------------------------------------------------------
function _hoja(nombre) {
  const h = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nombre);
  if (!h) { throw new Error('Falta la pestana "' + nombre + '". Ejecute instalar().'); }
  return h;
}

function _leer(nombre) {
  const h = _hoja(nombre);
  if (h.getLastRow() < 2) { return []; }
  const cols = ESQUEMA[nombre];
  const datos = h.getRange(2, 1, h.getLastRow() - 1, cols.length).getValues();
  const salida = [];
  for (let i = 0; i < datos.length; i++) {
    const fila = datos[i];
    let vacia = true;
    for (let j = 0; j < fila.length; j++) {
      if (fila[j] !== '' && fila[j] !== null) { vacia = false; break; }
    }
    if (vacia) { continue; }
    const o = {};
    for (let j = 0; j < cols.length; j++) {
      o[cols[j]] = _normalizar(fila[j]);
    }
    salida.push(o);
  }
  return salida;
}

function _normalizar(v) {
  if (v instanceof Date) {
    return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return v;
}

function _fila(nombre, obj) {
  return ESQUEMA[nombre].map(function (c) {
    return Object.prototype.hasOwnProperty.call(obj, c) && obj[c] !== undefined
      ? obj[c] : '';
  });
}

function _agregar(nombre, obj) {
  _hoja(nombre).appendRow(_fila(nombre, obj));
}

function _agregarVarias(nombre, objs) {
  if (!objs.length) { return; }
  const h = _hoja(nombre);
  const filas = objs.map(function (o) { return _fila(nombre, o); });
  h.getRange(h.getLastRow() + 1, 1, filas.length, ESQUEMA[nombre].length)
   .setValues(filas);
}

/* Reescribe una tabla SIN borrar filas: Google Sheets no deja eliminar todas
   las filas no inmovilizadas de una hoja, y al repetir el recalculo la hoja
   quedaba justo con las filas de datos y fallaba. Se limpia y se vuelve a
   escribir, agregando filas solo si hacen falta. */
function _reemplazar(nombre, objs) {
  const h = _hoja(nombre);
  const ncols = ESQUEMA[nombre].length;
  const ultima = h.getLastRow();
  if (ultima > 1) {
    h.getRange(2, 1, ultima - 1, ncols).clearContent();
  }
  if (!objs.length) { return; }
  const necesarias = objs.length + 1;
  if (h.getMaxRows() < necesarias) {
    h.insertRowsAfter(h.getMaxRows(), necesarias - h.getMaxRows());
  }
  const filas = objs.map(function (o) { return _fila(nombre, o); });
  h.getRange(2, 1, filas.length, ncols).setValues(filas);
}

/* Borra una fila, salvo que sea la unica que queda: en ese caso la vacia. */
function _borrarFilaSegura(h, fila) {
  if (h.getMaxRows() <= 2) {
    h.getRange(fila, 1, 1, ESQUEMA_COLS(h.getName())).clearContent();
  } else {
    h.deleteRow(fila);
  }
}

function ESQUEMA_COLS(nombre) {
  return (ESQUEMA[nombre] || []).length || 1;
}

function _indiceFila(nombre, id) {
  const h = _hoja(nombre);
  if (h.getLastRow() < 2) { return -1; }
  const ids = h.getRange(2, 1, h.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) { return i + 2; }
  }
  return -1;
}

function _buscar(nombre, id) {
  const r = _leer(nombre).filter(function (x) { return String(x.id) === String(id); });
  return r.length ? r[0] : null;
}

function _actualizar(nombre, id, cambios) {
  const fila = _indiceFila(nombre, id);
  if (fila < 0) { throw new Error('Registro no encontrado en ' + nombre + ': ' + id); }
  const cols = ESQUEMA[nombre];
  const h = _hoja(nombre);
  Object.keys(cambios).forEach(function (k) {
    const c = cols.indexOf(k);
    if (c >= 0) { h.getRange(fila, c + 1).setValue(cambios[k]); }
  });
}

function _borrar(nombre, id) {
  const fila = _indiceFila(nombre, id);
  if (fila < 0) { throw new Error('Registro no encontrado en ' + nombre + ': ' + id); }
  _borrarFilaSegura(_hoja(nombre), fila);
}

function _borrarPorEvento(nombre, eventoId) {
  const h = _hoja(nombre);
  if (h.getLastRow() < 2) { return; }
  const col = ESQUEMA[nombre].indexOf('evento_id') + 1;
  if (col <= 0) { return; }
  const vals = h.getRange(2, col, h.getLastRow() - 1, 1).getValues();
  for (let i = vals.length - 1; i >= 0; i--) {
    if (String(vals[i][0]) === String(eventoId)) { _borrarFilaSegura(h, i + 2); }
  }
}

/* Busca una fila por el valor de una columna cualquiera. */
function _filaPorClave(nombre, columna, valor) {
  const h = _hoja(nombre);
  if (h.getLastRow() < 2) { return -1; }
  const c = ESQUEMA[nombre].indexOf(columna) + 1;
  if (c <= 0) { return -1; }
  const vals = h.getRange(2, c, h.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < vals.length; i++) {
    if (String(vals[i][0]).trim() === String(valor).trim()) { return i + 2; }
  }
  return -1;
}

/* Fila de una linea de receta, que se identifica por dos columnas. */
function _filaLinea(rec, ins) {
  const h = _hoja('CAT_RECETA_DET');
  if (h.getLastRow() < 2) { return -1; }
  const vals = h.getRange(2, 1, h.getLastRow() - 1, 2).getValues();
  for (let i = 0; i < vals.length; i++) {
    if (String(vals[i][0]).trim() === rec.trim() &&
        String(vals[i][1]).trim() === ins.trim()) { return i + 2; }
  }
  return -1;
}

function _borrarLineasPor(columna, valor) {
  const h = _hoja('CAT_RECETA_DET');
  if (h.getLastRow() < 2) { return; }
  const c = ESQUEMA.CAT_RECETA_DET.indexOf(columna) + 1;
  const vals = h.getRange(2, c, h.getLastRow() - 1, 1).getValues();
  for (let i = vals.length - 1; i >= 0; i--) {
    if (String(vals[i][0]).trim() === String(valor).trim()) { _borrarFilaSegura(h, i + 2); }
  }
}

/* Rehace todos los costos del catalogo con las mismas reglas del Excel:
     costo neto    = costo de compra / (1 - merma)
     costo receta  = suma de (cantidad x costo neto)
     costo unitario= costo receta / rendimiento base
     precio        = costo unitario / (1 - margen de su categoria)
   Se ejecuta despues de cualquier cambio, para que nada quede desfasado. */
function _recalcularCatalogo() {
  const insumos = _leer('CAT_INSUMOS');
  const porCod = {};
  insumos.forEach(function (i) {
    const merma = Math.min(Math.max(_num(i.merma), 0), 0.95);
    i.merma = merma;
    i.costo_neto = Math.round(_num(i.costo_vigente) / (1 - merma) * 10000) / 10000;
    porCod[String(i.cod).trim()] = i;
  });
  _reemplazar('CAT_INSUMOS', insumos);

  const det = _leer('CAT_RECETA_DET');
  const totales = {};
  det.forEach(function (d) {
    const i = porCod[String(d.cod_insumo).trim()] || {};
    d.nombre_insumo = i.nombre || d.nombre_insumo || '';
    d.unidad = i.unidad || d.unidad || '';
    d.merma = _num(i.merma);
    d.costo_neto = _num(i.costo_neto);
    d.costo_linea = Math.round(_num(d.cantidad) * _num(i.costo_neto) * 10000) / 10000;
    totales[d.cod_receta] = (totales[d.cod_receta] || 0) + d.costo_linea;
  });
  _reemplazar('CAT_RECETA_DET', det);

  const mg = {
    PICADERA: Number(_config('margen_picadera') || 0.2),
    BUFFET: Number(_config('margen_buffet') || 0.5),
    MIXTO: Number(_config('margen_mixto') || 0.35)
  };
  const recetas = _leer('CAT_RECETAS');
  recetas.forEach(function (r) {
    const total = totales[String(r.cod).trim()] || 0;
    const rend = _num(r.rendimiento_base);
    const unit = rend > 0 ? total / rend : 0;
    const cat = String(r.categoria).toUpperCase();
    const m = mg[cat] === undefined ? mg.PICADERA : mg[cat];
    r.costo_unitario = Math.round(unit * 10000) / 10000;
    r.precio_sugerido = m < 1 ? Math.round(unit / (1 - m) * 100) / 100 : 0;
    r.actualizado = _hoyISO();
  });
  _reemplazar('CAT_RECETAS', recetas);

  _setConfig('version_catalogo', _ahora());
  return { insumos: insumos.length, recetas: recetas.length, lineas: det.length };
}

// --------------------------------------------------------------------------
// CONFIG, BITACORA Y UTILIDADES
// --------------------------------------------------------------------------
function _config(clave) {
  const r = _leer('CONFIG').filter(function (x) { return x.clave === clave; });
  return r.length ? r[0].valor : '';
}

function _setConfig(clave, valor) {
  const h = _hoja('CONFIG');
  const n = Math.max(0, h.getLastRow() - 1);
  if (n > 0) {
    const claves = h.getRange(2, 1, n, 1).getValues();
    for (let i = 0; i < claves.length; i++) {
      if (String(claves[i][0]) === clave) {
        h.getRange(i + 2, 2).setValue(valor);
        return;
      }
    }
  }
  h.appendRow([clave, valor, '']);
}

function _bitacora(p, accion, entidad, entidadId, detalle) {
  try {
    _agregar('BITACORA', {
      id: _id(), fecha: _ahora(), usuario: (p && p.usuario) || '',
      accion: accion, entidad: entidad, entidad_id: entidadId,
      detalle: detalle || ''
    });
  } catch (err) { /* la bitacora nunca debe tumbar la operacion */ }
}

function _id() {
  return Utilities.getUuid().replace(/-/g, '').substring(0, 12);
}

function _ahora() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(),
                              "yyyy-MM-dd'T'HH:mm:ss");
}

function _hoyISO() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

function _num(v) {
  if (v === '' || v === null || v === undefined) { return 0; }
  const n = Number(String(v).replace(/,/g, ''));
  return isNaN(n) ? 0 : n;
}

function _json(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// --------------------------------------------------------------------------
// PRUEBA RAPIDA DESDE EL EDITOR
// --------------------------------------------------------------------------
function probar() {
  const t = _config('token');
  const r1 = _responder(null, { accion: 'resumen', token: t });
  Logger.log('resumen -> ' + r1.getContent());
  const r2 = _responder(null, { accion: 'eventos.listar', token: t });
  Logger.log('eventos.listar -> ' + r2.getContent());
  const r3 = _responder(null, { accion: 'catalogo', token: t });
  Logger.log('catalogo -> ' + r3.getContent().substring(0, 400) + ' ...');
}
