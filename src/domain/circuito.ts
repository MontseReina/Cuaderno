import type { CircuitoDia, DailyLog, EjercicioLibre, ExerciseItem } from '../store/types'

/** 0.55.0 · Plan de la entrenadora (dic 2026): circuito sándwich entre semana y circuito al aire libre el fin de semana.
 *  Lo que se hace en el circuito se pasa además a Fuerza y Aeróbico (exercise_sessions), para que los informes lo cuenten. */

/** Meta de la entrenadora: bajar de 120 en 1–1½ min; más de 2 min sin bajar = terminar y comentarlo. Pendiente de validar con oncología. */
export const PULSO_META = 120
export const PAUSA_MAX_S = 120

export interface PasoCircuito { tipo: 'bici' | 'maquina' | 'core'; titulo: string; texto: string; ejemplo?: string }
export const PASOS_SANDWICH: PasoCircuito[] = [
  { tipo: 'bici', titulo: 'Bici', texto: '5 minutos para calentar.' },
  { tipo: 'maquina', titulo: 'Máquina 1', texto: 'Sus series, las que marque la entrenadora.', ejemplo: 'Prensa' },
  { tipo: 'bici', titulo: 'Bici', texto: '3 minutos más fuerte o 5 más suave. Elige él.' },
  { tipo: 'maquina', titulo: 'Máquina 2', texto: 'Sus series, las que marque la entrenadora.', ejemplo: 'Cuádriceps' },
  { tipo: 'bici', titulo: 'Bici', texto: '3 minutos más fuerte o 5 más suave. Elige él.' },
  { tipo: 'maquina', titulo: 'Máquina 3', texto: 'Sus series, solo con lo que tenga permitido en el brazo.', ejemplo: 'Empuje' },
  { tipo: 'core', titulo: 'Abdominales y core', texto: 'Sus series, las que marque la entrenadora.' },
  { tipo: 'bici', titulo: 'Bici', texto: 'Para terminar y, si puede, un poco más.' },
]
export const FUERZA_AIRE = [
  { key: 'sentadillas', label: 'Sentadillas' },
  { key: 'piernas', label: 'Piernas estiradas con pesas en los tobillos' },
  { key: 'goma_piernas', label: 'Gomas: piernas hacia fuera' },
  { key: 'goma_pecho', label: 'Gomas: pecho y espalda, con un brazo' },
  { key: 'pesas', label: 'Pesas pequeñas: bíceps y hombros (lo que permita la fisio)' },
  { key: 'abdominales', label: 'Abdominales' },
]
export const SALTOS_AIRE = [
  { key: 'sentadilla_salto', label: 'Sentadilla con salto' },
  { key: 'saltos_lado', label: 'Saltos de lado a lado' },
]
/** Nivel: 1 = sesión suave · 2 = hoy no · 3 = hoy no y avisar (rojo en Signos). */
export const ANTES: { key: string; label: string; nivel: 1 | 2 | 3 }[] = [
  { key: 'cansancio', label: 'Cansancio fuerte', nivel: 1 },
  { key: 'nauseas', label: 'Náuseas', nivel: 1 },
  { key: 'dolor_leve', label: 'Dolor leve', nivel: 1 },
  { key: 'mal_sueno', label: 'Ha dormido mal', nivel: 1 },
  { key: 'mareo', label: 'Mareo', nivel: 2 },
  { key: 'brazo', label: 'Dolor en el brazo', nivel: 2 },
  { key: 'fiebre', label: 'Fiebre', nivel: 3 },
  { key: 'pecho', label: 'Dolor en el pecho', nivel: 3 },
  { key: 'aire', label: 'Le falta el aire', nivel: 3 },
  { key: 'sangrado', label: 'Sangrado', nivel: 3 },
]
export const DESPUES: { key: string; label: string; alarma?: boolean }[] = [
  { key: 'mareo', label: 'Mareo', alarma: true },
  { key: 'pecho', label: 'Dolor en el pecho', alarma: true },
  { key: 'aire', label: 'Falta de aire que no se pasa', alarma: true },
  { key: 'palidez', label: 'Muy pálido', alarma: true },
  { key: 'brazo', label: 'Dolor en el brazo', alarma: true },
  { key: 'palpitaciones', label: 'Palpitaciones', alarma: true },
  { key: 'nauseas', label: 'Náuseas' },
]
export const RECUPERA = ['Menos de 1 min', '1 a 1½ min', '1½ a 2 min', 'No ha bajado'] as const

/** 0.59.0 · Sesión en capas: aeróbico y fuerza alternos, abriendo y cerrando con aeróbico. */
export const esAerobico = (i: number) => PASOS_SANDWICH[i].tipo === 'bici'
export const DESCANSOS = [0, 30, 60, 90, 120]
export const textoDescanso = (s: number) => (s === 0 ? 'sin descanso' : s < 60 ? `${s} s` : `${Math.floor(s / 60)}${s % 60 === 30 ? '½' : s % 60 ? `:${String(s % 60).padStart(2, '0')}` : ''} min`)
/** En cuánto bajó de 120, a partir del descanso y del pulso apuntados (misma escala que RECUPERA). `undefined` = no se puede saber. */
export function recuperaDe(pulso?: number, descanso?: number, despues?: number): number | undefined {
  if (descanso == null || despues == null || despues < 40) return undefined
  if (pulso != null && pulso < PULSO_META) return undefined // no llegó a pasar de 120
  if (despues >= PULSO_META) return descanso >= PAUSA_MAX_S ? 3 : undefined
  return descanso < 60 ? 0 : descanso <= 90 ? 1 : 2
}

export type Semaforo = 'sin_revisar' | 'bien' | 'suave' | 'no'
/** ¿Puede entrenar hoy? Regla propuesta con el plan de la entrenadora; pendiente de validar con el equipo. */
export function semaforoEjercicio(c: CircuitoDia | undefined, log: DailyLog, phase: string): { nivel: Semaforo; titulo: string; texto: string } {
  const marcados = ANTES.filter((a) => c?.antes?.[a.key])
  const max = marcados.reduce((m, a) => Math.max(m, a.nivel), 0)
  const fiebre = log.temp_max != null && log.temp_max >= 38
  if (max === 3 || fiebre) return { nivel: 'no', titulo: 'Hoy no se entrena', texto: `${fiebre ? `Temperatura de hoy: ${String(log.temp_max).replace('.', ',')} °C. ` : ''}Llamad a oncología.` }
  if (max === 2) return { nivel: 'no', titulo: 'Hoy no se entrena', texto: 'Descansar y comentarlo con el equipo.' }
  if (!c?.antes?.nada && !marcados.length) return { nivel: 'sin_revisar', titulo: 'Falta decir cómo está', texto: 'Tocad «Está bien» o lo que tenga.' }
  if (phase === 'en_ciclo') return { nivel: 'suave', titulo: 'Está en ciclo: muy suave', texto: 'Estos días tocan movilización y paseos cortos. El circuito, solo si el equipo del hospital lo ve bien.' }
  if (phase === 'valle') return { nivel: 'suave', titulo: 'Sesión suave', texto: 'Está en el valle (D7-14), aunque se encuentre bien: bici suave, sin exigencia y sin saltos.' }
  if (max === 1) return { nivel: 'suave', titulo: 'Sesión suave', texto: 'Bici suave y menos series. Si va a más, se para.' }
  return { nivel: 'bien', titulo: 'Puede entrenar', texto: 'Si nota algo raro, se para.' }
}

export const bicis = (c: CircuitoDia | undefined) => PASOS_SANDWICH.map((p, i) => (p.tipo === 'bici' ? c?.pasos?.[i] : undefined))
/** Ejercicios al aire libre del día; los días de antes de la 0.60.0 salen de la lista fija que había. */
export const libresDe = (c: CircuitoDia | undefined): EjercicioLibre[] => c?.libre ?? [
  ...FUERZA_AIRE.filter((e) => c?.aire?.[e.key]).map((e) => ({ tipo: 'fuerza' as const, nombre: e.label })),
  ...SALTOS_AIRE.filter((e) => c?.aire?.[e.key]).map((e) => ({ tipo: 'aerobico' as const, nombre: e.label })),
]
/** Solo cuentan los que tienen nombre. */
export const libresHechos = (c: CircuitoDia | undefined) => libresDe(c).filter((e) => e.nombre.trim())
export const esSalto = (nombre: string) => /salt|comba|burpee|jumping/i.test(nombre)
export const textoLibre = (e: EjercicioLibre) => [
  e.tipo === 'aerobico' && e.min ? `${e.min} min` : '',
  e.tipo === 'fuerza' && e.series ? `${e.series} ${e.series === 1 ? 'serie' : 'series'}${e.reps ? ` de ${e.reps}` : ''}` : e.reps ? `${e.reps} rep.` : '',
  e.tipo === 'fuerza' && e.kg ? `${String(e.kg).replace('.', ',')} kg` : '',
].filter(Boolean).join(' · ')
/** Pulso y descanso de cada bloque del circuito que toca (gimnasio o aire libre). */
export function medidas(c: CircuitoDia | undefined): { pulso?: number; descanso?: number; pulso_desc?: number; rec?: number }[] {
  if (!c) return []
  if (c.tipo === 'aire') return libresHechos(c).map((e) => ({ ...e, rec: recuperaDe(e.pulso, e.descanso, e.pulso_desc) }))
  return PASOS_SANDWICH.map((_, i) => ({ pulso: c.pulso?.[i], descanso: c.descanso?.[i], pulso_desc: c.pulso_desc?.[i], rec: c.recupera?.[i] }))
}
export const recuperas = (c: CircuitoDia | undefined) => medidas(c).map((m) => m.rec).filter((v): v is number => v != null)
export const nombreAerobico = (c: CircuitoDia | undefined, i: number) => c?.nombres?.[i]?.trim() || 'Bici'

export const minutosBici = (c: CircuitoDia | undefined) => c?.tipo === 'aire' ? libresHechos(c).reduce((a, e) => a + (e.tipo === 'aerobico' ? e.min ?? 0 : 0), 0) : bicis(c).reduce<number>((a, v) => a + (typeof v === 'number' ? v : 0), 0)
export const pasosHechos = (c: CircuitoDia | undefined) => (c?.tipo === 'aire'
  ? libresHechos(c).length
  : PASOS_SANDWICH.filter((_, i) => c?.pasos?.[i]).length)

/** Ejercicios de fuerza del circuito, para la sesión de Fuerza del día. */
export function ejerciciosDelCircuito(c: CircuitoDia): ExerciseItem[] {
  if (c.tipo === 'aire') return libresHechos(c).filter((e) => e.tipo === 'fuerza').map((e) => ({
    name: e.nombre.trim(), circuito: true,
    ...(e.series || e.reps || e.kg ? { sets: e.series ?? 1, reps: e.reps ?? undefined, load: e.kg ? `${e.kg} kg` : '', series: Array.from({ length: Math.min(20, e.series ?? 1) }, () => ({ reps: e.reps ?? null, kg: e.kg ?? null, done: true })) } : {}),
  }))
  const out: ExerciseItem[] = []
  PASOS_SANDWICH.forEach((p, i) => {
    const v = c.pasos?.[i]
    if (!v) return
    if (p.tipo === 'maquina') out.push({ name: (c.nombres?.[i] ?? p.ejemplo ?? p.titulo).trim() || p.titulo, circuito: true })
    if (p.tipo === 'core' || v === 'abd') if (!out.some((e) => e.name === 'Abdominales y core')) out.push({ name: 'Abdominales y core', circuito: true })
  })
  return out
}

/** Lo aeróbico del circuito: qué ha hecho, para la sesión de Aeróbico del día. */
export function aerobicosDelCircuito(c: CircuitoDia): string {
  const n = c.tipo === 'aire' ? libresHechos(c).filter((e) => e.tipo === 'aerobico').map((e) => e.nombre.trim())
    : PASOS_SANDWICH.flatMap((p, i) => (p.tipo === 'bici' && typeof c.pasos?.[i] === 'number' ? [nombreAerobico(c, i) === 'Bici' ? 'Bicicleta' : nombreAerobico(c, i)] : []))
  return [...new Set(n)].join(', ')
}

/** Lo que el ejercicio aporta al semáforo del día. */
export function alertasEjercicio(log: DailyLog | undefined): { rojo: string[]; ambar: string[] } {
  const c = log?.extra?.circuito
  const rojo: string[] = [], ambar: string[] = []
  if (!c) return { rojo, ambar }
  for (const a of ANTES) if (c.antes?.[a.key]) { if (a.nivel === 3) rojo.push(`Antes del ejercicio: ${a.label.toLowerCase()}`); else if (a.nivel === 2) ambar.push(`Antes del ejercicio: ${a.label.toLowerCase()}`) }
  for (const d of DESPUES) if (d.alarma && c.despues?.[d.key]) rojo.push(`En el ejercicio: ${d.label.toLowerCase()}`)
  if (recuperas(c).some((v) => v === 3) || (c.pulso_fin2 ?? 0) >= PULSO_META) ambar.push('El pulso no bajó de 120 tras 2 min de descanso: comentarlo con el equipo')
  return { rojo, ambar }
}

/** 0.59.0 · Cómo termina la sesión: fatiga, pulso al terminar y a los 2 minutos. */
export const finSesion = (c: CircuitoDia | undefined) => !c ? '' : [
  c.fatiga_fin != null ? `fatiga al terminar ${c.fatiga_fin}/10` : '',
  c.pulso_fin ? `pulso al terminar ${c.pulso_fin}${c.pulso_fin2 ? `, a los 2 min ${c.pulso_fin2}` : ''}` : '',
].filter(Boolean).join(' · ')
export const pulsoMax = (c: CircuitoDia | undefined) => Math.max(0, ...medidas(c).map((m) => m.pulso ?? 0), c?.pulso_fin ?? 0) || null
export const descansoMedio = (c: CircuitoDia | undefined) => { const d = medidas(c).map((m) => m.descanso).filter((x): x is number => x != null); return d.length ? Math.round(d.reduce((a, b) => a + b, 0) / d.length) : c?.descanso_aire ?? null }

/** Resumen en una línea para la agenda, el parte y la exportación. */
export function resumenCircuito(c: CircuitoDia | undefined): string {
  if (!c) return ''
  const n = pasosHechos(c), rec = recuperas(c), max = pulsoMax(c), dm = descansoMedio(c)
  return [
    c.tipo === 'aire' ? `Circuito al aire libre: ${n} ${n === 1 ? 'ejercicio' : 'ejercicios'}` : `Circuito sándwich: ${n} de ${PASOS_SANDWICH.length} bloques`,
    minutosBici(c) ? `${minutosBici(c)} min de aeróbico` : '',
    c.reposo ? `pulso en reposo ${c.reposo}` : '',
    max ? `pulso más alto ${max}` : '',
    rec.length ? `bajó de 120 en la meta ${rec.filter((v) => v <= 1).length} de ${rec.length} veces` : '',
    dm != null ? `descanso medio ${dm} s` : '',
    finSesion(c),
  ].filter(Boolean).join(' · ')
}
