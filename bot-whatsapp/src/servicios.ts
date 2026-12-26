import { getStore } from '@netlify/blobs'
import { z } from 'zod'
import { redactar } from './redactor.ts'
import {
  BASES, ESTADOS, EnvioRechazado,
  type Almacen, type Conversacion, type Deps, type Google,
} from './tipos.ts'

export function env(nombre: string): string {
  const v = process.env[nombre]
  if (!v) throw new Error(`Falta la variable ${nombre}`)
  return v
}

export const nuevaConversacion = (id: string): Conversacion => ({
  id, telefono: '', perfil: '', contacto: null, decision: null, mensajes: [], borrador: null, aviso: '', envio: null, ts: 0,
})

const tienda = () => getStore({ name: 'conversaciones', consistency: 'strong' })

const almacen: Almacen = {
  async leer(id) {
    return (await tienda().get(id, { type: 'json' })) as Conversacion | null
  },
  async cambiar(id, f) {
    const s = tienda()
    for (let i = 0; i < 8; i++) {
      const actual = await s.getWithMetadata(id, { type: 'json' })
      const nueva = f((actual?.data as Conversacion | undefined) ?? nuevaConversacion(id))
      if (!nueva) return null
      const r = await s.setJSON(id, nueva, actual?.etag ? { onlyIfMatch: actual.etag } : { onlyIfNew: true })
      if (r.modified) return nueva
      await new Promise((ok) => setTimeout(ok, 40 * (i + 1) + Math.random() * 40))
    }
    throw new Error('demasiados cambios simultáneos')
  },
  async todas() {
    const s = tienda()
    const { blobs } = await s.list()
    const cs = await Promise.all(blobs.map((b) => s.get(b.key, { type: 'json' }) as Promise<Conversacion | null>))
    return cs.filter((c) => c !== null)
  },
  borrar: (id) => tienda().delete(id),
}

const Contexto = z.object({
  contacto: z.object({
    origen: z.enum(['base', 'agenda', 'nuevo']), nombre: z.string(), programas: z.string(),
    base: z.enum(BASES).catch('Por confirmar'), estado: z.enum(ESTADOS).catch('Por clasificar'),
  }),
  conocimiento: z.array(z.object({ tema: z.string(), detalle: z.string() })),
  horarios: z.array(z.string()),
})

async function puente(datos: Record<string, unknown>): Promise<unknown> {
  const r = await fetch(env('GOOGLE_PUENTE_URL'), {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...datos, clave: env('GOOGLE_PUENTE_CLAVE') }), signal: AbortSignal.timeout(12_000),
  })
  // Apps Script responde 200 aunque falle: lo que manda es "ok".
  const j = (await r.json().catch(() => null)) as { ok?: boolean; error?: string; datos?: unknown } | null
  if (!r.ok || !j?.ok) throw new Error(`puente ${r.status}: ${j?.error ?? 'respuesta inesperada'}`)
  return j.datos
}

const google: Google = {
  contexto: async (telefono) => Contexto.parse(await puente({ accion: 'contexto', telefono })),
  guardar: async (d) => { await puente({ accion: 'guardar', ...d }) },
}

export async function enviarWhatsApp(telefono: string, texto: string): Promise<string> {
  const por360 = process.env.WHATSAPP_PROVEEDOR === '360dialog'
  const url = por360
    ? 'https://waba-v2.360dialog.io/messages'
    : `https://graph.facebook.com/${process.env.META_VERSION || 'v24.0'}/${env('META_PHONE_NUMBER_ID')}/messages`
  const auth: Record<string, string> = por360
    ? { 'D360-API-KEY': env('D360_API_KEY') }
    : { authorization: `Bearer ${env('META_TOKEN')}` }
  const r = await fetch(url, {
    method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({
      messaging_product: 'whatsapp', recipient_type: 'individual', to: telefono.replace(/\D/g, ''),
      type: 'text', text: { body: texto, preview_url: false },
    }),
  })
  const j = (await r.json().catch(() => null)) as { messages?: { id?: string }[]; error?: { code?: number } } | null
  if (r.status >= 400 && r.status < 500) throw new EnvioRechazado(`WhatsApp ${r.status} código ${j?.error?.code ?? '?'}`)
  const id = j?.messages?.[0]?.id
  if (!r.ok || !id) throw new Error(`WhatsApp ${r.status}`)
  return id
}

export const deps: Deps = {
  almacen, google, redactar: (c, ctx) => redactar(c, ctx), enviar: enviarWhatsApp,
  ahora: Date.now, esperar: (ms) => new Promise((ok) => setTimeout(ok, ms)),
}
