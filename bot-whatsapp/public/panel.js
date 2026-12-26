const $ = (s) => document.querySelector(s)
const BASES = ['CNL', 'JPB', 'Por confirmar']
const ESTADOS = ['Nuevo', 'En conversación', 'Interesado', 'Cliente', 'Ex alumno', 'Frío', 'No contactar', 'Equipo CNL', 'Por clasificar']
let todas = []
let abierta = null
let filtro = 'Por responder'
let ocupado = false
/** Lo que JPB va escribiendo, para no perderlo al actualizar. */
const textos = new Map()

// Todo el contenido se pone como texto, nunca como HTML.
function el(etiqueta, props = {}, ...hijos) {
  const e = document.createElement(etiqueta)
  for (const [k, v] of Object.entries(props)) k.startsWith('on') || k in e ? (e[k] = v) : e.setAttribute(k, v)
  e.append(...hijos.filter((h) => h !== null && h !== undefined && h !== false))
  return e
}
const hora = (ts) => new Date(ts).toLocaleString('es-CL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const nombre = (c) => c.contacto?.nombre || c.perfil || c.telefono || 'Sin nombre'
const base = (c) => c.contacto?.base ?? 'Por confirmar'

let reloj
function avisar(t) {
  $('#aviso').textContent = t
  $('#aviso').hidden = false
  clearTimeout(reloj)
  reloj = setTimeout(() => ($('#aviso').hidden = true), 6000)
}

async function pedir(ruta, cuerpo) {
  const r = await fetch(ruta, cuerpo && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) })
  const j = await r.json().catch(() => ({ error: 'No hubo respuesta. Intenta de nuevo.' }))
  if (r.status === 401 && ruta !== '/api/entrar') { $('#panel').hidden = true; $('#entrada').hidden = false }
  if (!r.ok) throw new Error(j.error)
  return j
}

async function cargar() {
  const { conversaciones } = await pedir('/api/conversaciones')
  const antes = JSON.stringify(todas.find((c) => c.id === abierta))
  todas = conversaciones
  $('#entrada').hidden = true
  $('#panel').hidden = false
  pintarLista()
  if (abierta && JSON.stringify(todas.find((c) => c.id === abierta)) !== antes) pintarDetalle()
}

const FILTROS = {
  'Por responder': (c) => !c.apartada && c.pendiente && c.contacto?.estado !== 'No contactar',
  CNL: (c) => !c.apartada && base(c) === 'CNL',
  JPB: (c) => !c.apartada && base(c) === 'JPB',
  'Sin etiqueta': (c) => !c.apartada && base(c) === 'Por confirmar',
  Apartadas: (c) => c.apartada,
  Todas: (c) => !c.apartada,
}

const chip = (c) => el('span', { className: `etiqueta ${base(c) === 'Por confirmar' ? 'duda' : base(c)}` }, base(c) === 'Por confirmar' ? 'Sin etiqueta' : base(c))

function pintarLista() {
  $('#filtros').replaceChildren(...Object.entries(FILTROS).map(([n, f]) =>
    el('button', { type: 'button', 'aria-pressed': String(n === filtro), onclick: () => { filtro = n; pintarLista() } }, `${n} ${todas.filter(f).length}`)))
  const visibles = todas.filter(FILTROS[filtro])
  $('#conversaciones').replaceChildren(...(visibles.length ? visibles.map((c) => el('li', {},
    el('button', { type: 'button', 'aria-current': String(c.id === abierta), onclick: () => abrir(c.id) },
      el('span', { className: 'fila' }, el('strong', {}, nombre(c)), !c.apartada && chip(c)),
      el('span', { className: 'previa' }, c.apartada ? 'Apartada: no guardo sus mensajes' : c.mensajes.at(-1)?.texto ?? ''),
      el('span', { className: 'fila nota' }, el('span', {}, hora(c.ts)),
        c.borrador?.urgente ? el('span', { className: 'alerta' }, 'Urgente') : el('span', {}, c.borrador ? 'Borrador listo' : c.aviso ? 'Revisar' : ''))))) : [el('li', {}, el('p', { className: 'nota tarjeta' }, 'Nada por aquí.'))]))
}

function abrir(id) {
  abierta = id
  $('#panel').classList.add('abierta')
  pintarLista()
  pintarDetalle()
  $('#detalle').scrollTop = 0
  const c = todas.find((x) => x.id === id)
  // Si el borrador no alcanzó a prepararse solo, lo pido al abrir.
  if (c && FILTROS['Por responder'](c) && !c.borrador && !c.aviso && !['Cliente', 'Equipo CNL'].includes(c.contacto?.estado)) accion({ accion: 'preparar', id })
}

async function accion(cuerpo, listo) {
  if (ocupado) return
  ocupado = true
  pintarDetalle()
  try {
    const { conversacion } = await pedir('/api/accion', cuerpo)
    todas = todas.map((c) => (c.id === conversacion.id ? conversacion : c))
    if (cuerpo.accion === 'enviar' || cuerpo.accion === 'preparar') textos.delete(cuerpo.id)
    if (listo) avisar(listo)
  } catch (e) {
    avisar(e.message)
    ocupado = false
    await cargar().catch(() => {})
  }
  ocupado = false
  pintarLista()
  pintarDetalle()
}

function tarjetaRespuesta(c) {
  if (!c.pendiente) return el('p', { className: 'nota' }, 'Ya respondiste. Aparecerá un borrador cuando te vuelva a escribir.')
  if (c.contacto?.estado === 'No contactar') return el('p', { className: 'nota' }, 'Marcada como No contactar: aquí no se preparan ni envían respuestas.')
  const b = c.borrador
  const vencida = Date.now() > c.ventanaHasta
  const area = el('textarea', { id: 'texto', value: textos.get(c.id) ?? b?.texto ?? '', oninput: (e) => textos.set(c.id, e.target.value) })
  return el('section', { className: 'tarjeta' },
    el('h2', {}, el('label', { htmlFor: 'texto' }, b ? 'Borrador de respuesta' : 'Tu respuesta')),
    b && el('p', { className: b.urgente ? 'alerta' : 'nota' }, (b.urgente ? 'Urgente. ' : '') + b.resumen),
    ocupado && el('p', { className: 'nota' }, 'Trabajando…'),
    area,
    b?.falta.length > 0 && el('div', { className: 'duda' }, 'Te falta completar:', el('ul', {}, ...b.falta.map((f) => el('li', {}, f)))),
    vencida && el('p', { className: 'duda' }, 'Pasaron 24 horas desde su mensaje: respóndele desde la app de WhatsApp.'),
    c.envio && el('p', { className: 'alerta' }, 'Hay un envío sin confirmar. Mira en WhatsApp si salió antes de repetirlo.'),
    el('div', { className: 'botones' },
      el('button', {
        type: 'button', className: 'principal', disabled: ocupado || vencida,
        onclick: () => {
          if (c.envio && !confirm('¿Ya viste en WhatsApp que ese mensaje no salió?')) return
          accion({ accion: 'enviar', id: c.id, texto: area.value, para: c.ultimoLead, revisado: !!c.envio }, 'Enviado')
        },
      }, 'Enviar por WhatsApp'),
      el('button', {
        type: 'button', disabled: ocupado,
        onclick: () => { if (!textos.has(c.id) || confirm('Se reemplaza lo que escribiste. ¿Sigo?')) accion({ accion: 'preparar', id: c.id }) },
      }, b ? 'Otro borrador' : 'Preparar borrador')))
}

function tarjetaEtiquetas(c) {
  const b = c.borrador
  const conocida = c.contacto?.origen === 'base'
  const campo = (id, texto, control) => el('label', { htmlFor: id }, texto, control)
  const lista = (id, ops, valor) => el('select', { id }, ...ops.map((o) => el('option', { value: o, selected: o === valor }, o)))
  const sugerida = !BASES.slice(0, 2).includes(base(c)) && b?.baseSugerida !== 'Por confirmar' ? b?.baseSugerida : null
  return el('section', { className: 'tarjeta' },
    el('h2', {}, 'Etiquetas'),
    el('p', { className: 'nota' }, conocida ? `En tu planilla${c.contacto.programas ? ': ' + c.contacto.programas : ''}` : 'Persona nueva: todavía no está en tu planilla.'),
    sugerida && el('p', { className: 'duda' }, `Sugerencia: ${sugerida}. ${b.razonBase}`),
    el('div', { className: 'campos' },
      campo('e-nombre', 'Nombre', el('input', { id: 'e-nombre', value: c.contacto?.nombre || c.perfil || '' })),
      campo('e-base', 'De dónde es', lista('e-base', BASES, sugerida ?? base(c))),
      campo('e-estado', 'Estado', lista('e-estado', ESTADOS, b?.estadoSugerido ?? c.contacto?.estado ?? 'Nuevo'))),
    el('div', { className: 'botones' },
      el('button', {
        type: 'button', disabled: ocupado,
        onclick: () => accion({ accion: 'etiquetar', id: c.id, nombre: $('#e-nombre').value, base: $('#e-base').value, estado: $('#e-estado').value }, 'Guardado en tu planilla'),
      }, 'Guardar en mi planilla'),
      el('button', {
        type: 'button', disabled: ocupado,
        onclick: () => confirm('Se borran de este panel los mensajes de esta persona y dejo de leerla. En tu WhatsApp no cambia nada.') && accion({ accion: 'decidir', id: c.id, decision: 'personal' }, 'Apartada'),
      }, 'Es personal, apartar')))
}

function pintarDetalle() {
  const c = todas.find((x) => x.id === abierta)
  const d = $('#detalle')
  if (!c) return d.replaceChildren(el('p', { className: 'vacio' }, 'Elige una conversación.'))
  const foco = document.activeElement?.id
  const cursor = foco === 'texto' ? document.activeElement.selectionStart : null
  const volver = el('button', { type: 'button', className: 'volver', onclick: () => { abierta = null; $('#panel').classList.remove('abierta'); pintarLista() } }, 'Volver')
  const cabeza = el('div', { className: 'fila' }, el('div', {}, el('h2', {}, nombre(c)), el('p', { className: 'nota' }, c.telefono || 'WhatsApp no entregó su número')), !c.apartada && chip(c))
  if (c.apartada) d.replaceChildren(volver, cabeza,
    el('p', {}, c.decision === 'personal' ? 'La apartaste como personal.' : 'Está en tu agenda sin clasificar, así que no leo ni guardo sus mensajes.'),
    el('div', { className: 'botones' }, el('button', { type: 'button', disabled: ocupado, onclick: () => accion({ accion: 'decidir', id: c.id, decision: 'lead' }, 'Listo: desde su próximo mensaje aparecerá aquí') }, 'Es un lead')))
  else d.replaceChildren(volver, cabeza,
    el('div', { className: 'chat' }, ...c.mensajes.map((m) => el('div', { className: `globo ${m.de}` }, m.texto,
      el('small', { className: m.fallo ? 'alerta' : '' }, m.fallo ? 'No llegó' : hora(m.ts))))),
    ...[c.aviso && el('p', { className: 'duda' }, c.aviso), tarjetaRespuesta(c), tarjetaEtiquetas(c)].filter(Boolean))
  if (foco) { const e = document.getElementById(foco); e?.focus(); if (cursor !== null) e?.setSelectionRange(cursor, cursor) }
}

$('#entrada').onsubmit = async (e) => {
  e.preventDefault()
  $('#error-entrada').textContent = ''
  try {
    await pedir('/api/entrar', { clave: $('#clave').value })
    $('#clave').value = ''
    await cargar()
  } catch (err) { $('#error-entrada').textContent = err.message }
}
$('#actualizar').onclick = () => cargar().then(() => avisar('Actualizado'), (e) => avisar(e.message))
// No actualizo mientras se están eligiendo etiquetas, para no borrar lo elegido.
setInterval(() => {
  if (!document.hidden && !ocupado && !$('#panel').hidden && !document.activeElement?.id?.startsWith('e-')) cargar().catch(() => {})
}, 20000)
cargar().catch(() => ($('#entrada').hidden = false))
