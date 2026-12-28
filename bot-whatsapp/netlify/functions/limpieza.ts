import type { Config } from '@netlify/functions'
import { limpiar } from '../../src/nucleo.ts'
import { deps } from '../../src/servicios.ts'

export default async () => { console.log('conversaciones limpiadas:', await limpiar(deps)) }

export const config: Config = { schedule: '17 7 * * *' }
