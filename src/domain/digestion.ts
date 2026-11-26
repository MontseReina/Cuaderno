/** 0.51.0 · Resumen de digestión, boca, piel y uñas de un día, compartido por el parte de la mañana, el informe
 *  semanal, las alertas de signos y la exportación (así todos dicen lo mismo). Puro: sin base de datos. */
import type { DailyLog } from '../store/types'
import {
  ABD_ZONES, DIGEST_SIGNS, DISTENSION_LEVELS, HUNGER_LEVELS, LEFT_REASONS, MOUTH_SIGNS, NAIL_SIGNS, SKIN_SIGNS,
  STOOL_COLORS, STOOL_SIGNS, TOMAS,
} from './catalogs'

const marcados = <T extends { key: string; label: string }>(items: T[], v?: Partial<Record<string, boolean>>) => items.filter((x) => v?.[x.key])
const bajo = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

export interface ResumenBoca { muc: number; signos: string[]; alerta: boolean }
export function resumenBoca(l?: DailyLog | null): ResumenBoca {
  const m = marcados(MOUTH_SIGNS, l?.extra?.mouth)
  return { muc: l?.symptoms?.mucositis ?? 0, signos: m.map((x) => bajo(x.label)), alerta: m.some((x) => x.alerta) }
}

export interface ResumenPiel { sev: number; signos: string[]; donde?: string; alerta: boolean }
export function resumenPiel(l?: DailyLog | null): ResumenPiel {
  const m = marcados(SKIN_SIGNS, l?.extra?.skin)
  const otro = l?.extra?.skin_other?.trim()
  return { sev: l?.symptoms?.piel ?? 0, signos: [...m.map((x) => bajo(x.label)), ...(otro ? [otro] : [])], donde: l?.extra?.skin_where?.trim() || undefined, alerta: m.some((x) => x.alerta) }
}

/** null = no se miraron; [] = sin cambios. */
export function resumenUnas(l?: DailyLog | null): string[] | null {
  const n = l?.extra?.nails
  const m = marcados(NAIL_SIGNS, n)
  if (m.length) return m.map((x) => bajo(x.label))
  return n?.sin_cambios ? [] : null
}

export interface ResumenHeces { color?: string; colorAlerta: boolean; senales: string[] }
export function resumenHeces(l?: DailyLog | null): ResumenHeces {
  const c = STOOL_COLORS.find((x) => x.key === l?.stool_color)
  return { color: c ? bajo(c.label) : undefined, colorAlerta: !!c?.alerta, senales: marcados(STOOL_SIGNS, l?.extra?.stool_signs).map((x) => bajo(x.label)) }
}

export interface ResumenTripa { nivel: number; nivelTxt: string; desde?: string; zonas: string[]; comidas: string[]; alimento?: string; digestion: string[] }
export function resumenTripa(l?: DailyLog | null): ResumenTripa {
  const d = l?.extra?.distension
  const nivel = d?.level ?? Math.min(3, l?.symptoms?.distension ?? 0)
  return {
    nivel, nivelTxt: bajo(DISTENSION_LEVELS[nivel] ?? ''),
    desde: d?.from || undefined,
    zonas: (d?.zones ?? []).map((z) => ABD_ZONES.find((a) => a.key === z)?.label).filter((x): x is string => !!x).map(bajo),
    comidas: (d?.meals ?? []).map((m) => TOMAS.find((t) => t.key === m)?.label ?? m).map(bajo),
    alimento: d?.food?.trim() || undefined,
    digestion: marcados(DIGEST_SIGNS, l?.extra?.digest).map((x) => bajo(x.label)),
  }
}

export function hambre(l?: DailyLog | null): { v: number; txt: string } | null {
  const h = l?.extra?.hunger
  return h == null ? null : { v: h, txt: bajo(HUNGER_LEVELS[h]?.label ?? '') }
}

const FR: Record<string, string> = { '0': 'no', '0.1': 'casi nada', '0.25': '¼', '0.5': 'media', '0.75': '¾' }
/** Ingestas que no se terminaron, con su motivo. */
export function motivosNoTermina(l?: DailyLog | null): { toma: string; cuanto: string; motivos: string[] }[] {
  return (l?.meals ?? [])
    .filter((m) => m.fraction != null && m.fraction < 1)
    .map((m) => ({
      toma: TOMAS.find((t) => t.key === m.slot)?.label ?? m.slot,
      cuanto: FR[String(m.fraction)] ?? String(m.fraction),
      motivos: [...(m.left_reasons ?? []).map((k) => LEFT_REASONS.find((r) => r.key === k)?.label ?? k).map(bajo), ...(m.left_other?.trim() ? [m.left_other.trim()] : [])],
    }))
}

/** Cuenta de motivos en varios días (para el informe semanal). */
export function recuentoMotivos(logs: (DailyLog | null | undefined)[]): { motivo: string; n: number }[] {
  const c = new Map<string, number>()
  for (const l of logs) for (const x of motivosNoTermina(l)) for (const m of x.motivos) c.set(m, (c.get(m) ?? 0) + 1)
  return [...c.entries()].map(([motivo, n]) => ({ motivo, n })).sort((a, b) => b.n - a.n)
}
