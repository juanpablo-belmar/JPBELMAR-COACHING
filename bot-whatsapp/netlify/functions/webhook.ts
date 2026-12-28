import type { Config, Context } from '@netlify/functions'
import { preparar, registrar } from '../../src/nucleo.ts'
import { deps, env } from '../../src/servicios.ts'
import { firmaValida, iguales, leerWebhook } from '../../src/webhook.ts'

export default async (req: Request, context: Context) => {
  const url = new URL(req.url)
  const por360 = process.env.WHATSAPP_PROVEEDOR === '360dialog'

  if (req.method === 'GET') {
    const ok = url.searchParams.get('hub.mode') === 'subscribe'
      && iguales(url.searchParams.get('hub.verify_token') ?? '', env('WEBHOOK_CLAVE'))
    return ok
      ? new Response(url.searchParams.get('hub.challenge') ?? '', { headers: { 'content-type': 'text/plain' } })
      : new Response('no', { status: 403 })
  }
  if (req.method !== 'POST') return new Response('no', { status: 405 })

  const cuerpo = await req.text()
  const autentico = por360
    ? iguales(req.headers.get('x-webhook-clave') ?? '', env('WEBHOOK_CLAVE'))
    : firmaValida(cuerpo, req.headers.get('x-hub-signature-256'), env('META_APP_SECRET'))
  if (!autentico) return new Response('no', { status: 401 })

  let json: unknown
  try { json = JSON.parse(cuerpo) } catch { return new Response('no', { status: 400 }) }

  // Si guardar falla, el error devuelve 500 y WhatsApp vuelve a mandar el aviso.
  const nuevos = new Map<string, string>()
  for (const e of leerWebhook(json, process.env.META_PHONE_NUMBER_ID ?? ''))
    if ((await registrar(deps, e)) === 'nuevo') nuevos.set(e.conversacion, e.id)

  for (const [id, mensaje] of nuevos)
    context.waitUntil(preparar(deps, id, { mensaje }).catch((err) => console.error('preparar', err?.message)))
  return new Response('ok')
}

export const config: Config = { path: '/webhook' }
