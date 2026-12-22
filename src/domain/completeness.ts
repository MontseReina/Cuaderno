import { pasosHechos } from './circuito'
import type { DailyLog } from '../store/types'
import type { MedProgress } from './medication'
import { tomada } from './kcal'

export type CheckGroup = 'Signos y síntomas' | 'Medicación' | 'Nutrición' | 'Hidratación' | 'Ejercicio' | 'Biohacking'

export interface CheckItem {
  key: string
  label: string
  done: boolean
  /** El Diario es el registro principal. */
  diario?: boolean
  /** Pantalla donde se rellena. */
  group: CheckGroup
  /** Dónde se rellena (para el enlace). */
  to: string
}

/** Lo que falta, agrupado por pantalla, para el aviso de la portada. */
export interface MissingGroup {
  group: CheckGroup
  to: string
  n: number
  labels: string[]
}

export interface Completeness {
  items: CheckItem[]
  done: number
  total: number
  /** rojo: nada registrado · amarillo: a medias · verde: todo el registro del día. */
  level: 'rojo' | 'amarillo' | 'verde'
  missing: CheckItem[]
  /** Lo que falta, agrupado por pantalla (Signos y síntomas, Nutrición, Hidratación, Ejercicio). */
  missingGroups: MissingGroup[]
}

/** ¿Está el registro del día completo? Diario + comidas y líquidos + actividad del día.
 *  Protocolo: menos de la mitad → rojo · de la mitad en adelante → naranja · todo → verde. */
/** Los síntomas no son un punto obligatorio: si no se marca nada, es que no hay síntomas. */
export function dayCompleteness(log: DailyLog | undefined, date: string, med?: MedProgress, tomasMeta = 3): Completeness {
  const diario = `/diario/${date}`
  const has = (v: unknown) => v !== undefined && v !== null && v !== ''
  const items: CheckItem[] = [
    { key: 'location', label: 'Dónde está', done: has(log?.location), to: diario, diario: true, group: 'Signos y síntomas' },
    { key: 'temp', label: 'Temperatura', done: has(log?.temp_max) || !!log?.extra?.not_measured?.temp, to: diario, diario: true, group: 'Signos y síntomas' },
    { key: 'orina', label: 'Orina', done: has(log?.urine_color) || has(log?.urine_amount) || !!log?.extra?.not_measured?.urine, to: diario, diario: true, group: 'Signos y síntomas' },
    { key: 'deposiciones', label: 'Deposiciones', done: has(log?.stools_n), to: diario, diario: true, group: 'Signos y síntomas' },
    { key: 'dolor', label: 'Dolor', done: has(log?.pain_max), to: diario, diario: true, group: 'Signos y síntomas' },
    { key: 'fatiga', label: 'Fatiga', done: has(log?.fatigue), to: diario, diario: true, group: 'Signos y síntomas' },
    { key: 'animo', label: 'Ánimo', done: has(log?.mood_child), to: diario, diario: true, group: 'Signos y síntomas' },
    { key: 'preventivos', label: 'Cuidados preventivos', done: Object.values(log?.preventive ?? {}).some(Boolean), to: diario, diario: true, group: 'Signos y síntomas' },
    {
      key: 'medicacion',
      label: med && med.planned > 0 ? `Tomas de medicación (${med.taken}/${med.planned})` : 'Tomas de medicación',
      done: !med || med.planned === 0 || med.taken >= med.planned,
      to: '/medicacion',
      group: 'Medicación',
    },
    // 0.34.0: tantas tomas hechas como pide el día (4 en semana de quimio, 5 en el resto), igual que los avisos.
    { key: 'comidas', label: 'Comidas', done: (log?.meals ?? []).filter((m) => tomada(m)).length >= tomasMeta, to: `/nutricion/${date}`, group: 'Nutrición' },
    {
      key: 'liquidos',
      label: 'Líquidos',
      done: (log?.fluids_total_ml ?? 0) > 0 || (log?.water_ml ?? 0) > 0 || (log?.broth_cups ?? 0) > 0 || (log?.seawater_ml ?? 0) > 0,
      to: `/hidratacion/${date}`,
      group: 'Hidratación',
    },
    {
      key: 'biohacking',
      label: 'Sueño y sincronizadores',
      done: has(log?.sleep_start) || has(log?.sleep_end) || !!log?.wakeups
        || [log?.ir_morning, log?.ir_night, log?.glasses, log?.daylight_morning, log?.daylight_afternoon, log?.sun_exposure].some(Boolean)
        || Object.keys(log?.extra?.sync ?? {}).length > 0,
      to: `/biohacking/${date}`,
      group: 'Biohacking',
    },
    {
      key: 'ejercicio',
      label: 'Ejercicio',
      // 0.32.0: cuenta cualquier cosa apuntada en la agenda de Ejercicio, también «hoy no se ha hecho».
      done: has(log?.steps) || has(log?.activity_min) || Object.values(log?.activity ?? {}).some(Boolean)
        || Object.values(log?.extra?.move_after ?? {}).some(Boolean)
        || pasosHechos(log?.extra?.circuito) > 0
        || Object.values(log?.extra?.mano ?? {}).some(Boolean)
        || Object.values(log?.extra?.functional ?? {}).some((v) => v !== undefined && v !== null && v !== '')
        || Object.values(log?.extra?.ex_no ?? {}).some(Boolean),
      to: `/ejercicio/${date}`,
      group: 'Ejercicio',
    },
  ]
  const done = items.filter((i) => i.done).length
  const total = items.length
  const half = Math.ceil(total / 2)
  return {
    items,
    done,
    total,
    level: done === total ? 'verde' : done >= half ? 'amarillo' : 'rojo',
    missing: items.filter((i) => !i.done),
    missingGroups: groupMissing(items),
  }
}

function groupMissing(items: CheckItem[]): MissingGroup[] {
  const out: MissingGroup[] = []
  for (const i of items.filter((x) => !x.done)) {
    const g = out.find((x) => x.group === i.group)
    if (g) { g.n++; g.labels.push(i.label.toLowerCase()) }
    else out.push({ group: i.group, to: i.to, n: 1, labels: [i.label.toLowerCase()] })
  }
  return out
}
