import { createHmac } from 'node:crypto'
import { iguales } from './webhook.ts'

const DIAS = 7
const firmar = (x: string, secreto: string) => createHmac('sha256', secreto).update(x).digest('hex')

export function crearCookie(secreto: string, ahora: number): string {
  const vence = String(ahora + DIAS * 86_400_000)
  return `sesion=${vence}.${firmar(vence, secreto)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${DIAS * 86_400}`
}

export function sesionValida(cookies: string | null, secreto: string, ahora: number): boolean {
  const m = /(?:^|;\s*)sesion=(\d+)\.([0-9a-f]{64})(?:;|$)/.exec(cookies ?? '')
  return !!m && iguales(m[2], firmar(m[1], secreto)) && Number(m[1]) > ahora
}
