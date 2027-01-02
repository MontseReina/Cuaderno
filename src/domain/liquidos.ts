/** 0.65.0 · Líquidos del ingreso y peso real (pedido de Montserrate, 02/01/2027).
 *
 *  En ingreso con perfusión y sueros la báscula sube por el líquido que entra, y esa subida no es peso de Unai.
 *  - Peso del ingreso: la pesada del primer día del ingreso (se pesa antes de conectar la perfusión). Es el peso real.
 *  - Cada mañana se apuntan los datos de enfermería de las últimas 24 h: sueros + perfusión (ml) y orina (ml).
 *    Lo bebido sale de Hidratación del día anterior (las 24 h que cubren esos datos).
 *  - Balance del día = sueros + bebido − orina. 1 ml de líquido ≈ 1 g. Es aproximado: no cuenta sudor ni aliento.
 *  - Peso real estimado:
 *      · con el balance de TODOS los días desde el ingreso: báscula − balance acumulado;
 *      · si falta algún día: lo que sube sobre el peso del ingreso se aparta como líquido (lo que baja cuenta siempre).
 *  - En casa (o el mismo día del ingreso) el peso de la báscula es el real. */
import type { DailyLog, WeightEntry } from '../store/types'
import { addDays } from './dates'
import { liquidosDelDia } from './avisos'

/** Marca en la nota de la pesada: se pesó con sueros o perfusión puestos. */
export const NOTA_SUEROS = 'Con sueros'
export const conSueros = (notes?: string | null) => /con sueros/i.test(notes ?? '')

export interface DiaLiquidos {
  /** Día en que se apuntaron los datos (cubren las 24 h hasta esa mañana). */
  d: string
  sueros: number | null
  bebido: number | null
  orina: number | null
  /** sueros + bebido − orina (null si falta sueros u orina). */
  balance: number | null
  fuente: 'enfermeria' | 'familia' | null
}

export interface PesoIngreso {
  inicio: string
  pesoIngreso: { kg: number; fecha: string } | null
  dias: DiaLiquidos[]
  /** Suma de los balances apuntados (ml). */
  acumulado: number | null
  /** Días desde el ingreso sin sueros u orina apuntados. */
  faltan: string[]
  /** Pesada de la báscula que se está valorando. */
  bascula: { kg: number; fecha: string } | null
  /** Peso real estimado y kilos apartados como líquido (null si no aplica). */
  real: number | null
  liquidoKg: number | null
  metodo: 'balance' | 'ingreso' | null
}

const r2 = (n: number) => Math.round(n * 100) / 100
const enIngreso = (l?: DailyLog) => l?.location === 'ingreso'

/** Primer día del ingreso en curso en `date` (null si ese día no está ingresado). El día `date` puede no tener registro (o «dónde está») todavía. */
export function inicioIngreso(date: string, logs: DailyLog[]): string | null {
  const byDate = new Map(logs.filter((l) => !l.deleted_at).map((l) => [l.date, l]))
  let d = date
  // Hoy todavía sin registro o sin «dónde está» marcado: vale lo del día anterior.
  if (!byDate.get(d)?.location) { if (!enIngreso(byDate.get(addDays(d, -1)))) return null; d = addDays(d, -1) }
  if (!enIngreso(byDate.get(d))) return null
  while (enIngreso(byDate.get(addDays(d, -1)))) d = addDays(d, -1)
  return d
}

export function diaLiquidos(d: string, logs: DailyLog[]): DiaLiquidos {
  const log = logs.find((l) => l.date === d && !l.deleted_at)
  const ant = logs.find((l) => l.date === addDays(d, -1) && !l.deleted_at)
  const sueros = log?.extra?.iv_ml ?? null
  const orina = log?.urine_ml ?? null
  const bebidoV = ant ? liquidosDelDia(ant) : 0
  const bebido = bebidoV > 0 ? bebidoV : null
  return { d, sueros, bebido, orina, balance: sueros != null && orina != null ? sueros + (bebido ?? 0) - orina : null, fuente: log?.extra?.liq_src ?? null }
}

/** Una pesada por día (la última apuntada). */
function pesadas(weights: Pick<WeightEntry, 'at' | 'kg' | 'deleted_at'>[]) {
  const ws = weights.filter((w) => !w.deleted_at).sort((a, b) => a.at.localeCompare(b.at))
  return [...new Map(ws.map((w) => [w.at.slice(0, 10), { kg: w.kg, fecha: w.at.slice(0, 10) }])).values()]
}

/** Estado del ingreso en `date`: null si ese día está en casa. */
export function pesoIngreso(date: string, logs: DailyLog[], weights: Pick<WeightEntry, 'at' | 'kg' | 'deleted_at'>[]): PesoIngreso | null {
  const inicio = inicioIngreso(date, logs)
  if (!inicio) return null
  const ps = pesadas(weights).filter((p) => p.fecha <= date)
  const pIng = ps.filter((p) => p.fecha <= inicio).pop() ?? null
  const bascula = ps[ps.length - 1] ?? null
  const dias: DiaLiquidos[] = []
  for (let d = addDays(inicio, 1); d <= date; d = addDays(d, 1)) dias.push(diaLiquidos(d, logs))
  const conDato = dias.filter((x) => x.balance != null)
  const acumulado = conDato.length ? conDato.reduce((a, x) => a + x.balance!, 0) : null
  const faltan = dias.filter((x) => x.balance == null).map((x) => x.d)
  const out: PesoIngreso = { inicio, pesoIngreso: pIng, dias, acumulado, faltan, bascula, real: null, liquidoKg: null, metodo: null }
  // Solo se corrige una pesada hecha después del día del ingreso.
  if (!bascula || bascula.fecha <= inicio) return out
  const hastaPesada = dias.filter((x) => x.d <= bascula.fecha)
  if (hastaPesada.length && hastaPesada.every((x) => x.balance != null)) {
    const acum = hastaPesada.reduce((a, x) => a + x.balance!, 0)
    out.real = r2(bascula.kg - acum / 1000); out.metodo = 'balance'
  } else if (pIng) {
    out.real = Math.min(bascula.kg, pIng.kg); out.metodo = 'ingreso'
  }
  if (out.real != null) out.liquidoKg = r2(bascula.kg - out.real)
  return out
}

const es = (n: number, dec = 2) => String(Math.round(n * 10 ** dec) / 10 ** dec).replace('.', ',')
const miles = (n: number) => String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
export const mlConSigno = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${miles(n)} ml`
const diaMes = (d: string) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`

/** Líneas para el parte de la mañana. */
export function textoIngreso(p: PesoIngreso): { peso: string; balance: string; falta: string; dia: string } {
  const peso = p.real != null && p.bascula && p.liquidoKg != null
    ? `Báscula ${es(p.bascula.kg)} kg · peso real estimado ${es(p.real)} kg · ${p.liquidoKg > 0 ? `${es(p.liquidoKg)} kg apartados como líquido` : p.liquidoKg < 0 ? `${es(-p.liquidoKg)} kg por debajo de la báscula (balance negativo)` : 'sin líquido apartado'}${p.metodo === 'balance' ? ' (según el balance)' : ' (lo que sube sobre el peso del ingreso; falta el balance para confirmarlo)'}`
    : ''
  const balance = p.acumulado != null ? `Balance desde el ingreso (${diaMes(p.inicio)}): ${mlConSigno(p.acumulado)} ≈ ${p.acumulado >= 0 ? '+' : '−'}${es(Math.abs(p.acumulado) / 1000)} kg` : ''
  const falta = p.faltan.length ? `Faltan sueros y orina de 24 h: ${p.faltan.map(diaMes).join(', ')}` : ''
  const hoy = p.dias[p.dias.length - 1]
  const dia = hoy ? [
    `Últimas 24 h: entra ${hoy.sueros != null ? miles(hoy.sueros) + ' ml de sueros' : 'sueros sin apuntar'}${hoy.bebido != null ? ` + ${miles(hoy.bebido)} ml bebidos` : ''}`,
    `sale ${hoy.orina != null ? miles(hoy.orina) + ' ml de orina' : 'orina sin apuntar'}`,
    hoy.balance != null ? `balance ${mlConSigno(hoy.balance)}` : '',
    hoy.fuente === 'enfermeria' ? 'dato de enfermería' : hoy.fuente === 'familia' ? 'medido por la familia' : '',
  ].filter(Boolean).join(' · ') : ''
  return { peso, balance, falta, dia }
}
