import type { Todo } from '../store/types'
import { diffDays } from './dates'

/** 0.64.0 · Estados de un pendiente. En la base de datos sigue habiendo solo «pendiente» y «hecho»:
 *  «esperando respuesta» es un pendiente ya trasladado al profesional (`waiting_since`), y
 *  «respondido» es uno hecho que lleva respuesta. */
export type EstadoPendiente = 'por_hacer' | 'esperando' | 'hecho'

export const esperando = (t: Pick<Todo, 'status' | 'waiting_since'>) => t.status === 'pendiente' && !!t.waiting_since
export const estadoDe = (t: Pick<Todo, 'status' | 'waiting_since'>): EstadoPendiente =>
  t.status === 'hecho' ? 'hecho' : t.waiting_since ? 'esperando' : 'por_hacer'
export const respondido = (t: Pick<Todo, 'status' | 'answer'>) => t.status === 'hecho' && !!t.answer?.trim()

/** Días que lleva esperando la respuesta. */
export function diasEsperando(t: Pick<Todo, 'waiting_since'>, hoy: string): number {
  return t.waiting_since ? Math.max(0, diffDays(hoy, t.waiting_since)) : 0
}
export const txtDias = (n: number) => (n === 0 ? 'desde hoy' : n === 1 ? '1 día' : `${n} días`)

/** Para buscar sin que importen mayúsculas ni tildes. */
export const sinTildes = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
export const palabrasDe = (b: string) => sinTildes(b).split(/\s+/).filter((w) => w.length > 0)
export const textoPendiente = (t: Todo) => sinTildes(`${t.title} ${t.notes ?? ''} ${t.answer ?? ''} ${t.answered_by ?? ''} ${t.professional ?? ''} ${t.pillar ?? ''}`)
