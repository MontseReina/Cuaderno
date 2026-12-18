import type { DailyLog, PreventiveMark } from '../store/types'
import { FATIGUE_LABELS, HUNGER_LEVELS, MOUTH_SIGNS, PHLEGM_COLORS, SKIN_SIGNS, SYMPTOMS } from './catalogs'

/** 0.54.0 · «Igual que ayer» en Signos y síntomas (Montserrate, 18/12/2026).
 *  Copia lo habitual del día anterior a lo que hoy está SIN marcar; nunca pisa lo ya apuntado.
 *  No copia lo que hay que medir, contar o mirar cada día, ni los signos de alarma: si se arrastrasen solos,
 *  una fiebre, un estreñimiento o un sangrado podrían salir mal en el parte, en los avisos y en los informes. */

/** Síntomas que se vuelven a valorar cada día (nunca se copian). Los «dx_» (signos de alerta de diagnósticos) tampoco. */
const SINTOMAS_DE_HOY = new Set(['fiebre', 'vomitos', 'nauseas', 'sangrado', 'disnea', 'somnolencia', 'mareo', 'infeccion', 'reaccion_infusion', 'distension'])
const BOCA_DE_HOY = new Set<string>(['sangrado', 'dolor_tragar'])
const PIEL_DE_HOY = new Set<string>(['amarillenta', 'moratones'])
/** Cuidados que son una comprobación del día: hay que mirarlo hoy para poder marcarlo. */
const CUIDADOS_DE_HOY = new Set(['boca_revisada', 'aposito', 'zona_cateter', 'temperatura', 'liquidos_mtx', 'epsom_mtx'])

type Extra = NonNullable<DailyLog['extra']>
export interface CopiaDeAyer {
  campos: Partial<DailyLog>
  extra: Partial<Extra>
  /** Cuántas cosas se copian (0 = no hay nada que copiar). */
  n: number
  /** Lo que ayer estaba marcado, no se copia y conviene mirar hoy. */
  revisar: string[]
}

const vacio = (v: unknown) => v === undefined || v === null || v === ''

export function copiaDeAyer(ayer: DailyLog | undefined, hoy: DailyLog, cuidadosDeHoy: string[], sintomasDeHoy: string[]): CopiaDeAyer {
  const campos: Record<string, unknown> = {}
  const extra: Record<string, unknown> = {}
  const revisar: string[] = []
  let n = 0
  if (!ayer) return { campos, extra, n, revisar } as CopiaDeAyer
  const ax = ayer.extra ?? {}
  const hx = hoy.extra ?? {}

  const campo = (k: keyof DailyLog, copiable: boolean, aviso?: string) => {
    if (vacio(ayer[k]) || !vacio(hoy[k])) return
    if (copiable) { campos[k] = ayer[k]; n++ } else if (aviso) revisar.push(aviso)
  }
  campo('location', ayer.location === 'casa' || ayer.location === 'ingreso')
  if (!hx.not_measured?.urine) {
    campo('urine_color', (ayer.urine_color ?? 0) <= 4, 'orina oscura o de color raro')
    campo('urine_amount', ayer.urine_amount !== 'menos', 'orinaba menos de lo habitual')
  }
  campo('pain_max', (ayer.pain_max ?? 0) < 4, `dolor ${ayer.pain_max}/10`)
  if (campos.pain_max && ayer.pain_location && vacio(hoy.pain_location)) campos.pain_location = ayer.pain_location
  campo('fatigue', (ayer.fatigue ?? 0) < FATIGUE_LABELS.length - 1, 'fatiga máxima')
  campo('mood_child', true)
  if (!vacio(ax.hunger) && vacio(hx.hunger)) {
    if (ax.hunger === 0) revisar.push(HUNGER_LEVELS[0].label.toLowerCase())
    else { extra.hunger = ax.hunger; n++ }
  }

  // Síntomas: solo los habituales y sin ser intensos.
  const sint = { ...hoy.symptoms }
  let cambia = false
  for (const [k, v] of Object.entries(ayer.symptoms ?? {})) {
    if (!v || hoy.symptoms?.[k] != null) continue
    const nombre = SYMPTOMS.find((s) => s.key === k)?.label
    const color = PHLEGM_COLORS.find((p) => p.value === ax.phlegm_color)
    const alarma = SINTOMAS_DE_HOY.has(k) || k.startsWith('dx_') || v >= 3 || (k === 'flemas' && !!color?.alerta)
    if (alarma) { revisar.push((nombre ?? k.replace(/^dx_/, '').replace(/_/g, ' ')).toLowerCase()); continue }
    if (k !== 'piel' && k !== 'mucositis' && !sintomasDeHoy.includes(k)) continue
    sint[k] = v; cambia = true; n++
    if (k === 'flemas' && ax.phlegm_color && vacio(hx.phlegm_color)) extra.phlegm_color = ax.phlegm_color
  }
  if (cambia) campos.symptoms = sint

  const signos = (k: 'mouth' | 'skin', deHoy: Set<string>, lista: { key: string; label: string }[]) => {
    const a = (ax[k] ?? {}) as Record<string, boolean>
    const h = (hx[k] ?? {}) as Record<string, boolean>
    const out = { ...h }
    let c = false
    for (const [s, v] of Object.entries(a)) {
      if (!v || h[s] != null) continue
      if (deHoy.has(s)) { revisar.push((lista.find((x) => x.key === s)?.label ?? s).toLowerCase()); continue }
      out[s] = true; c = true; n++
    }
    if (c) extra[k] = out
  }
  signos('mouth', BOCA_DE_HOY, MOUTH_SIGNS)
  signos('skin', PIEL_DE_HOY, SKIN_SIGNS)
  if (extra.skin && ax.skin_where && vacio(hx.skin_where)) extra.skin_where = ax.skin_where
  if (Object.values(ax.nails ?? {}).some(Boolean) && !Object.values(hx.nails ?? {}).some(Boolean)) { extra.nails = { ...ax.nails }; n++ }

  for (const o of ax.other_symptoms ?? []) {
    if (o.text?.trim() && !(hx.other_symptoms ?? []).some((h) => h.text?.trim().toLowerCase() === o.text.trim().toLowerCase())) revisar.push(o.text.trim().toLowerCase())
  }
  if (ayer.stools_n === 0 && vacio(hoy.stools_n)) revisar.push('no hizo caca')

  // Cuidados preventivos: ✓ y NP. Un ✗ de ayer se deja en blanco para que hoy se decida.
  const prev: Record<string, PreventiveMark> = { ...hoy.preventive }
  let cp = false
  for (const k of cuidadosDeHoy) {
    const v = ayer.preventive?.[k]
    if (CUIDADOS_DE_HOY.has(k) || (v !== true && v !== 'np') || hoy.preventive?.[k]) continue
    prev[k] = v; cp = true; n++
  }
  if (cp) campos.preventive = prev

  return { campos, extra, n, revisar: [...new Set(revisar)] } as CopiaDeAyer
}
