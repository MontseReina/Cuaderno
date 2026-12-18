import { alertasEjercicio } from './circuito'
import type { Cycle, DailyLog, Diagnosis, MedRow, OtherSymptom } from '../store/types'
import { addDays, diffDays, nowLocalInput, todayStr, wallClock } from './dates'
import { DRUG_LABELS, SYMPTOMS, type SymptomDef } from './catalogs'
import { faseDelDia, sesionesTratamiento, type Fase } from './fases'
import { calendarioTratamiento } from './protocol'
import { backend } from '../store'

export interface CycleContext {
  cycle: Cycle | null
  day: number | null // D0 = día de inicio de la infusión (o fecha prevista si aún no hay real)
  inCycle: boolean // ingreso + ventana del fármaco
  nadir: boolean // D7-14
  mtxDay: boolean // día de MTX o rescate en curso
  phase: 'sin_ciclos' | 'previo' | 'en_ciclo' | 'valle' | 'recuperacion'
  /** Semana del tratamiento según la regla de las pautas (`fases.ts`): metotrexato, cisplatino o nadir (desde el 8.º día del cisplatino). */
  fase: Fase | null
}

/** Ventana "en ciclo": desde el inicio hasta 24 h tras el fin de la infusión, a la hora (CDDP/ADM; decisión de
 *  Montserrate del 04/10/2026, antes eran 48 h en días completos)
 *  o hasta el fin del rescate con folinato (MTX). Si no hay datos, D0-D4. */
/** Inicio del protocolo del paciente (para las sesiones de la hoja que aún no están en Tratamiento). */
function protocolStart(): string | null {
  try { return backend.all('patients')[0]?.protocol_start ?? null } catch { return null }
}

/** Sesión del protocolo (aún sin registrar en Tratamiento) posterior al último ciclo registrado: se trata como
 *  un ciclo provisional con la fecha de la hoja, igual que hacen el calendario y las pautas (30/09/2026: el cisplatino
 *  del día aún no registrado salía como «nadir» del metotrexato anterior). */
function sesionProvisional(start: string | null, cycles: Cycle[], date: string, ultimo: Cycle | null): Cycle | null {
  if (!start) return null
  const s = sesionesTratamiento(start, cycles).filter((x) => x.delProtocolo && x.kind !== 'cirugia' && x.date <= date).pop()
  if (!s) return null
  if (ultimo && (ultimo.start_at ?? ultimo.planned_date).slice(0, 10) >= s.date) return null
  const ciclo = calendarioTratamiento(start, cycles).get(s.date)?.ciclo ?? null
  return { id: `protocolo-${s.week}`, patient_id: '', number: ciclo ?? (ultimo?.number ?? 1), protocol_week: s.week, drugs: s.kind === 'mtx' ? ['MTX'] : ['CDDP', 'ADM'], planned_date: s.date, corticoid_iv: false } as unknown as Cycle
}

/** Horas tras el fin de la perfusión de cisplatino + adriamicina en las que sigue la ventana «en ciclo». */
export const HORAS_TRAS_FIN = 24

/** Momento (hora de reloj) en que termina la ventana «en ciclo» del cisplatino + adriamicina: fin de la perfusión + 24 h. */
export function finVentanaCiclo(cycle: Pick<Cycle, 'drugs' | 'end_at'>): string | null {
  if (cycle.drugs.includes('MTX') || !cycle.end_at) return null
  return new Date(new Date(wallClock(cycle.end_at) + ':00Z').getTime() + HORAS_TRAS_FIN * 3600000).toISOString().slice(0, 16)
}

export function cycleContext(cycles: Cycle[], date: string): CycleContext {
  const started = cycles
    .filter((c) => (c.start_at ?? c.planned_date) <= date + 'T23:59')
    .sort((a, b) => (b.start_at ?? b.planned_date).localeCompare(a.start_at ?? a.planned_date))
  const start = protocolStart()
  const cycle = sesionProvisional(start, cycles, date, started[0] ?? null) ?? started[0] ?? null
  if (!cycle) return { cycle: null, day: null, inCycle: false, nadir: false, mtxDay: false, phase: 'sin_ciclos', fase: null }
  const d0 = (cycle.start_at ?? cycle.planned_date).slice(0, 10)
  const day = diffDays(date, d0)
  const esMtx = cycle.drugs.includes('MTX')
  let inCycle: boolean
  if (!esMtx && cycle.end_at) {
    // Cisplatino + adriamicina con el fin apuntado: la suplementación de fuera de ciclo vuelve 24 h después, a la hora.
    const libre = finVentanaCiclo(cycle)!
    const ref = date === todayStr() ? nowLocalInput() : date + 'T23:59'
    inCycle = day >= 0 && ref < libre
  } else {
    // Sin fin apuntado: perfusión de 48 h + 24 h = D0-D3 (cisplatino); metotrexato, hasta el fin del rescate.
    let windowEnd = esMtx ? 4 : 3
    if (esMtx && cycle.rescue?.end) windowEnd = Math.max(0, diffDays(cycle.rescue.end.slice(0, 10), d0))
    else if (cycle.end_at) windowEnd = diffDays(cycle.end_at.slice(0, 10), d0) + 2
    if (cycle.discharge_at) windowEnd = Math.max(windowEnd, diffDays(cycle.discharge_at.slice(0, 10), d0))
    inCycle = day >= 0 && day <= windowEnd
  }
  // Nadir solo tras el cisplatino + adriamicina (regla de Montserrate, 28/09/2026): tras el metotrexato no hay valle.
  const nadir = !cycle.drugs.includes('MTX') && day >= 7 && day <= 14
  const mtxDay = cycle.drugs.includes('MTX') && day >= 0 && (cycle.rescue?.end ? date <= cycle.rescue.end.slice(0, 10) : day <= 4)
  const phase = inCycle ? 'en_ciclo' : nadir ? 'valle' : day < 0 ? 'previo' : 'recuperacion'
  return { cycle, day, inCycle, nadir, mtxDay, phase, fase: faseDelDia(start, cycles, date)?.fase ?? null }
}

/** Lista de síntomas a mostrar hoy: siempre + (en ciclo | fuera) + signos de diagnósticos activos. */
export function symptomsForToday(ctx: CycleContext, diagnoses: Diagnosis[]): SymptomDef[] {
  const base = SYMPTOMS.filter((s) => s.when === 'siempre' || (ctx.inCycle ? s.when === 'ciclo' : s.when === 'fuera'))
  const extra: SymptomDef[] = []
  for (const dx of diagnoses.filter((d) => d.status === 'activo')) {
    for (const sign of dx.watch_signs) {
      const key = 'dx_' + sign.toLowerCase().replace(/[^a-z0-9áéíóúñ]+/g, '_')
      if (!extra.some((e) => e.key === key)) extra.push({ key, label: `${sign} (${dx.name})`, when: 'siempre', redAt3: true })
    }
  }
  return [...base, ...extra]
}

export type Traffic = 'verde' | 'amarillo' | 'rojo'
export interface TrafficResult {
  level: Traffic
  reasons: string[]
  score: number
}

/** Semáforo diario. Regla propuesta, pendiente de validación por oncología. */
/** Otros síntomas escritos a mano (0.42.0): solo los que tienen texto. */
export function otrosSintomas(log: DailyLog | undefined): OtherSymptom[] {
  return (log?.extra?.other_symptoms ?? []).filter((o) => o.text?.trim())
}
const SEV_TXT = ['', 'leve', 'moderado', 'intenso']
export const otroSintomaTexto = (o: OtherSymptom) => `${o.text.trim()} (${SEV_TXT[o.sev] ?? ''})`

export function dailyTraffic(log: DailyLog | undefined, prev: DailyLog[], ctx: CycleContext, symptomDefs: SymptomDef[]): TrafficResult {
  const reasons: string[] = []
  const red: string[] = []
  if (!log) return { level: 'verde', reasons: ['Sin registro hoy'], score: 0 }
  const s = log.symptoms ?? {}
  let score = 0
  for (const def of symptomDefs) {
    const v = s[def.key] ?? 0
    score += v
    if (v === 3 && def.redAt3) red.push(def.label)
  }
  if (log.temp_max != null && log.temp_max >= 38) red.push('Temperatura ≥ 38 °C')
  else if (log.temp_max != null && log.temp_max >= 37.5 && ctx.nadir) reasons.push('Temperatura ≥ 37,5 °C en el valle (D7-14): repetir en 1 h')
  if (log.pain_max != null && log.pain_max >= 7) red.push('Dolor intenso (≥ 7)')
  if (log.stool_color === 'sangre' || log.stool_color === 'oscuro') red.push('Deposición con sangre o negra')
  if (log.urine_color != null && log.urine_color >= 6) red.push('Orina marrón o rojiza')
  if ((s['mucositis'] ?? 0) >= 2 && (log.fluids_total_ml ?? 999) < 300) red.push('Dolor de boca y apenas bebe')

  // 0.55.0 · Lo que ha notado antes o durante el ejercicio (plan de la entrenadora).
  const ej = alertasEjercicio(log)
  red.push(...ej.rojo)

  // Otros síntomas escritos a mano: suman a la puntuación y siempre se ponen a vigilar (ámbar).
  const otros = otrosSintomas(log)
  for (const o of otros) score += o.sev
  if (red.length) return { level: 'rojo', reasons: [...red, ...otros.map((o) => `Otro síntoma: ${otroSintomaTexto(o)}`)], score }
  for (const o of otros) reasons.push(`Otro síntoma a vigilar: ${otroSintomaTexto(o)}`)

  reasons.push(...ej.ambar)
  const moderate = symptomDefs.filter((d) => (s[d.key] ?? 0) === 2).length
  if (moderate >= 2) reasons.push(`${moderate} síntomas moderados el mismo día`)
  if (score >= 6) reasons.push(`Suma de síntomas alta (${score})`)
  const yesterday = prev[0]
  const before = prev[1]
  if (yesterday && before) {
    for (const def of symptomDefs) {
      const a = before.symptoms?.[def.key] ?? 0
      const b = yesterday.symptoms?.[def.key] ?? 0
      const c = s[def.key] ?? 0
      if (c > b && b > a) reasons.push(`${def.label}: empeora dos días seguidos`)
    }
  }
  const intake = (l: DailyLog) => {
    const fr = l.meals.map((m) => m.fraction).filter((f): f is NonNullable<typeof f> => f != null)
    return fr.length ? (fr as number[]).reduce((x, y) => x + y, 0) / fr.length : null
  }
  const iToday = intake(log)
  const iYest = yesterday ? intake(yesterday) : null
  if (iToday != null && iYest != null && iToday < 0.5 && iYest < 0.5) reasons.push('Come menos de la mitad dos días seguidos')
  const noStool = [log, ...prev.slice(0, 2)].every((l) => l && (l.stools_n ?? 0) === 0 && l.stools_n != null)
  if (noStool && prev.length >= 2) reasons.push('Sin deposición 3 días')
  if (log.urine_amount === 'menos' && (log.urine_color ?? 0) >= 4) reasons.push('Orina escasa y oscura')
  const weights = [log, ...prev].map((l) => l?.weight).filter((w): w is number => w != null)
  if (weights.length >= 3 && weights[0] < weights[1] && weights[1] < weights[2]) reasons.push('Peso bajando en dos pesadas seguidas')

  if (reasons.length) return { level: 'amarillo', reasons, score }
  return { level: 'verde', reasons: [], score }
}

/** Dosis acumulada por fármaco (mg/m²) a partir de las dosis reales registradas. */
export function cumulativeDoses(cycles: Cycle[]): Record<string, number> {
  const acc: Record<string, number> = {}
  for (const c of cycles) {
    for (const [drug, dose] of Object.entries(c.actual_dose_mg_m2 ?? {})) acc[drug] = (acc[drug] ?? 0) + (dose || 0)
  }
  return acc
}
/** 0.52.0 · Montserrate, 03/12/2026: solo cuenta lo que pone el informe de alta; no se rellena ninguna dosis por nuestra cuenta.
 *  Por fármaco: lo sumado y los ciclos ya administrados que no tienen dosis apuntada («falta dosis del ciclo X»).
 *  Administrado = tiene inicio real o su fecha prevista ya ha pasado. Una dosis vacía o 0 cuenta como «sin dosis». */
export const DOSE_DRUGS = ['MTX', 'CDDP', 'ADM', 'HDIFO'] as const
export function cumulativeDoseStatus(cycles: Cycle[], today: string) {
  const out: Record<string, { sum: number; counted: Cycle[]; missing: Cycle[] }> = {}
  const sorted = [...cycles].sort((a, b) => (a.start_at ?? a.planned_date).localeCompare(b.start_at ?? b.planned_date))
  for (const c of sorted) {
    const given = !!c.start_at || (c.planned_date ?? '').slice(0, 10) < today
    if (!given) continue
    for (const d of c.drugs ?? []) {
      if (!(DOSE_DRUGS as readonly string[]).includes(d)) continue
      const e = (out[d] ??= { sum: 0, counted: [], missing: [] })
      const v = c.actual_dose_mg_m2?.[d]
      if (v && v > 0) { e.sum += v; e.counted.push(c) } else e.missing.push(c)
    }
  }
  return out
}
export function sinDosis(c: Cycle, today: string): string[] {
  const given = !!c.start_at || (c.planned_date ?? '').slice(0, 10) < today
  if (!given) return []
  return (c.drugs ?? []).filter((d) => (DOSE_DRUGS as readonly string[]).includes(d) && !(c.actual_dose_mg_m2?.[d] && c.actual_dose_mg_m2[d] > 0))
}
export const DOSE_THRESHOLDS: Record<string, { warn: number; label: string }> = {
  ADM: { warn: 360, label: 'Antraciclina: umbral clásico de cardiotoxicidad 450-500 mg/m²' },
  CDDP: { warn: 480, label: 'Cisplatino: vigilancia renal y auditiva intensiva' },
}

/** Día de cisplatino: en ciclo con CDDP (perfusión de 48 h) → menos hidrato y grasa en los platos. */
/** Día con perfusión de metotrexato registrada en Tratamiento: del inicio al fin de la perfusión
 *  (si no consta el fin, solo el día de inicio; si no consta el inicio, la fecha prevista). Decisión 27/09/2026. */
export function isMtxPerfusionDay(cycles: Cycle[], date: string) {
  return cycles.some((c) => {
    if (!(c.drugs ?? []).includes('MTX')) return false
    const s = (c.start_at ?? c.planned_date).slice(0, 10)
    const e = (c.end_at ?? c.start_at ?? c.planned_date).slice(0, 10)
    return s <= date && date <= e
  })
}
export function isCisplatinDay(ctx: CycleContext) {
  return !!ctx.cycle && ctx.inCycle && ctx.cycle.drugs.includes('CDDP')
}
const CORTICO_RE = /dexametasona|metilpred|hidrocortisona|prednis|corticoide/i
/** 0.41.1 · El corticoide IV se apunta como una fila más del protocolo antiemético, con su casilla «¿Corticoide IV?».
 *  Se siguen reconociendo los ciclos antiguos (casilla suelta y filas de «durante la perfusión»). */
export function corticoidRows(c: Pick<Cycle, 'antiemetic' | 'other_meds'>): MedRow[] {
  const ae = (c.antiemetic?.items ?? []).filter((m) => m.corticoid || CORTICO_RE.test(m.name ?? ''))
  const inf = (c.other_meds?.infusion ?? []).filter((m) => CORTICO_RE.test(m.name ?? ''))
  return [...ae, ...inf]
}
export function hasCorticoid(c: Pick<Cycle, 'corticoid_iv' | 'antiemetic' | 'other_meds'>): boolean {
  return !!c.corticoid_iv || corticoidRows(c).length > 0
}
/** Texto corto del corticoide: «dexametasona 4 mg · cada 8 h». */
export function corticoidText(c: Pick<Cycle, 'corticoid_detail' | 'antiemetic' | 'other_meds'>): string {
  const rows = corticoidRows(c).filter((m) => m.name?.trim())
  if (rows.length) return rows.map((m) => `${m.name}${m.mg ? ` ${m.mg} mg` : ''}${m.posology ? ` · ${m.posology}` : ''}`).join('; ')
  return c.corticoid_detail ?? ''
}
/** Corticoide intravenoso en el ciclo actual o en los últimos días (repercute en glucosa y sueño). */
export function corticoidAlert(cycles: Cycle[], date: string): Cycle | null {
  for (const c of cycles) {
    if (!hasCorticoid(c)) continue
    const d0 = (c.start_at ?? c.planned_date).slice(0, 10)
    const d = diffDays(date, d0)
    if (d >= 0 && d <= 5) return c
  }
  return null
}

/** Fecha (YYYY-MM-DD) del final de la última quimio iniciada hasta `date` (fin de la infusión o, si no consta, inicio). */
export function lastChemoDate(cycles: Cycle[], date: string): string | null {
  const started = cycles
    .filter((c) => (c.start_at ?? c.planned_date).slice(0, 10) <= date)
    .map((c) => (c.end_at ?? c.start_at ?? c.planned_date).slice(0, 10))
    .filter((d) => d <= date)
    .sort()
  return started.length ? started[started.length - 1] : null
}

/** Productos que cuentan los días desde el final del ciclo (el cisplatino + adriamicina) y no desde
 *  la última quimio. Decisión de Montserrate (27/09/2026): solo el ginseng. */
export function countsFromCycleEnd(p: { name?: string }): boolean {
  return /ginseng/i.test(p.name ?? '')
}

export interface AfterChemoGate {
  /** Desde cuándo se puede dar (null = aún no se sabe: falta la fecha del cisplatino + adriamicina). */
  from: string | null
  /** Fecha de la quimio desde la que se cuenta. */
  chemo: string | null
  waiting: boolean
  /** 'ultima' = desde la última quimio · 'fin_ciclo' = desde el cisplatino + adriamicina que cierra el ciclo. */
  basis: 'ultima' | 'fin_ciclo'
  /** La fecha del cisplatino + adriamicina es la prevista, todavía no la real. */
  planned?: boolean
}

/** Regla «empezar N días después de la quimio»: devuelve desde cuándo se puede dar y si hoy aún no toca.
 *  El ginseng cuenta desde el final del ciclo: si la última sesión fue solo metotrexato, espera
 *  al cisplatino + adriamicina de ese ciclo. */
export function afterChemoGate(p: { name?: string; after_chemo_days?: number | null }, cycles: Cycle[], date: string): AfterChemoGate | null {
  if (!p.after_chemo_days) return null
  const n = p.after_chemo_days
  if (!countsFromCycleEnd(p)) {
    const chemo = lastChemoDate(cycles, date)
    if (!chemo) return null
    const from = addDays(chemo, n)
    return { from, chemo, waiting: date < from, basis: 'ultima' }
  }
  const startOf = (c: Cycle) => (c.start_at ?? c.planned_date).slice(0, 10)
  const closes = (c: Cycle) => (c.drugs ?? []).includes('CDDP') || (c.drugs ?? []).includes('ADM')
  const started = cycles.filter((c) => startOf(c) <= date).sort((a, b) => startOf(a).localeCompare(startOf(b)))
  const last = started.at(-1)
  if (!last) return null
  if (closes(last)) {
    const chemo = (last.end_at ?? last.start_at ?? last.planned_date).slice(0, 10)
    const from = addDays(chemo, n)
    return { from, chemo, waiting: date < from, basis: 'fin_ciclo' }
  }
  // La última sesión fue solo metotrexato: hay que esperar al cisplatino + adriamicina de este ciclo.
  const next = cycles.filter((c) => closes(c) && startOf(c) > date).sort((a, b) => startOf(a).localeCompare(startOf(b)))[0]
  if (next) return { from: addDays(startOf(next), n), chemo: startOf(next), waiting: true, basis: 'fin_ciclo', planned: true }
  return { from: null, chemo: null, waiting: true, basis: 'fin_ciclo' }
}

/** Los ciclos se cuentan POR MEDICAMENTO, no por combinación: el 1º de
 *  metotrexato, el 1º de cisplatino, el 1º de adriamicina, el 2º de
 *  metotrexato… Una sesión con dos fármacos cuenta uno para cada uno. */
export function drugOrdinal(cycles: Cycle[], drug: string, c: { id?: string; planned_date?: string }) {
  const upTo = c.planned_date ?? '9999-99-99'
  return cycles.filter((x) => x.id !== c.id && (x.drugs ?? []).includes(drug as Cycle['drugs'][number]) && x.planned_date <= upTo).length + 1
}

/** «Metotrexato 2º» · «Cisplatino 1º + Doxorrubicina (adriamicina) 1º» */
export function cycleTitle(cycles: Cycle[], c: { id?: string; planned_date?: string; drugs?: Cycle['drugs'] }) {
  const ds = c.drugs ?? []
  if (!ds.length) return 'Ciclo nuevo'
  return ds.map((d) => `${DRUG_LABELS[d] ?? d} ${drugOrdinal(cycles, d, c)}º`).join(' + ')
}

/** Versión corta para las cabeceras de día: «MTX 2º» · «CDDP 1º + ADM 1º» */
export function cycleTitleShort(cycles: Cycle[], c: { id?: string; planned_date?: string; drugs?: Cycle['drugs'] }) {
  const ds = c.drugs ?? []
  if (!ds.length) return 'ciclo'
  return ds.map((d) => `${d} ${drugOrdinal(cycles, d, c)}º`).join(' + ')
}

/** Gravedad de los vómitos del día a partir de los episodios (para el semáforo):
 *  0 ninguno · 1 uno · 2 dos · 3 tres o más, o alguno con sangre / posos / escopetazo / fecaloideo, o no retiene líquidos. */
export function vomitSeverity(extra?: DailyLog['extra'] | null): 0 | 1 | 2 | 3 {
  const eps = extra?.vomits ?? []
  if (!eps.length) return extra?.vomit_no_liquids ? 3 : 0
  const alerta = eps.some((e) => e.kind === 'sangre' || e.kind === 'posos' || e.kind === 'escopetazo' || e.kind === 'fecaloideo')
  if (alerta || extra?.vomit_no_liquids || eps.length >= 3) return 3
  return eps.length >= 2 ? 2 : 1
}
