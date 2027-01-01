import type { Cycle, DailyLog, Intake, Product } from '../store/types'
import { MOUTH_SIGNS } from './catalogs'
import { afterChemoGate, cycleContext, type CycleContext } from './cycle'
import { backend } from '../store'
import { addDays, wallClock } from './dates'

export type TrafficWindow = 'mtx' | 'cddp_adm' | 'nadir' | 'infusion' | 'cirugia'

/** Ventana de cirugía apuntada en Medicación (desde · alta). */
export function surgeryWindow(): { from: string; to: string | null } | null {
  try {
    const p = backend.all('patients')[0]
    return p?.surgery_from ? { from: p.surgery_from.slice(0, 10), to: p.surgery_to ? p.surgery_to.slice(0, 10) : null } : null
  } catch { return null }
}

/** ¿Ese día está dentro de la ventana de cirugía? (sin alta apuntada sigue abierta). */
export function inSurgeryWindow(date: string): boolean {
  const w = surgeryWindow()
  return !!w && date >= w.from && (!w.to || date <= w.to)
}

/** Ventana del semáforo en la que estamos ese día (cirugía, día de infusión, ciclo, nadir…).
 *  La cirugía manda sobre las demás (0.35.0). */
export function trafficWindow(ctx: CycleContext, date: string): TrafficWindow | null {
  if (inSurgeryWindow(date)) return 'cirugia'
  if (!ctx.cycle) return null
  if (ctx.day === 0 || (ctx.inCycle && ctx.cycle.end_at && date <= ctx.cycle.end_at.slice(0, 10))) return 'infusion'
  if (ctx.inCycle) return ctx.cycle.drugs.includes('MTX') ? 'mtx' : 'cddp_adm'
  return ctx.nadir ? 'nadir' : null
}

/** 0.63.1 · ¿Toca ese día el baño de sales de Epsom?
 *  · Metotrexato: los días de perfusión (como hasta ahora).
 *  · Cisplatino y/o adriamicina (perfusión continua de 48 h): solo el día en que se cumplen 48 h del inicio de la
 *    perfusión (con la hora de inicio apuntada, ese momento exacto; sin ella, D2). Petición de Montserrate, 01/01/2027. */
export const HORAS_EPSOM_TRAS_INICIO = 48
export function epsomAplica(ctx: CycleContext, date: string): boolean {
  if (inSurgeryWindow(date) || !ctx.cycle) return false
  if (ctx.cycle.drugs.includes('MTX')) return trafficWindow(ctx, date) === 'infusion'
  const c = ctx.cycle
  const ini = wallClock(c.start_at)
  if (ini.length >= 16) {
    const t = new Date(new Date(ini + ':00Z').getTime() + HORAS_EPSOM_TRAS_INICIO * 3600000).toISOString().slice(0, 10)
    return date === t
  }
  return date === addDays((c.start_at ?? c.planned_date).slice(0, 10), 2)
}

/** 0.53.0 · «Solo si…» ligado a un signo de la boca (p. ej. «hay herpes activo»): la toma se activa sola el día en que
 *  ese signo está marcado en Signos y síntomas → Boca. Sin signo reconocible, sigue siendo a criterio de la familia. */
export function condicionSigno(p: Product): (typeof MOUTH_SIGNS)[number] | undefined {
  if (!p.condition) return undefined
  const c = p.condition.toLowerCase()
  return MOUTH_SIGNS.find((s) => c.includes(s.key.replace(/_/g, ' ')))
}
export function condicionActiva(p: Product, date: string, log?: DailyLog | null): boolean {
  const s = condicionSigno(p)
  if (!s) return false
  let l = log
  if (l === undefined) { try { l = (backend.all('daily_logs') as DailyLog[]).find((x) => x.date === date && !x.deleted_at) } catch { l = null } }
  return !!l?.extra?.mouth?.[s.key]
}

export interface MedProgress {
  /** Tomas previstas ese día (sin contar lo que está en rojo, lo de «solo si…» ni lo que aún no toca). */
  planned: number
  /** Tomas marcadas. */
  taken: number
}

/** Cuántas tomas de medicación y suplementos tocaban ese día y cuántas están marcadas.
 *  Con `soloMomentos` se cuentan solo las tomas de esos momentos del día (para la pantalla «Hoy»). */
export function medicationProgress(products: Product[], intakes: Intake[], cycles: Cycle[], date: string, soloMomentos?: string[]): MedProgress {
  const ctx = cycleContext(cycles, date)
  const wk = trafficWindow(ctx, date)
  const dow = new Date(date + 'T12:00').getDay()
  let planned = 0
  let taken = 0
  for (const p of products) {
    if (p.end_date && p.end_date <= date) continue
    if (p.start_date && p.start_date > date) continue
    if (!p.moments?.length) continue // a demanda
    if (p.condition && !condicionActiva(p, date)) continue // «solo si hay fatiga»: no es obligatorio (salvo signo marcado, 0.53.0)
    if (p.weekdays?.length && !p.weekdays.includes(dow)) continue
    if (afterChemoGate(p, cycles, date)?.waiting) continue
    if (wk && p.traffic?.[wk] === 'rojo') continue
    for (const m of p.moments) {
      if (soloMomentos && !soloMomentos.includes(m)) continue
      const it = intakes.find((i) => i.product_id === p.id && i.date === date && i.moment === m)
      if (it?.status === 'no_precisa') continue // no cuenta ni como prevista ni como pendiente
      planned++
      if (it?.taken || it?.status === 'dada') taken++
    }
  }
  return { planned, taken }
}
