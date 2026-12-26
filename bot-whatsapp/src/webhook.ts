import { createHmac, timingSafeEqual } from 'node:crypto'

export interface Evento {
  tipo: 'mensaje'
  conversacion: string
  telefono: string
  perfil: string
  id: string
  de: 'lead' | 'jpb'
  texto: string
  legible: boolean
  ts: number
}
export interface Fallo { tipo: 'fallo'; conversacion: string; id: string; motivo: string }

export function iguales(a: string, b: string): boolean {
  const x = createHmac('sha256', 'cmp').update(a).digest()
  const y = createHmac('sha256', 'cmp').update(b).digest()
  return timingSafeEqual(x, y)
}

export function firmaValida(cuerpo: string, firma: string | null, secreto: string): boolean {
  if (!firma || !secreto) return false
  return iguales(firma, 'sha256=' + createHmac('sha256', secreto).update(cuerpo).digest('hex'))
}

const ETIQUETAS: Record<string, string> = {
  audio: '🎤 Audio', image: '📷 Foto', video: '🎬 Video', document: '📄 Documento', sticker: 'Sticker',
  location: '📍 Ubicación', contacts: '👤 Contacto',
}
const IGNORADOS = new Set(['reaction', 'system', 'revoke', 'edit'])

function contenido(m: any): { texto: string; legible: boolean } {
  const texto = m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title
  if (typeof texto === 'string') return { texto: texto.slice(0, 8000), legible: true }
  const rotulo = ETIQUETAS[m.type] ?? 'Mensaje de otro tipo'
  const pie = m[m.type]?.caption
  return pie ? { texto: `${rotulo}: ${String(pie).slice(0, 4000)}`, legible: true } : { texto: rotulo, legible: false }
}

const lista = (x: unknown): any[] => (Array.isArray(x) ? x : [])
const mas = (n: unknown) => { const d = String(n ?? '').replace(/\D/g, ''); return d ? '+' + d : '' }
/** Las claves del almacén no aceptan cualquier carácter. */
const clave = (telefono: string, usuario: unknown) =>
  telefono ? telefono.slice(1) : usuario ? 'u-' + String(usuario).replace(/[^\w.-]/g, '_') : ''

export function leerWebhook(cuerpo: any, numeroPropio: string): (Evento | Fallo)[] {
  const salida: (Evento | Fallo)[] = []
  for (const cambio of lista(cuerpo?.entry).flatMap((e) => lista(e?.changes))) {
    const v = cambio?.value ?? {}
    if (numeroPropio && v.metadata?.phone_number_id !== numeroPropio) continue
    const agregar = (m: any, de: 'lead' | 'jpb', telefono: string, usuario: unknown, perfil: string) => {
      const conversacion = clave(telefono, usuario)
      if (!conversacion || !m?.id || IGNORADOS.has(m.type)) return
      salida.push({
        tipo: 'mensaje', conversacion, telefono, perfil, id: String(m.id), de,
        ts: Number(m.timestamp) * 1000 || Date.now(), ...contenido(m),
      })
    }
    for (const m of lista(v.messages)) {
      if (m?.group_id) continue
      const c = lista(v.contacts).find((x) => x?.wa_id === m?.from || x?.user_id === m?.from_user_id) ?? v.contacts?.[0]
      agregar(m, 'lead', mas(m?.from), m?.from_user_id, String(c?.profile?.name ?? '').slice(0, 100))
    }
    // Lo que JPB responde desde la app de su teléfono.
    for (const m of lista(v.message_echoes)) agregar(m, 'jpb', mas(m?.to), m?.to_user_id, '')
    for (const s of lista(v.statuses)) {
      if (s?.status !== 'failed') continue
      const conversacion = clave(mas(s.recipient_id), s.recipient_user_id)
      if (conversacion) salida.push({
        tipo: 'fallo', conversacion, id: String(s.id),
        motivo: String(s.errors?.[0]?.title ?? 'WhatsApp no lo pudo entregar').slice(0, 200),
      })
    }
  }
  return salida
}
