/** 0.62.0 · Control del peso frente a un peso de referencia (pedido de Montserrate, 29/12/2026, por el cambio de dieta).
 *  Referencia: 23,8 kg (última pesada, 15/12/2026). No debe llegar a perder el 5 % de ese peso (22,61 kg).
 *  Colores: verde si pierde menos del 2 %, naranja del 2 % en adelante, rojo al llegar al 5 %.
 *  El 2 % es el corte que ya usaba el parte entre dos pesadas; el 5 % es el límite que ha fijado ella.
 *  Para cambiar la referencia basta con cambiar PESO_REF (lo usan la app y el servidor de avisos). */
export const PESO_REF = { kg: 23.8, fecha: '2026-12-15' }
export const PESO_PERDIDA_MAX_PCT = 5
export const PESO_AVISO_PCT = 2
const r2 = (n: number) => Math.round(n * 100) / 100
/** Peso en el que se alcanza el límite: 22,61 kg. */
export const PESO_LIMITE_KG = r2(PESO_REF.kg * (1 - PESO_PERDIDA_MAX_PCT / 100))

export interface DesviacionPeso {
  refKg: number
  limiteKg: number
  /** Diferencia con la referencia en kg (negativa = ha perdido). */
  difKg: number
  /** Diferencia con la referencia en % (negativa = ha perdido). */
  pct: number
  /** Kilos que quedan hasta el límite (negativo = límite superado). */
  margenKg: number
  /** Parte del margen del 5 % ya gastada, de 0 a 100. */
  gastadoPct: number
  color: 'verde' | 'naranja' | 'rojo'
}

/** 0.62.2 · El peso de partida lo fija Montserrate desde la tarjeta de «Hoy»: es la pesada marcada con esta nota
 *  (la más reciente). Si no hay ninguna, vale PESO_REF. Así no hace falta tocar la base de datos. */
export const NOTA_PARTIDA = 'Peso de partida'
export function pesoDePartida(weights: { at: string; kg: number; notes?: string | null; deleted_at?: string | null }[], hasta?: string): { kg: number; fecha: string } {
  const m = weights
    .filter((w) => !w.deleted_at && (w.notes ?? '').toLowerCase().startsWith(NOTA_PARTIDA.toLowerCase()) && (!hasta || w.at.slice(0, 10) <= hasta))
    .sort((a, b) => b.at.localeCompare(a.at))[0]
  return m ? { kg: m.kg, fecha: m.at.slice(0, 10) } : PESO_REF
}

export function desviacionPeso(kg: number, refKg: number = PESO_REF.kg): DesviacionPeso {
  const limiteKg = r2(refKg * (1 - PESO_PERDIDA_MAX_PCT / 100))
  const difKg = r2(kg - refKg)
  const pct = Math.round((difKg / refKg) * 1000) / 10
  const margenKg = r2(kg - limiteKg)
  const perdida = -(difKg / refKg) * 100
  return {
    refKg, limiteKg, difKg, pct, margenKg,
    gastadoPct: Math.max(0, Math.min(100, Math.round((perdida / PESO_PERDIDA_MAX_PCT) * 100))),
    color: kg <= limiteKg ? 'rojo' : perdida >= PESO_AVISO_PCT ? 'naranja' : 'verde',
  }
}

const es = (n: number, dec = 2) => String(Math.round(n * 10 ** dec) / 10 ** dec).replace('.', ',')
const signo = (n: number, dec = 2) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${es(Math.abs(n), dec)}`

/** Una línea para el parte, el aviso al móvil y Telegram. */
export function textoDesviacion(d: DesviacionPeso): string {
  const base = `Frente a ${es(d.refKg)} kg: ${signo(d.difKg)} kg (${signo(d.pct, 1)} %)`
  if (d.margenKg <= 0) return `${base} · LÍMITE DEL ${PESO_PERDIDA_MAX_PCT} % ALCANZADO (${es(d.limiteKg)} kg)`
  return `${base} · quedan ${es(d.margenKg)} kg hasta el límite del ${PESO_PERDIDA_MAX_PCT} % (${es(d.limiteKg)} kg)`
}
