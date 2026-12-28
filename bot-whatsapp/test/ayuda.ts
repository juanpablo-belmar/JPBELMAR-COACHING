import { nuevaConversacion } from '../src/servicios.ts'
import type { Borrador, ContextoGoogle, Conversacion, Deps } from '../src/tipos.ts'

export const AHORA = Date.UTC(2027, 0, 5, 15)
export const borrador = (x: Partial<Borrador> = {}): Borrador => ({
  para: '', texto: 'Hola, ¿qué te gustaría trabajar?', resumen: 'Pregunta', urgente: false, falta: [],
  baseSugerida: 'CNL', razonBase: 'Nombra el diplomado', estadoSugerido: 'Interesado', ...x,
})
export const contexto = (x: Partial<ContextoGoogle['contacto']> = {}): ContextoGoogle => ({
  contacto: { origen: 'nuevo', nombre: '', base: 'Por confirmar', estado: 'Nuevo', programas: '', ...x }, conocimiento: [], horarios: [],
})
export function falso(cambios: Partial<Deps> & { ctx?: ContextoGoogle } = {}) {
  const datos = new Map<string, Conversacion>()
  const n = { redactar: 0, enviados: [] as [string, string][], guardados: [] as unknown[] }
  const d: Deps = {
    almacen: {
      leer: async (id) => structuredClone(datos.get(id) ?? null),
      cambiar: async (id, f) => {
        const c = f(structuredClone(datos.get(id) ?? nuevaConversacion(id)))
        if (c) datos.set(id, structuredClone(c))
        return c
      },
      todas: async () => [...datos.values()],
      borrar: async (id) => { datos.delete(id) },
    },
    google: { contexto: async () => cambios.ctx ?? contexto(), guardar: async (x) => { n.guardados.push(x) } },
    redactar: async () => { n.redactar++; return borrador() },
    enviar: async (t, x) => { n.enviados.push([t, x]); return 'wamid.salida' },
    ahora: () => AHORA, esperar: async () => {}, ...cambios,
  }
  return { d, datos, n }
}
export const entrante = (id: string, texto = 'Hola', ts = AHORA - 60_000, de: 'lead' | 'jpb' = 'lead') =>
  ({ tipo: 'mensaje' as const, conversacion: '56900000001', telefono: '+56900000001', perfil: 'Ana', id, de, texto, legible: true, ts })
