/**
 * Puente entre el bot y tu Google. Vive dentro de tu planilla "Base de contactos JPB v2".
 * Lee contactos, conocimiento y horas libres; escribe solo las etiquetas que tú guardas en el panel.
 */
var HORARIO = { dias: [1, 2, 3, 4, 5], desde: 10, hasta: 18, minutos: 60, avisoHoras: 24, maximo: 6 };
var ZONA = 'America/Santiago';
var BASES = ['CNL', 'JPB', 'Por confirmar'];
var ESTADOS = ['Nuevo', 'En conversación', 'Interesado', 'Cliente', 'Ex alumno', 'Frío', 'No contactar', 'Equipo CNL', 'Por clasificar'];

/** Ejecuta esto una vez: pide los permisos y muestra la clave que va en Netlify. */
function configurar() {
  var p = PropertiesService.getScriptProperties();
  if (!p.getProperty('PLANILLA')) p.setProperty('PLANILLA', SpreadsheetApp.getActiveSpreadsheet().getId());
  if (!p.getProperty('CLAVE')) p.setProperty('CLAVE', Utilities.getUuid() + Utilities.getUuid());
  Logger.log('Horas libres de prueba: ' + horasLibres_().join(' | '));
  Logger.log('GOOGLE_PUENTE_CLAVE = ' + p.getProperty('CLAVE'));
}

function doPost(e) {
  var salida;
  try {
    var d = JSON.parse(e.postData.contents);
    var clave = PropertiesService.getScriptProperties().getProperty('CLAVE');
    if (!clave || d.clave !== clave) throw new Error('clave');
    if (d.accion === 'contexto') salida = { ok: true, datos: contexto_(d.telefono) };
    else if (d.accion === 'guardar') salida = { ok: true, datos: guardar_(d) };
    else throw new Error('accion');
  } catch (err) {
    salida = { ok: false, error: String(err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(salida)).setMimeType(ContentService.MimeType.JSON);
}

function hoja_(nombre) {
  var h = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('PLANILLA')).getSheetByName(nombre);
  if (!h) throw new Error('falta la pestaña ' + nombre);
  return h;
}
function filas_(nombre, columnas) {
  var h = hoja_(nombre), n = h.getLastRow() - 1;
  return n > 0 ? h.getRange(2, 1, n, columnas).getDisplayValues() : [];
}
function digitos_(x) { return String(x || '').replace(/\D/g, ''); }

function buscarFila_(filas, tel) {
  if (!tel) return -1;
  for (var i = 0; i < filas.length; i++) if (digitos_(filas[i][1]) === tel) return i;
  for (var j = 0; j < filas.length; j++) if (digitos_(filas[j][14]) === tel) return j;
  return -1;
}

function contacto_(telefono) {
  var tel = digitos_(telefono), filas = filas_('Contactos', 16), i = buscarFila_(filas, tel);
  if (i >= 0) return { origen: 'base', nombre: filas[i][0], estado: filas[i][5], programas: filas[i][6], base: filas[i][7] };
  var congreso = tel ? filas_('Congreso 2023', 2).filter(function (f) { return digitos_(f[1]) === tel; })[0] : null;
  if (congreso) return { origen: 'base', nombre: congreso[0], estado: 'Por clasificar', programas: 'Congreso Educación Diferencial 2023', base: 'JPB' };
  var enAgenda = tel && filas_('Agenda sin clasificar', 1).some(function (f) { return digitos_(f[0]) === tel; });
  return { origen: enAgenda ? 'agenda' : 'nuevo', nombre: '', estado: enAgenda ? 'Por clasificar' : 'Nuevo', programas: '', base: 'Por confirmar' };
}

function contexto_(telefono) {
  var c = contacto_(telefono);
  if (c.origen === 'agenda') return { contacto: c, conocimiento: [], horarios: [] };
  var conocimiento = filas_('Conocimiento del bot', 2)
    .filter(function (f) { return f[0] && f[1] && !/^completar/i.test(f[1].trim()); })
    .map(function (f) { return { tema: f[0], detalle: f[1] }; });
  return { contacto: c, conocimiento: conocimiento, horarios: horasLibres_() };
}

function horasLibres_() {
  var libres = [], ahora = new Date(), minimo = ahora.getTime() + HORARIO.avisoHoras * 3600000, cal = CalendarApp.getDefaultCalendar();
  for (var n = 1; n <= 10 && libres.length < HORARIO.maximo; n++) {
    var fecha = Utilities.formatDate(new Date(ahora.getTime() + n * 86400000), ZONA, 'yyyy-MM-dd');
    var dia = hora_(fecha, 12);
    if (HORARIO.dias.indexOf(Number(Utilities.formatDate(dia, ZONA, 'u')) % 7) < 0) continue;
    var eventos = cal.getEvents(hora_(fecha, 0), hora_(fecha, 23)), delDia = 0;
    for (var h = HORARIO.desde; h + HORARIO.minutos / 60 <= HORARIO.hasta && delDia < 2 && libres.length < HORARIO.maximo; h++) {
      var ini = hora_(fecha, h), fin = new Date(ini.getTime() + HORARIO.minutos * 60000);
      if (ini.getTime() < minimo) continue;
      var ocupado = eventos.some(function (ev) {
        return ev.getMyStatus() !== CalendarApp.GuestStatus.NO && ev.getStartTime() < fin && ev.getEndTime() > ini;
      });
      if (!ocupado) { libres.push(texto_(ini)); delDia++; h += 2; }
    }
  }
  return libres;
}
function hora_(fecha, h) { return Utilities.parseDate(fecha + ' ' + ('0' + h).slice(-2) + ':00', ZONA, 'yyyy-MM-dd HH:mm'); }
function texto_(d) {
  var dias = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  return dias[Number(Utilities.formatDate(d, ZONA, 'u')) % 7] + ' ' + Utilities.formatDate(d, ZONA, 'dd-MM, HH:mm') + ' (hora de Chile)';
}

function guardar_(d) {
  var tel = digitos_(d.telefono);
  if (tel.length < 8 || BASES.indexOf(d.base) < 0 || ESTADOS.indexOf(d.estado) < 0) throw new Error('datos');
  var nombre = String(d.nombre || '').replace(/^[\s=+\-@']+/, '').slice(0, 120);
  if (!nombre) throw new Error('nombre');
  var candado = LockService.getScriptLock();
  candado.waitLock(10000);
  try {
    var h = hoja_('Contactos'), i = buscarFila_(filas_('Contactos', 16), tel);
    if (i >= 0) {
      h.getRange(i + 2, 1).setValue(nombre);
      h.getRange(i + 2, 6).setValue(d.estado);
      h.getRange(i + 2, 8).setValue(d.base);
      return { fila: i + 2, nuevo: false };
    }
    var fila = h.getLastRow() + 1;
    h.getRange(fila, 2).setNumberFormat('@');
    h.getRange(fila, 1, 1, 16).setValues([[nombre, '+' + tel, 'https://wa.me/' + tel, '', '', d.estado, '', d.base, '', '', '', '', '', '', '', 'Bot de WhatsApp']]);
    return { fila: fila, nuevo: true };
  } finally {
    SpreadsheetApp.flush();
    candado.releaseLock();
  }
}
