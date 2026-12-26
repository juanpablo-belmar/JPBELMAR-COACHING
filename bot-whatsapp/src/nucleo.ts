import {
  EnvioRechazado, ErrorVisible,
  type Base, type Conversacion, type Deps, type Estado, type Mensaje,
} from './tipos.ts'
import type { Evento, Fallo } from './webhook.ts'

const HORA = 3_600_000
export const VENTANA = 24 * HORA
const MAX_MENSAJES = 60
/** Con estas personas el bot no redacta solo: conversación de coaching, equipo o alguien que pidió no recibir mensajes. */
const SIN_BORRADOR_AUTOMATICO = new Set<Estado>(['Cliente', 'Equipo CNL', 'No contactar'])

export const ultimoDelLead = (c: Conversacion) => c.mensajes.findLast((m) => m.de === 'lead')
export const pendiente = (c: Conversacion) => c.mensajes.at(-1)?.de === 'lead'
export const apartada = (c: Conversacion) =>
  c.decision === 'personal' || (c.decision === null && c.contacto?.origen === 'agenda')
const vaciar = (c: Conversacion): Conversacion => ({ ...c, mensajes: [], borrador: null, aviso: '' })

export async function registrar(d: Deps, e: Evento | Fallo): Promise<'nuevo' | 'nada'> {
  let nuevo = false
  await d.almacen.cambiar(e.conversacion, (c) => {
    nuevo = false
    if (e.tipo === 'fallo') {
      if (!c.mensajes.some((m) => m.id === e.id)) return null
      return {
        ...c, aviso: `Un mensaje no llegó: ${e.motivo}`,
        mensajes: c.mensajes.map((m) => (m.id === e.id ? { ...m, fallo: e.motivo } : m)),
      }
    }
    const datos = { telefono: e.telefono || c.telefono, perfil: e.perfil || c.perfil, ts: Math.max(c.ts, e.ts) }
    // De lo personal no se guarda el texto.
    if (apartada(c)) return { ...c, ...datos }
    if (c.mensajes.some((m) => m.id === e.id)) return null
    const m: Mensaje = { id: e.id, de: e.de, texto: e.texto, legible: e.legible, ts: e.ts }
    const mensajes = [...c.mensajes, m].sort((a, b) => a.ts - b.ts).slice(-MAX_MENSAJES)
    nuevo = e.de === 'lead' && mensajes.at(-1)!.id === e.id
    const sigue = c.borrador && mensajes.at(-1)!.id === c.borrador.para
    return { ...c, ...datos, mensajes, borrador: sigue ? c.borrador : null, aviso: '' }
  })
  return nuevo ? 'nuevo' : 'nada'
}

/** Identifica a la persona y deja listo el borrador. `manual` es cuando JPB lo pide desde el panel. */
export async function preparar(d: Deps, id: string, opciones: { manual?: boolean; mensaje?: string } = {}): Promise<void> {
  const { manual = false, mensaje } = opciones
  if (mensaje) {
    // La gente escribe en varios mensajes seguidos: espero y respondo solo al último.
    await d.esperar(5000)
    const c = await d.almacen.leer(id)
    if (!c || ultimoDelLead(c)?.id !== mensaje) return
  }
  const antes = await d.almacen.leer(id)
  if (!antes || antes.decision === 'personal') return

  let ctx
  try {
    ctx = await d.google.contexto(antes.telefono)
  } catch (err) {
    console.error('google', err instanceof Error ? err.message : 'error')
    // Sin saber quién es, no se manda nada a Claude.
    await d.almacen.cambiar(id, (c) => ({ ...c, aviso: 'No pude revisar tu planilla, por eso no hay borrador. Intenta de nuevo.' }))
    return
  }
  const c = await d.almacen.cambiar(id, (x) => {
    const y = { ...x, contacto: ctx.contacto }
    return apartada(y) ? vaciar(y) : y
  })
  if (!c || apartada(c) || !pendiente(c)) return
  const { estado } = ctx.contacto
  if (estado === 'No contactar' || (!manual && SIN_BORRADOR_AUTOMATICO.has(estado))) return
  const ultimo = ultimoDelLead(c)!
  if (!ultimo.legible) {
    await d.almacen.cambiar(id, (x) => ({ ...x, aviso: `${ultimo.texto}: no lo puedo leer. Míralo en WhatsApp.` }))
    return
  }
  if (c.borrador?.para === ultimo.id && !manual) return

  try {
    const borrador = await d.redactar(c, ctx)
    await d.almacen.cambiar(id, (x) =>
      apartada(x) || x.mensajes.at(-1)?.id !== ultimo.id ? null : { ...x, borrador: { ...borrador, para: ultimo.id }, aviso: '' })
  } catch (err) {
    console.error('claude', err instanceof Error ? err.message : 'error')
    await d.almacen.cambiar(id, (x) => ({ ...x, aviso: 'No pude escribir el borrador. Intenta de nuevo.' }))
  }
}

export async function enviarRespuesta(
  d: Deps, id: string, p: { texto: string; para: string; revisado?: boolean },
): Promise<void> {
  const texto = p.texto.trim()
  if (!texto || texto.length > 4096) throw new ErrorVisible('El mensaje está vacío o es demasiado largo.')
  if (/\[\s*completar/i.test(texto)) throw new ErrorVisible('Queda un [COMPLETAR] en el mensaje. Rellénalo antes de enviar.')

  let telefono = ''
  const c = await d.almacen.cambiar(id, (x) => {
    const ultimo = ultimoDelLead(x)
    if (!ultimo || apartada(x)) throw new ErrorVisible('Esta conversación no tiene un mensaje que responder.', 409)
    if (x.contacto?.estado === 'No contactar') throw new ErrorVisible('Esta persona está marcada como No contactar.', 409)
    if (ultimo.id !== p.para || !pendiente(x))
      throw new ErrorVisible('La conversación cambió mientras escribías. Revísala antes de enviar.', 409)
    if (!x.telefono) throw new ErrorVisible('WhatsApp no entregó el número de esta persona. Respóndele desde la app.', 409)
    if (d.ahora() - ultimo.ts > VENTANA)
      throw new ErrorVisible('Pasaron más de 24 horas desde su último mensaje. Respóndele desde la app de WhatsApp.', 409)
    if (x.envio && !(p.revisado && d.ahora() - x.envio.ts > 60_000))
      throw new ErrorVisible('Hay un envío sin confirmar. Mira en WhatsApp si salió antes de repetirlo.', 409)
    telefono = x.telefono
    return { ...x, envio: { ts: d.ahora(), incierto: false } }
  })
  if (!c) throw new ErrorVisible('No encontré la conversación.', 404)

  let idMensaje: string
  try {
    idMensaje = await d.enviar(telefono, texto)
  } catch (err) {
    console.error('envio', err instanceof Error ? err.message : 'error')
    if (err instanceof EnvioRechazado) {
      await d.almacen.cambiar(id, (x) => ({ ...x, envio: null }))
      throw new ErrorVisible('WhatsApp rechazó el mensaje, no salió. Tu texto sigue aquí.', 502)
    }
    await d.almacen.cambiar(id, (x) => ({ ...x, envio: { ts: d.ahora(), incierto: true } }))
    throw new ErrorVisible('No sé si el mensaje alcanzó a salir. Míralo en WhatsApp antes de repetirlo.', 502)
  }
  await d.almacen.cambiar(id, (x) => ({
    ...x, envio: null, borrador: null, aviso: '', ts: d.ahora(),
    mensajes: [...x.mensajes, { id: idMensaje, de: 'jpb' as const, texto, legible: true, ts: d.ahora() }].slice(-MAX_MENSAJES),
  }))
}

export async function etiquetar(d: Deps, id: string, p: { nombre: string; base: Base; estado: Estado }): Promise<void> {
  const c = await d.almacen.leer(id)
  if (!c) throw new ErrorVisible('No encontré la conversación.', 404)
  if (!c.telefono) throw new ErrorVisible('Sin número de teléfono no puedo guardarlo en la planilla.', 409)
  const nombre = p.nombre.trim().slice(0, 120)
  if (!nombre) throw new ErrorVisible('Falta el nombre.')
  try {
    await d.google.guardar({ telefono: c.telefono, nombre, base: p.base, estado: p.estado })
  } catch (err) {
    console.error('google', err instanceof Error ? err.message : 'error')
    throw new ErrorVisible('No pude guardar en tu planilla. Intenta de nuevo.', 502)
  }
  await d.almacen.cambiar(id, (x) => ({
    ...x,
    contacto: { origen: 'base', programas: x.contacto?.programas ?? '', nombre, base: p.base, estado: p.estado },
    borrador: p.estado === 'No contactar' ? null : x.borrador,
  }))
}

export async function decidir(d: Deps, id: string, decision: 'lead' | 'personal'): Promise<void> {
  const c = await d.almacen.cambiar(id, (x) => (decision === 'personal' ? vaciar({ ...x, decision }) : { ...x, decision }))
  if (!c) throw new ErrorVisible('No encontré la conversación.', 404)
}

/** Borra lo que lleva 90 días sin movimiento. Las etiquetas siguen en la planilla. */
export async function limpiar(d: Deps): Promise<number> {
  let n = 0
  for (const c of await d.almacen.todas()) {
    if (d.ahora() - c.ts < 90 * 24 * HORA) continue
    if (c.decision) { if (c.mensajes.length) { await d.almacen.cambiar(c.id, vaciar); n++ } }
    else { await d.almacen.borrar(c.id); n++ }
  }
  return n
}
