export const BASES = ['CNL', 'JPB', 'Por confirmar'] as const
export const ESTADOS = [
  'Nuevo', 'En conversación', 'Interesado', 'Cliente', 'Ex alumno',
  'Frío', 'No contactar', 'Equipo CNL', 'Por clasificar',
] as const
export type Base = (typeof BASES)[number]
export type Estado = (typeof ESTADOS)[number]

export interface Mensaje {
  id: string
  de: 'lead' | 'jpb'
  texto: string
  /** false para audios, fotos, etc.: el bot no puede leerlos. */
  legible: boolean
  ts: number
  fallo?: string
}

export interface Contacto {
  /** base: está en la planilla. agenda: está en el teléfono sin clasificar. nuevo: no aparece en ninguna parte. */
  origen: 'base' | 'agenda' | 'nuevo'
  nombre: string
  base: Base
  estado: Estado
  programas: string
}

export interface Borrador {
  /** Último mensaje del lead que este borrador responde. */
  para: string
  texto: string
  resumen: string
  urgente: boolean
  falta: string[]
  baseSugerida: Base
  razonBase: string
  estadoSugerido: Estado
}

export interface Conversacion {
  id: string
  /** Vacío si WhatsApp no entregó el número (personas con nombre de usuario). */
  telefono: string
  perfil: string
  contacto: Contacto | null
  /** Lo que JPB decidió a mano; manda sobre lo que diga la agenda. */
  decision: 'lead' | 'personal' | null
  mensajes: Mensaje[]
  borrador: Borrador | null
  /** Aviso para JPB cuando algo no se pudo hacer. */
  aviso: string
  envio: { ts: number; incierto: boolean } | null
  ts: number
}

export interface ContextoGoogle {
  contacto: Contacto
  conocimiento: { tema: string; detalle: string }[]
  horarios: string[]
}

export interface Almacen {
  leer(id: string): Promise<Conversacion | null>
  /** Lee, aplica el cambio y guarda sin pisar cambios simultáneos. Devolver null no guarda nada. */
  cambiar(id: string, f: (c: Conversacion) => Conversacion | null): Promise<Conversacion | null>
  todas(): Promise<Conversacion[]>
  borrar(id: string): Promise<void>
}

export interface Google {
  contexto(telefono: string): Promise<ContextoGoogle>
  guardar(d: { telefono: string; nombre: string; base: Base; estado: Estado }): Promise<void>
}

export interface Deps {
  almacen: Almacen
  google: Google
  redactar(c: Conversacion, ctx: ContextoGoogle): Promise<Borrador>
  enviar(telefono: string, texto: string): Promise<string>
  ahora(): number
  esperar(ms: number): Promise<void>
}

/** Error cuyo texto se puede mostrar tal cual en el panel. */
export class ErrorVisible extends Error {
  readonly status: number
  constructor(mensaje: string, status = 400) {
    super(mensaje)
    this.status = status
  }
}

/** WhatsApp rechazó el mensaje con certeza: no salió. */
export class EnvioRechazado extends Error {}
