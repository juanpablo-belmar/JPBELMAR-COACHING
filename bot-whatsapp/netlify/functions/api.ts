import type { Config } from '@netlify/functions'
import { getStore } from '@netlify/blobs'
import { z } from 'zod'
import { apartada, decidir, enviarRespuesta, etiquetar, pendiente, preparar, ultimoDelLead, VENTANA } from '../../src/nucleo.ts'
import { deps, env } from '../../src/servicios.ts'
import { crearCookie, sesionValida } from '../../src/sesion.ts'
import { BASES, ErrorVisible, ESTADOS, type Conversacion } from '../../src/tipos.ts'
import { iguales } from '../../src/webhook.ts'

const json = (x: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(x, { status, headers: { 'cache-control': 'no-store', ...headers } })

const Id = z.string().regex(/^[\w.-]{1,150}$/)
const Accion = z.discriminatedUnion('accion', [
  z.object({ accion: z.literal('preparar'), id: Id }),
  z.object({ accion: z.literal('enviar'), id: Id, texto: z.string(), para: z.string(), revisado: z.boolean().optional() }),
  z.object({ accion: z.literal('etiquetar'), id: Id, nombre: z.string(), base: z.enum(BASES), estado: z.enum(ESTADOS) }),
  z.object({ accion: z.literal('decidir'), id: Id, decision: z.enum(['lead', 'personal']) }),
])

const vista = (c: Conversacion) => ({
  ...c, apartada: apartada(c), pendiente: pendiente(c), ultimoLead: ultimoDelLead(c)?.id ?? '',
  ventanaHasta: (ultimoDelLead(c)?.ts ?? 0) + VENTANA,
})

async function entrar(req: Request): Promise<Response> {
  const s = getStore({ name: 'accesos', consistency: 'strong' })
  const ahora = Date.now()
  const previos = ((await s.get('fallos', { type: 'json' })) as number[] | null) ?? []
  const fallos = previos.filter((t) => ahora - t < 15 * 60_000)
  if (fallos.length >= 10) throw new ErrorVisible('Demasiados intentos. Espera 15 minutos.', 429)
  const { clave } = z.object({ clave: z.string().max(200) }).parse(await req.json())
  const buena = env('PANEL_CLAVE')
  if (buena.length < 12) throw new Error('PANEL_CLAVE debe tener al menos 12 caracteres')
  if (!iguales(clave, buena)) {
    await s.setJSON('fallos', [...fallos, ahora])
    throw new ErrorVisible('Esa clave no es.', 401)
  }
  return json({ ok: true }, 200, { 'set-cookie': crearCookie(env('SESION_SECRETO'), ahora) })
}

export default async (req: Request) => {
  const ruta = new URL(req.url).pathname
  try {
    if (ruta === '/api/entrar' && req.method === 'POST') return await entrar(req)
    if (!sesionValida(req.headers.get('cookie'), env('SESION_SECRETO'), Date.now())) return json({ error: 'Entra con tu clave.' }, 401)

    if (ruta === '/api/conversaciones' && req.method === 'GET') {
      const todas = (await deps.almacen.todas()).map(vista).sort((a, b) => b.ts - a.ts)
      return json({ conversaciones: todas })
    }
    if (ruta === '/api/accion' && req.method === 'POST') {
      const a = Accion.parse(await req.json())
      if (!(await deps.almacen.leer(a.id))) throw new ErrorVisible('No encontré la conversación.', 404)
      if (a.accion === 'preparar') await preparar(deps, a.id, { manual: true })
      if (a.accion === 'enviar') await enviarRespuesta(deps, a.id, a)
      if (a.accion === 'etiquetar') await etiquetar(deps, a.id, a)
      if (a.accion === 'decidir') await decidir(deps, a.id, a.decision)
      const c = await deps.almacen.leer(a.id)
      return json({ conversacion: c && vista(c) })
    }
    return json({ error: 'No existe.' }, 404)
  } catch (err) {
    if (err instanceof ErrorVisible) return json({ error: err.message }, err.status)
    if (err instanceof z.ZodError || err instanceof SyntaxError) return json({ error: 'Datos incompletos.' }, 400)
    console.error('api', err instanceof Error ? err.message : 'error')
    return json({ error: 'Algo falló de mi lado. Intenta de nuevo.' }, 500)
  }
}

export const config: Config = { path: '/api/*' }
