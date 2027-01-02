/** 0.50.0 · Parte de la mañana (pedido de Montserrate, 19/11/2026).
 *
 *  La familia rellena el registro por la noche, antes del cierre de las 00:00. A las 9:00 del día siguiente llega a
 *  Montserrate, Estefanía y Roberto un parte del día anterior, ya cerrado:
 *   - constantes (temperatura, tensión, pulso, saturación) y dolor, siempre con su valor (0.50.1);
 *   - boca y mucosas: llagas, estomatitis o cualquier lesión de mucositis, también leve, y si se revisó la boca (0.50.1);
 *   - otros signos y síntomas: TODOS los marcados con su intensidad (0.56.0; antes solo naranja y rojo). El color dice
 *     en qué punto está: 🟡 leve · 🟠 a vigilar · 🔴 red flag (rangos del informe semanal, aceptados el 27/09);
 *   - orina (micciones frente a lo habitual y color) y cuidados preventivos hechos / no hechos / sin marcar (0.50.1);
 *   - medicación de rescate (Nausealiv, Ipeca + Nux vómica + Arsenicum, paracetamol, ondansetrón): si se dio o no;
 *     la medicación habitual no sale;
 *   - nutrición: ayuno de la noche, proteína del día (360-400 g) y de desayuno, comida y cena (120 g), ingestas y
 *     hora de fin de la cena;
 *   - hidratación: ml del día frente a 1.500;
 *   - energía y descanso: cansancio, ánimo, sueño, horas entre la cena y dormir, luz del día;
 *   - 0.51.0: signos de la boca, heces (color, mocos, restos, flotan, urgencia, explosiva, fuerza), tripa hinchada (nivel,
 *     hora, comida relacionada, zonas de dolor), digestión, piel, uñas, hambre y por qué no terminó cada ingesta;
 *   - ejercicio (0.57.0): semáforo de antes, circuito, pulso, esfuerzo, respiración, mano y caminar tras comer;
 *   - otros: notas del día, y lo que se cerró sin rellenar;
 *   - 0.61.0 · PESO, lo primero de todo y en grande (pedido de Montserrate, 28/12/2026: cambio de dieta, hay que
 *     seguirlo muy de cerca). Sale siempre: el del día o, si ese día no se pesó, el último con su fecha.
 *  «La noche» es siempre la que termina la mañana del día del parte (cena de la víspera → desayuno de ese día), que es
 *  la que está completa cuando se rellena el registro por la noche.
 *
 *  Es puro (sin base de datos): lo usan la app (pantalla «Partes del día») y la función del servidor que lo manda. */
import type { Cycle, DailyLog, Intake, MenuData, Patient, Product, VitalEntry, WeightEntry } from '../store/types'
import { addDays } from './dates'
import { alertasEjercicio, descansoMedio, esSalto, finSesion, libresHechos, medidas, pasosHechos, pulsoMax, recuperas, resumenCircuito, semaforoEjercicio, textoLibre, PULSO_META } from './circuito'
import { AYUNO_MAX_H, LOCATIONS, PREVENTIVE, STOOL_COLORS, SYMPTOMS, TOMAS, URINE_LABELS } from './catalogs'
import { hambre, motivosNoTermina, resumenBoca, resumenHeces, resumenPiel, resumenTripa, resumenUnas } from './digestion'
import { buildSignos, RANGOS_SIGNOS, type Alerta } from './informeSignosEjercicio'
import { afterChemoGate, cycleContext, isMtxPerfusionDay, otrosSintomas } from './cycle'
import { sesionesTratamiento } from './fases'
import { trafficWindow, epsomAplica } from './medication'
import {
  AGUA_DIA_ML, CENA_LIMITE, DIAS_SIN_PESO, HORAS_CENA_CAMA, MANO_HORAS, PRINCIPALES, batidoMl, enCasa, liquidosDelDia, ml, modoDelDia,
  pendientesDelDia, tomasHechas, tomasMetaDelDia,
} from './avisos'
import { desviacionPeso, pesoDePartida, textoDesviacion, type DesviacionPeso } from './pesoControl'
import { pesoIngreso, textoIngreso, type PesoIngreso } from './liquidos'
import { finDe, fastingHours, totalFluids } from './nutrition'
import { proteinaDia, DIA_MIN, DIA_MAX, META_PRINCIPAL, PROTEINA_DESDE } from './proteina'
import { menuDelDia } from './menu'
import { tomada } from './kcal'
import { tiposBristol } from './deposiciones'
import { nauseaMax } from './nausea'

/** 0.56.0 · «amarillo» = presente y leve: sale siempre, pero no suma en el recuento de naranjas y rojos. */
export type Color = 'verde' | 'amarillo' | 'naranja' | 'rojo' | 'gris'
export const PUNTO: Record<Color, string> = { verde: '🟢', amarillo: '🟡', naranja: '🟠', rojo: '🔴', gris: '⚪' }
const ORDEN_COLOR: Record<Color, number> = { rojo: 0, naranja: 1, amarillo: 2, gris: 3, verde: 4 }
export const porGravedad = (xs: Linea[]) => [...xs].sort((a, b) => ORDEN_COLOR[a.color] - ORDEN_COLOR[b.color])
const INTENSIDAD = ['', 'leve', 'moderado', 'intenso']
const mayus = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
/** Nombre de un síntoma: el del catálogo o, para los signos de alerta de un diagnóstico («dx_…»), el texto del signo. */
export const nombreSintoma = (k: string) => SYMPTOMS.find((s) => s.key === k)?.label ?? mayus(k.replace(/^dx_/, '').replace(/_/g, ' '))

/** Medicación de rescate (a demanda). Se reconoce por el nombre del producto en Medicación. */
export const RESCATE: { key: string; nombre: string; re: RegExp }[] = [
  { key: 'nausealiv', nombre: 'Nausealiv', re: /nausea\s*liv/i },
  { key: 'homeopatia', nombre: 'Ipeca + Nux vómica + Arsenicum', re: /nux|arsenicum|ipeca/i },
  { key: 'paracetamol', nombre: 'Paracetamol', re: /paracetamol|apiretal|dalsy|termalgin/i },
  { key: 'ondansetron', nombre: 'Ondansetrón', re: /ondansetr|zofran|yatrox/i },
]
/** Horas de sueño recomendadas a su edad (6-12 años: 9-12 h; AASM, Paruthi et al., J Clin Sleep Med 2016). */
export const SUENO_H = [9, 12] as const

export interface DatosParte {
  logs: DailyLog[]
  cycles: Cycle[]
  products: Product[]
  intakes: Intake[]
  weights: WeightEntry[]
  menu: MenuData | null
  patient?: Patient
}

export interface Linea { color: Color; texto: string; detalle?: string }
export interface SupFila { nombre: string; momento: string; motivo?: string }
export interface SuplementosParte { previstas: number; dadas: number; noDadas: SupFila[]; noPrecisa: SupFila[]; sinMarcar: SupFila[]; linea: Linea; diaQuimio: boolean }

export interface RescateFila { nombre: string; estado: 'dada' | 'np' | 'no_dada' | 'sin_marcar'; veces: number; momentos: string[]; motivo?: string }
/** 0.61.0 · Peso, lo primero del parte. `delDia` = se pesó ese día; si no, es la última pesada (con `dias` de antigüedad). */
export interface PesoParte {
  color: Color
  kg: number | null
  fecha: string | null
  delDia: boolean
  dias: number | null
  /** Diferencia con la pesada anterior (kg) y fecha de esa pesada. */
  dif: number | null
  antFecha: string | null
  /** Báscula, si no es la de casa (InBody u hospital): entre básculas distintas la diferencia no es fiable. */
  bascula: string | null
  otraBascula: boolean
  /** Últimas pesadas (hasta 5, la más reciente al final). */
  ultimas: { d: string; kg: number }[]
  /** 0.62.0 · Desviación frente al peso de referencia (23,8 kg) y margen hasta el límite del 5 %. */
  ref: DesviacionPeso | null
  /** 0.65.0 · Ingresado: peso real estimado, líquido apartado y balance de líquidos desde el ingreso. */
  ingreso?: PesoIngreso | null
}
export interface ProtFila { label: string; g: number; color: Color; registrada: boolean }

export interface Parte {
  date: string
  fase: string
  lugar: string
  sinDatos: boolean
  sinRellenar: string[]
  /** 0.61.0 · Peso: lo primero del parte, siempre. */
  peso: PesoParte
  signos: Linea[]
  /** 0.50.1 · Boca y mucosas: siempre (también leve), para supervisar el cuidado. */
  boca: Linea[]
  /** 0.50.1 · Constantes del día con su valor (temperatura, tensión, pulso, saturación) y dolor. */
  constantes: Linea[]
  /** 0.50.1 · Orina: micciones frente a lo habitual y color. */
  orina: Linea | null
  /** 0.50.1 · Cuidados preventivos (boca, piel, catéter, neutropenia…): hechos, no hechos y sin marcar. */
  preventivos: { linea: Linea; noHechos: string[]; sinMarcar: string[] } | null
  deposiciones: Linea | null
  rescate: RescateFila[]
  rescatesNausea: string[]
  /** 0.63.0 · Suplementos del día (bloques «en ciclo» y «fuera de ciclo»): los no dados (con motivo), los que no
   *  precisaba y los que quedaron sin marcar. Pedido de Montserrate el 01/01/2027. Null si no había ninguno previsto. */
  suplementos: SuplementosParte | null
  nutricion: Linea[]
  proteina: { total: number; color: Color; tomas: ProtFila[] } | null
  hidratacion: Linea | null
  descanso: Linea[]
  /** 0.57.0 · Ejercicio: cómo estaba antes (semáforo del plan de la entrenadora), sesión, pulso, esfuerzo, respiración,
   *  rondas de la mano y caminar tras comer. */
  ejercicio: Linea[]
  otros: Linea[]
  notas: string | null
  /** Recuento para la cabecera y el aviso. */
  rojos: number
  naranjas: number
}

const es = (n: number, dec = 1) => String(Math.round(n * 10 ** dec) / 10 ** dec).replace('.', ',')
const hora = (hhmm: string) => hhmm.slice(0, 5).replace(/^0(\d)/, '$1')
const minDe = (hhmm?: string | null) => { const m = /^(\d{1,2}):(\d{2})/.exec(hhmm ?? ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null }
const MOMENTO: Record<string, string> = { ayunas: 'ayunas', manana: 'mañana', media_manana: 'media mañana', comida: 'comida', media_tarde: 'media tarde', cena: 'cena', dormir: 'al dormir' }
const DOW = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
export const fechaLarga = (d: string) => { const x = new Date(d + 'T12:00'); return `${DOW[x.getDay()]} ${x.getDate()} de ${MES[x.getMonth()]}` }
export const fechaCorta = (d: string) => { const x = new Date(d + 'T12:00'); return `${DOW[x.getDay()]} ${x.getDate()}` }

const vigente = (p: Product, d: string) => !p.deleted_at && (!p.start_date || p.start_date <= d) && (!p.end_date || p.end_date > d)

const BASCULA: Record<string, string> = { inbody: 'báscula InBody', hospital: 'báscula del hospital' }

/** 0.61.0 · Peso del parte. Colores (los que ya había): naranja si baja un 2 % o más desde la pesada anterior, o si
 *  lleva DIAS_SIN_PESO días o más sin pesarse; gris si ese día no se pesó.
 *  0.62.0: además, naranja si ha perdido un 2 % o más frente a la referencia (23,8 kg) y rojo si llega al 5 %; el peso es diario. */
export function pesoDelParte(date: string, data: Pick<DatosParte, 'logs' | 'weights'>): PesoParte {
  const pesos = [
    ...data.weights.filter((w) => !w.deleted_at).map((w) => ({ d: w.at.slice(0, 10), kg: w.kg, src: w.source as string })),
    ...data.logs.filter((l) => l.weight != null).map((l) => ({ d: l.date, kg: l.weight!, src: 'casa' })),
  ].filter((p) => p.d <= date).sort((a, b) => a.d.localeCompare(b.d))
  // Una pesada por día (la última apuntada de ese día).
  const porDia = [...new Map(pesos.map((p) => [p.d, p])).values()]
  const ult = porDia[porDia.length - 1]
  const ing = pesoIngreso(date, data.logs, data.weights)
  if (!ult) return { color: 'naranja', kg: null, fecha: null, delDia: false, dias: null, dif: null, antFecha: null, bascula: null, otraBascula: false, ultimas: [], ref: null, ingreso: ing }
  const ant = porDia[porDia.length - 2]
  const delDia = ult.d === date
  const dias = Math.round((new Date(date + 'T12:00').getTime() - new Date(ult.d + 'T12:00').getTime()) / 86400000)
  const dif = ant ? Math.round((ult.kg - ant.kg) * 100) / 100 : null
  const baja = ant && dif != null && (dif / ant.kg) * 100 <= -2
  // 0.65.0 · Ingresado: el % se cuenta con el peso real estimado, no con la báscula (que sube por los sueros).
  const real = ing?.real != null && ing.bascula?.fecha === ult.d ? ing.real : ult.kg
  const ref = desviacionPeso(real, pesoDePartida(data.weights, date).kg)
  return {
    color: ref.color === 'rojo' ? 'rojo' : ref.color === 'naranja' || baja || dias >= DIAS_SIN_PESO ? 'naranja' : delDia ? 'verde' : 'gris',
    ref,
    kg: ult.kg, fecha: ult.d, delDia, dias, dif, antFecha: ant?.d ?? null,
    bascula: BASCULA[ult.src] ?? null, otraBascula: !!ant && ant.src !== ult.src,
    ultimas: porDia.slice(-5).map((p) => ({ d: p.d, kg: p.kg })),
    ingreso: ing,
  }
}
export const AVISO_SIN_PESO = '👉 Pregunta a Estefanía por el peso: ese día no se apuntó'
const signo = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${es(Math.abs(n), 2)}`
const diaMes = (d: string) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`
/** Peso en texto: [línea principal, línea de detalle, últimas pesadas]. Lo usan el aviso, Telegram y la pantalla. */
export function textoPeso(w: PesoParte): { principal: string; detalle: string; ultimas: string; aviso: string; ref: string; liquidos?: string[] } {
  // 0.61.1 · Si ese día no hay peso apuntado, recordatorio de preguntar (pedido de Montserrate, 28/12/2026).
  const aviso = w.delDia ? '' : AVISO_SIN_PESO
  if (w.kg == null) return { principal: 'PESO: sin ninguna pesada apuntada', detalle: '', ultimas: '', aviso, ref: '' }
  const principal = `PESO: ${es(w.kg, 2)} kg`
  const det = [
    w.delDia ? '' : `ese día no se pesó · última pesada: ${fechaCorta(w.fecha!).split(' ')[0]} ${diaMes(w.fecha!)} (hace ${w.dias} ${w.dias === 1 ? 'día' : 'días'})`,
    w.dif != null ? `${signo(w.dif)} kg desde el ${diaMes(w.antFecha!)}` : '',
    w.bascula ?? '',
    w.otraBascula && w.dif != null ? 'básculas distintas: la diferencia no es fiable' : '',
  ].filter(Boolean).join(' · ')
  const ti = w.ingreso ? textoIngreso(w.ingreso) : null
  return { principal, detalle: det, aviso, ref: w.ref ? (ti?.peso ? 'Con el peso real: ' : '') + textoDesviacion(w.ref) : '', liquidos: ti ? [ti.peso, ti.balance, ti.dia, ti.falta].filter(Boolean) : [], ultimas: w.ultimas.length > 1 ? w.ultimas.map((p) => `${es(p.kg, 2)} (${diaMes(p.d)})`).join(' → ') : '' }
}

export function buildParte(date: string, data: DatosParte): Parte {
  const byDate = new Map(data.logs.map((l) => [l.date, l]))
  const log = byDate.get(date)
  const vispera = byDate.get(addDays(date, -1))
  const modo = modoDelDia(log, data.cycles, date)
  const loc = LOCATIONS.find((x) => x.value === (log?.location ?? 'casa'))
  const out: Parte = {
    date, fase: modo === 'quimio' ? 'Semana de quimio' : 'Semana nadir', lugar: loc ? `${loc.emoji} ${loc.short}` : '',
    sinDatos: !log, sinRellenar: [], peso: pesoDelParte(date, data), signos: [], boca: [], constantes: [], orina: null, preventivos: null, deposiciones: null, rescate: [], rescatesNausea: [], suplementos: null, nutricion: [],
    proteina: null, hidratacion: null, descanso: [], ejercicio: [], otros: [], notas: null, rojos: 0, naranjas: 0,
  }

  // ---------- Registro: lo que se cerró sin rellenar ----------
  const cerrado = log?.extra && (log.extra as { cierre?: { sin_rellenar?: string[] } }).cierre?.sin_rellenar
  out.sinRellenar = cerrado ?? pendientesDelDia({ date, log, ayer: vispera, logs: data.logs, weights: data.weights, cycles: data.cycles, products: data.products, intakes: data.intakes.filter((i) => i.date === date) })
  if (!log) return out

  // ---------- Signos y síntomas: TODOS los marcados, con su intensidad (0.56.0, pedido de Montserrate el 21/12/2026) ----------
  // Antes solo salían los naranja y rojo, y una tos leve de 6 días seguidos no aparecía nunca. Ahora sale todo lo marcado;
  // el color sigue diciendo en qué punto está (amarillo leve · naranja a vigilar · rojo red flag).
  const sg = buildSignos([date], data.logs, data.patient)
  const conHora = (a: Alerta) => a.hora ? `${a.titulo} (${a.hora})` : a.titulo
  const sintomas = Object.entries(log.symptoms ?? {}).filter(([k, v]) => v > 0 && !['nauseas', 'vomitos', 'mucositis', 'piel'].includes(k))
  const nombres = sintomas.map(([k]) => nombreSintoma(k))
  // Constantes, dolor y boca van en sus propios bloques; los síntomas del catálogo, más abajo con su intensidad.
  const APARTE = /^(Fiebre|37,5|Febrícula|Tensión|Pulso|Saturación|Dolor|Boca:|Piel:|Tripa|Heces:)/
  out.signos = sg.alertas.filter((a) => !APARTE.test(a.titulo) && !nombres.some((n) => a.titulo.startsWith(n + ':')))
    .map((a) => ({ color: a.nivel === 'rojo' ? 'rojo' : 'naranja', texto: conHora(a), detalle: a.detalle }))
  for (const [k, v] of sintomas) {
    if (k === 'distension' && resumenTripa(log).nivel > 0) continue // sale con su nivel en «Tripa hinchada»
    const def = SYMPTOMS.find((s) => s.key === k)
    const roja = v >= 3 && (def?.redAt3 ?? k.startsWith('dx_'))
    out.signos.push({ color: roja ? 'rojo' : v >= 2 ? 'naranja' : 'amarillo', texto: `${nombreSintoma(k)}: ${INTENSIDAD[v] ?? v}` })
  }
  // Vómitos (todos los episodios: los de alarma ya salen en rojo arriba)
  const vom = log.extra?.vomits ?? []
  if (vom.length && !out.signos.some((s) => /^Vómito/.test(s.texto))) {
    out.signos.push({ color: vom.length >= 3 ? 'rojo' : 'naranja', texto: `${vom.length} ${vom.length === 1 ? 'vómito' : 'vómitos'}`, detalle: vom.map((v) => [v.time, v.kind].filter(Boolean).join(' ')).filter(Boolean).join(', ') || undefined })
  } else if (!vom.length && (log.symptoms?.vomitos ?? 0) > 0) out.signos.push({ color: 'naranja', texto: `Vómitos: ${INTENSIDAD[log.symptoms!.vomitos] ?? ''}`, detalle: 'sin episodios apuntados' })
  // Náuseas: siempre que haya alguna, con el momento del día (antes solo desde 5/10).
  const nm = nauseaMax(log.extra?.nausea)
  const sc = (log.extra?.nausea as { score?: Record<string, number> } | undefined)?.score ?? {}
  const MOM_N: Record<string, string> = { manana: 'mañana', tarde: 'tarde', noche: 'noche' }
  const conNausea = Object.entries(sc).filter(([, v]) => v > 0).map(([m, v]) => `${MOM_N[m] ?? m} ${v}`)
  if (nm != null && nm > 0) out.signos.push({ color: nm >= 8 ? 'rojo' : nm >= 5 ? 'naranja' : 'amarillo', texto: `Náuseas máx. ${nm}/10`, detalle: conNausea.length ? conNausea.join(' · ') : undefined })
  else if ((log.symptoms?.nauseas ?? 0) > 0) out.signos.push({ color: 'amarillo', texto: `Náuseas: ${INTENSIDAD[log.symptoms!.nauseas] ?? ''}` })
  // Flemas: el color, aunque no sea de alarma.
  const fl = log.extra?.phlegm_color
  if (fl && fl !== 'verde' && fl !== 'rojo') out.signos.push({ color: 'amarillo', texto: `Flemas: ${String(fl)}` })

  // ---------- Constantes (siempre con su valor) ----------
  const R = RANGOS_SIGNOS
  const vit = Object.entries(log.extra?.vitals ?? {}).filter((x): x is [string, VitalEntry] => !!x[1])
  const SLOT: Record<string, string> = { manana: 'mañana', tarde: 'tarde', noche: 'noche' }
  const temps = vit.filter(([, v]) => v.temp != null).map(([k, v]) => ({ k, t: v.temp! }))
  if (log.temp_max != null && !temps.some((x) => x.t === log.temp_max)) temps.push({ k: '', t: log.temp_max })
  if (temps.length) {
    const max = temps.reduce((a, b) => (b.t > a.t ? b : a))
    const feb = temps.filter((x) => x.t >= R.febricula && x.t < R.fiebre).length
    const c: Color = max.t >= R.fiebre || feb >= 2 ? 'rojo' : max.t >= R.febricula ? 'naranja' : 'verde'
    out.constantes.push({ color: c, texto: `Temperatura máx. ${es(max.t)} °C${max.k ? ` (${SLOT[max.k]})` : ''}${max.t >= R.fiebre ? ' · FIEBRE' : max.t >= R.febricula ? ' · febrícula' : ''}`, detalle: `${temps.length} ${temps.length === 1 ? 'toma' : 'tomas'} · fiebre ≥ ${es(R.fiebre)} °C${log.extra?.fever_cause ? ` · foco marcado: ${log.extra.fever_cause.replace('_', ' ')}` : ''}` })
  } else out.constantes.push({ color: log.extra?.not_measured?.temp ? 'gris' : 'naranja', texto: log.extra?.not_measured?.temp ? 'Temperatura: no se pudo medir' : 'Temperatura sin tomar' })
  const tas = vit.filter(([, v]) => v.sys != null).map(([k, v]) => ({ k, sys: v.sys!, dia: v.dia ?? null }))
  if (tas.length) {
    const baja = tas.reduce((a, b) => (b.sys < a.sys ? b : a))
    const alta = tas.reduce((a, b) => (b.sys > a.sys ? b : a))
    const mal = (x: { sys: number; dia: number | null }) => x.sys < R.sys[0] || x.sys > R.sys[1] || (x.dia != null && x.dia > R.diaMax)
    const peor = mal(baja) ? baja : alta
    out.constantes.push({ color: tas.some(mal) ? 'naranja' : 'verde', texto: `Tensión ${tas.map((x) => `${x.sys}/${x.dia ?? '—'}`).join(' · ')}${baja.sys < R.sys[0] ? ' · BAJA' : peor.sys > R.sys[1] ? ' · alta' : ''}`, detalle: `rango: sistólica ${R.sys[0]}–${R.sys[1]}, diastólica hasta ${R.diaMax}` })
  }
  const pulsos = vit.filter(([, v]) => v.pulse != null).map(([, v]) => v.pulse!)
  if (pulsos.length) {
    const mal = pulsos.filter((x) => x < R.pulso[0] || x > R.pulso[1])
    out.constantes.push({ color: mal.length ? 'naranja' : 'verde', texto: `Pulso ${pulsos.join(' · ')} lpm`, detalle: `rango ${R.pulso[0]}–${R.pulso[1]} en reposo` })
  }
  const sats = vit.filter(([, v]) => v.spo2 != null).map(([, v]) => v.spo2!)
  if (sats.length) {
    const min = Math.min(...sats)
    out.constantes.push({ color: min < R.satRojo ? 'rojo' : min < R.satOk ? 'naranja' : 'verde', texto: `Saturación mín. ${min} %`, detalle: `normal ≥ ${R.satOk} %` })
  }
  if (log.pain_max != null) out.constantes.push({ color: log.pain_max >= R.dolorRojo ? 'rojo' : log.pain_max >= R.dolorAmbar ? 'naranja' : 'verde', texto: `Dolor ${log.pain_max}/10${log.pain_location ? ` · ${log.pain_location}` : ''}` })
  else out.constantes.push({ color: 'gris', texto: 'Dolor sin registrar' })

  // ---------- Boca y mucosas (siempre, también leve) ----------
  const muc = log.symptoms?.mucositis ?? 0
  const GRADO = ['', 'leve (le molesta)', 'moderada (come menos por el dolor)', 'intensa (no puede comer ni beber)']
  const revisada = log.preventive?.boca_revisada
  if (muc > 0) out.boca.push({ color: muc >= 3 ? 'rojo' : 'naranja', texto: `Llagas o dolor en la boca: ${GRADO[muc] ?? muc}` })
  const BOCA_RE = /llaga|afta|estomatitis|mucositis|boca|labio|enc[ií]a|lengua|garganta|anal|culete|escoc/i
  for (const o of otrosSintomas(log).filter((x) => BOCA_RE.test(x.text))) out.boca.push({ color: o.sev >= 3 ? 'rojo' : 'naranja', texto: `Otro: ${o.text.trim()}`, detalle: ['', 'leve', 'moderado', 'intenso'][o.sev] })
  // 0.51.0 · Signos de la boca marcados en su recuadro.
  const rb = resumenBoca(log)
  if (rb.signos.length) out.boca.push({ color: rb.alerta ? 'naranja' : 'amarillo', texto: `Boca: ${rb.signos.join(', ')}` })
  const sintomasMarcados = Object.keys(log.symptoms ?? {}).length > 0 || !!log.extra?.symptoms_ok || rb.signos.length > 0
  if (!out.boca.length) out.boca.push(sintomasMarcados ? { color: 'verde', texto: 'Sin llagas ni dolor en la boca' } : { color: 'gris', texto: 'Boca: síntomas sin revisar' })
  out.boca.push(revisada === true ? { color: 'verde', texto: 'Boca revisada ✓' } : revisada === 'x' ? { color: 'naranja', texto: 'Boca no revisada' } : revisada === 'np' ? { color: 'gris', texto: 'Revisión de boca: no precisa' } : { color: 'naranja', texto: 'Revisión de boca sin marcar' })

  // ---------- Orina ----------
  const usual = data.patient?.usual_voids ?? null
  if (log.urine_count != null || log.urine_color != null || log.urine_amount) {
    const menos = log.urine_amount === 'menos' || (usual != null && log.urine_count != null && log.urine_count < usual)
    const col = log.urine_color != null ? URINE_LABELS[log.urine_color - 1] : null
    const cOrina: Color = (log.urine_color ?? 0) >= 6 ? 'rojo' : menos || (log.urine_color ?? 0) >= 5 ? 'naranja' : 'verde'
    out.orina = { color: cOrina, texto: `Orina: ${log.urine_count != null ? `${log.urine_count} micciones` : 'micciones sin contar'}${col ? ` · ${col.toLowerCase()}` : ''}${log.urine_amount === 'menos' ? ' · menos cantidad' : ''}`, detalle: usual != null ? `lo habitual: ${usual}` : undefined }
  } else out.orina = { color: 'gris', texto: log.extra?.not_measured?.urine ? 'Orina: no se pudo ver' : 'Orina sin registrar' }

  // ---------- Cuidados preventivos ----------
  const ctx = cycleContext(data.cycles, date)
  const hasCatheter = !!data.patient?.catheter_type?.trim()
  const aplica = PREVENTIVE.filter((x) => !x.when || x.when === 'siempre' || (x.when === 'nadir' && ctx.nadir) || (x.when === 'cateter' && hasCatheter) || (x.when === 'mtx' && isMtxPerfusionDay(data.cycles, date)) || (x.when === 'infusion' && epsomAplica(ctx, date)))
    .filter((x) => x.key !== 'boca_revisada')
  if (aplica.length) {
    const marca = (k: string) => log.preventive?.[k]
    const previstos = aplica.filter((x) => marca(x.key) !== 'np')
    const hechos = previstos.filter((x) => marca(x.key) === true)
    const noHechos = previstos.filter((x) => marca(x.key) === 'x').map((x) => x.label)
    const sinMarcar = previstos.filter((x) => marca(x.key) == null).map((x) => x.label)
    const pct = previstos.length ? Math.round((hechos.length / previstos.length) * 100) : 100
    out.preventivos = {
      linea: { color: pct === 100 ? 'verde' : pct >= 80 ? 'naranja' : 'rojo', texto: `Cuidados preventivos: ${hechos.length} de ${previstos.length} hechos` },
      noHechos, sinMarcar,
    }
  }

  // Deposiciones: siempre una línea (verde si es normal), porque se sigue a diario.
  const tipos = tiposBristol(log)
  const color = STOOL_COLORS.find((x) => x.key === log.stool_color)?.label.toLowerCase()
  if (log.stools_n == null) out.deposiciones = { color: 'gris', texto: 'Deposiciones sin registrar' }
  else if (log.stools_n === 0) out.deposiciones = { color: 'verde', texto: 'Sin deposición' }
  else {
    const fuera = tipos.some((b) => b <= 2 || b >= 5)
    const rh = resumenHeces(log)
    out.deposiciones = {
      color: rh.colorAlerta ? 'rojo' : fuera || rh.senales.length ? 'naranja' : 'verde',
      texto: `${log.stools_n} ${log.stools_n === 1 ? 'deposición' : 'deposiciones'}${tipos.length ? ` · Bristol ${tipos.join(', ')}` : ''}${color && log.stool_color !== 'normal' ? ` · ${color}` : ''}`,
      detalle: rh.senales.length ? rh.senales.join(', ') : undefined,
    }
  }
  // 0.51.0 · Tripa hinchada (nivel, desde cuándo, con qué comida), dolor de tripa por zonas y otros signos de la digestión.
  const rt = resumenTripa(log)
  if (rt.nivel > 0 || rt.zonas.length) {
    const det = [rt.zonas.length ? `dolor: ${rt.zonas.join(', ')}` : '', rt.comidas.length || rt.alimento ? `lo relacionan con ${[...rt.comidas, rt.alimento].filter(Boolean).join(', ')}` : ''].filter(Boolean).join(' · ')
    out.signos.push({ color: rt.nivel >= 3 ? 'rojo' : 'naranja', texto: rt.nivel > 0 ? `Tripa hinchada: ${rt.nivel}/4 (${rt.nivelTxt})${rt.desde ? ` desde las ${rt.desde}` : ''}` : 'Dolor de tripa', detalle: det || undefined })
  }
  if (rt.digestion.length) out.signos.push({ color: 'amarillo', texto: `Digestión: ${rt.digestion.join(', ')}` })
  const rp = resumenPiel(log)
  if (rp.signos.length) out.signos.push({ color: rp.sev >= 3 ? 'rojo' : rp.alerta || rp.sev >= 2 ? 'naranja' : 'amarillo', texto: `Piel: ${rp.signos.join(', ')}`, detalle: rp.donde })
  const ru = resumenUnas(log)
  if (ru?.length) out.signos.push({ color: 'amarillo', texto: `Uñas: ${ru.join(', ')}` })
  else if (ru) out.signos.push({ color: 'verde', texto: 'Uñas sin cambios' })
  if (!out.signos.some((x) => x.color !== 'verde')) out.signos.unshift(sintomasMarcados ? { color: 'verde', texto: 'Sin otros síntomas marcados' } : { color: 'gris', texto: 'Síntomas sin revisar' })
  out.signos = porGravedad(out.signos)

  // ---------- Medicación de rescate ----------
  const intakesDia = data.intakes.filter((i) => i.date === date && !i.deleted_at)
  for (const r of RESCATE) {
    const prods = data.products.filter((p) => r.re.test(p.name) && vigente(p, date))
    if (!prods.length) continue
    const ids = new Set(prods.map((p) => p.id))
    const tomas = intakesDia.filter((i) => ids.has(i.product_id))
    const dadas = tomas.filter((i) => i.status === 'dada' || (i.status == null && i.taken))
    const noDadas = tomas.filter((i) => i.status === 'no_dada')
    const np = tomas.filter((i) => i.status === 'no_precisa')
    out.rescate.push({
      nombre: r.nombre,
      estado: dadas.length ? 'dada' : noDadas.length ? 'no_dada' : np.length ? 'np' : 'sin_marcar',
      veces: dadas.length,
      momentos: dadas.map((i) => MOMENTO[i.moment] ?? i.moment),
      motivo: noDadas.map((i) => i.reason).filter(Boolean).join('; ') || undefined,
    })
  }
  out.rescatesNausea = (log.extra?.nausea?.rescates ?? []).map((x) => `${x.med}${x.time ? ` a las ${hora(x.time)}` : ''}${x.efecto ? ` (${x.efecto === 'si' ? 'funcionó' : x.efecto === 'algo' ? 'funcionó algo' : 'no funcionó'})` : ''}`)

  // ---------- Suplementos (0.63.0, pedido de Montserrate el 01/01/2027) ----------
  // Mismas reglas que el informe semanal: solo los bloques «en ciclo» y «fuera de ciclo»; en días de quimio (semana de
  // quimio o 48 h antes de una sesión) los de «fuera de ciclo» no tocan; tampoco los que están en rojo en el semáforo de
  // esa ventana, los condicionales («solo si…»), los de otros días de la semana ni los que aún esperan días tras la quimio.
  {
    const ctxS = cycleContext(data.cycles, date)
    const ventana = trafficWindow(ctxS, date)
    const dow = new Date(date + 'T12:00').getDay()
    const ses = sesionesTratamiento(data.patient?.protocol_start, data.cycles).filter((x) => x.kind !== 'cirugia')
    const diaQuimio = modo === 'quimio' || ses.some((x) => x.date > date && x.date <= addDays(date, 2))
    const esRescate = (n: string) => RESCATE.some((r) => r.re.test(n))
    const sup: SuplementosParte = { previstas: 0, dadas: 0, noDadas: [], noPrecisa: [], sinMarcar: [], linea: { color: 'gris', texto: '' }, diaQuimio }
    for (const pr of data.products) {
      if (pr.block !== 'sup_ciclo' && pr.block !== 'sup_fuera') continue
      if (!vigente(pr, date) || !pr.moments?.length || pr.condition || esRescate(pr.name)) continue
      if (pr.weekdays?.length && !pr.weekdays.includes(dow)) continue
      if (afterChemoGate(pr, data.cycles, date)?.waiting) continue
      if (ventana && pr.traffic?.[ventana] === 'rojo') continue
      if (diaQuimio && pr.block === 'sup_fuera') continue
      for (const m of pr.moments) {
        const it = intakesDia.find((i) => i.product_id === pr.id && i.moment === m)
        const fila: SupFila = { nombre: pr.name, momento: MOMENTO[m] ?? m }
        if (it?.status === 'no_precisa') { sup.noPrecisa.push(fila); continue }
        sup.previstas++
        if (it?.status === 'dada' || (it?.status == null && it?.taken)) sup.dadas++
        else if (it?.status === 'no_dada') sup.noDadas.push({ ...fila, motivo: it.reason || undefined })
        else sup.sinMarcar.push(fila)
      }
    }
    if (sup.previstas || sup.noPrecisa.length) {
      const pctD = sup.previstas ? Math.round((sup.dadas / sup.previstas) * 100) : 100
      // Colores de la línea: los mismos del informe semanal y de los cuidados preventivos (provisionales).
      sup.linea = {
        color: !sup.previstas ? 'verde' : sup.dadas === sup.previstas ? 'verde' : pctD >= 80 ? 'naranja' : 'rojo',
        texto: sup.previstas ? `Suplementos: ${sup.dadas} de ${sup.previstas} tomas dadas (${pctD} %)` : 'Suplementos: ninguna toma prevista',
        detalle: [sup.noPrecisa.length ? `${sup.noPrecisa.length} no precisa` : '', diaQuimio ? 'día de quimio: solo los «en ciclo»' : ''].filter(Boolean).join(' · ') || undefined,
      }
      out.suplementos = sup
    }
  }

  // ---------- Nutrición ----------
  const ay = fastingHours(log, vispera)
  if (ay == null) out.nutricion.push({ color: 'gris', texto: 'Ayuno de la noche: faltan horas para calcularlo' })
  else out.nutricion.push({ color: ay <= AYUNO_MAX_H ? 'verde' : 'naranja', texto: `Ayuno de la noche: ${es(ay)} h`, detalle: `máximo ${AYUNO_MAX_H} h` })

  const meta = tomasMetaDelDia(log, data.cycles, date)
  const hechas = tomasHechas(log)
  out.nutricion.push({ color: hechas >= meta ? 'verde' : hechas >= meta - 1 ? 'naranja' : 'rojo', texto: `Ingestas: ${hechas} de ${meta}` })
  // 0.51.0 · Hambre del día y por qué no terminó las ingestas.
  const hb = hambre(log)
  if (hb) out.nutricion.push({ color: hb.v <= 1 ? 'naranja' : 'verde', texto: `Hambre: ${hb.txt}` })
  for (const x of motivosNoTermina(log)) out.nutricion.push({ color: 'naranja', texto: `${x.toma}: ${x.cuanto}`, detalle: x.motivos.length ? x.motivos.join(', ') : 'sin motivo marcado' })

  // 0.57.0 · Cena con hora de empezar y de terminar. Verde: terminó a las 19:30 o antes · naranja: empezó antes y
  // terminó después · rojo: empezó después de las 19:30 (decisión de Montserrate, 20/12/2026).
  const cena = log.meals.find((m) => m.slot === 'cena')
  const cenaIni = cena && tomada(cena) && cena.time ? cena.time.slice(0, 5) : null
  const cenaFin = cena && tomada(cena) && cena.end ? cena.end.slice(0, 5) : null
  if (cena && cena.fraction === 0) out.nutricion.push({ color: 'naranja', texto: 'No cenó' })
  else if (cenaIni || cenaFin) {
    const partes = [cenaIni ? `empezó ${hora(cenaIni)}` : 'inicio sin registrar', cenaFin ? `terminó ${hora(cenaFin)}` : 'fin sin registrar']
    const color: Color = cenaIni && cenaIni > CENA_LIMITE ? 'rojo' : cenaFin ? (cenaFin <= CENA_LIMITE ? 'verde' : 'naranja') : 'gris'
    out.nutricion.push({ color, texto: `Cena: ${partes.join(' · ')}`, detalle: `límite ${hora(CENA_LIMITE)}` })
  } else out.nutricion.push({ color: 'gris', texto: 'Hora de la cena sin registrar' })

  if (date >= PROTEINA_DESDE) {
    const p = proteinaDia(log.meals, menuDelDia(data.menu, date), data.menu)
    out.proteina = {
      total: Math.round(p.total),
      color: p.total >= DIA_MIN ? 'verde' : p.total >= (DIA_MIN * 2) / 3 ? 'naranja' : 'rojo',
      tomas: p.tomas.filter((t) => t.principal).map((t) => ({
        label: TOMAS.find((x) => x.key === t.slot)?.label ?? t.slot,
        g: Math.round(t.tomado),
        color: !t.registrada ? 'gris' : t.nivel === 'verde' ? 'verde' : t.nivel === 'amarillo' ? 'naranja' : 'rojo',
        registrada: t.registrada,
      })),
    }
  }

  // ---------- Hidratación ----------
  const tieneLiq = totalFluids(log) != null || batidoMl(log) > 0
  if (!tieneLiq) out.hidratacion = { color: 'gris', texto: 'Líquidos sin registrar' }
  else {
    const v = liquidosDelDia(log)
    out.hidratacion = { color: v >= AGUA_DIA_ML ? 'verde' : v >= AGUA_DIA_ML * 0.6 ? 'naranja' : 'rojo', texto: `${ml(v)} ml de ${ml(AGUA_DIA_ML)}` }
  }

  // ---------- Energía y descanso ----------
  if (log.fatigue != null) out.descanso.push({ color: log.fatigue >= 3 ? 'naranja' : 'verde', texto: `Cansancio ${log.fatigue}/4`, detalle: ['juega normal', 'algo cansado', 'descansa más de lo normal', 'casi todo el día tumbado', 'no se levanta'][log.fatigue] })
  else out.descanso.push({ color: 'gris', texto: 'Cansancio sin registrar' })
  if (log.mood_child != null) out.descanso.push({ color: log.mood_child <= 2 ? 'naranja' : 'verde', texto: `Ánimo ${log.mood_child}/5` })
  const ini = minDe(log.sleep_start), fin = minDe(log.sleep_end)
  if (ini != null && fin != null) {
    const h = ((fin - ini + 1440) % 1440) / 60
    out.descanso.push({ color: h >= SUENO_H[0] && h <= SUENO_H[1] ? 'verde' : 'naranja', texto: `Sueño de la noche: ${es(h)} h (${hora(log.sleep_start!)}–${hora(log.sleep_end!)})`, detalle: `recomendado ${SUENO_H[0]}–${SUENO_H[1]} h${log.wakeups ? ` · ${log.wakeups} despertares` : ''}` })
    const cenaV = vispera?.meals.find((m) => m.slot === 'cena')
    const cv = cenaV && tomada(cenaV) ? minDe(finDe(cenaV)) : null
    if (cv != null) {
      const g = ((ini - cv + 1440) % 1440) / 60
      out.descanso.push({ color: g >= HORAS_CENA_CAMA ? 'verde' : 'naranja', texto: `Entre la cena y dormir: ${es(g)} h`, detalle: `mínimo ${HORAS_CENA_CAMA} h, ideal 3 h` })
    }
  } else out.descanso.push({ color: 'gris', texto: 'Sueño sin registrar' })
  const luz = [log.daylight_morning && 'mañana', log.daylight_afternoon && 'tarde', log.sun_exposure && 'sol directo'].filter(Boolean) as string[]
  out.descanso.push(luz.length ? { color: 'verde', texto: `Luz del día: ${luz.join(', ')}` } : { color: 'naranja', texto: 'Sin luz del día apuntada' })

  // ---------- Otros ----------
  // 0.61.0: el peso ya no va aquí; abre el parte (out.peso).
  // ---------- 0.57.0 · Ejercicio (plan de la entrenadora, dic 2026; reglas del semáforo y del pulso pendientes de validar con oncología) ----------
  const ej = alertasEjercicio(log)
  for (const t of ej.rojo) out.signos.push({ color: 'rojo', texto: t })
  const c = log.extra?.circuito
  const hechos = pasosHechos(c)
  const sem = c ? semaforoEjercicio(c, log, ctx.phase) : null
  const PEND = 'regla pendiente de validar con oncología'
  // 0.59.0: fuerza o aeróbico apuntados a mano, fuera del sándwich, también cuentan como que se movió.
  const aparte = !hechos ? [log.activity?.fuerza && 'fuerza', log.activity?.aerobico && 'aeróbico'].filter(Boolean).join(' y ') : ''
  if (aparte) out.ejercicio.push({ color: 'amarillo', texto: `Hizo ${aparte}, apuntado aparte (no en el sándwich)` })
  if (!c) out.ejercicio.push({ color: 'gris', texto: 'Sándwich sin registrar' })
  else {
    if (sem!.nivel === 'sin_revisar') out.ejercicio.push({ color: hechos ? 'naranja' : 'gris', texto: hechos ? 'Entrenó y no consta cómo estaba antes' : 'Antes: sin revisar cómo estaba' })
    else if (sem!.nivel === 'no') out.ejercicio.push({ color: hechos ? 'rojo' : 'verde', texto: hechos ? `Entrenó un día de «${sem!.titulo}»` : `Antes: ${sem!.titulo} (y no entrenó)`, detalle: PEND })
    else out.ejercicio.push({ color: sem!.nivel === 'bien' ? 'verde' : 'amarillo', texto: `Antes: ${sem!.titulo}`, detalle: sem!.nivel === 'suave' ? sem!.texto : undefined })
    if (hechos) out.ejercicio.push({ color: 'verde', texto: resumenCircuito(c).split(' · ').filter((x) => !/^(pulso|bajó|descanso|fatiga)/.test(x)).join(' · ') })
    else if (sem!.nivel !== 'no') out.ejercicio.push({ color: 'gris', texto: 'No consta sesión de circuito' })
    if (c.tipo === 'aire') for (const e of libresHechos(c)) out.ejercicio.push({ color: 'gris', texto: `${e.tipo === 'fuerza' ? '💪' : '🏃'} ${e.nombre.trim()}${textoLibre(e) ? `: ${textoLibre(e)}` : ''}${e.pulso ? ` · pulso ${e.pulso}` : ''}` })
    // Ajuste a la fase: en ciclo, el circuito solo con el visto bueno del hospital; en el valle, sin saltos.
    if (hechos && ctx.phase === 'en_ciclo') out.ejercicio.push({ color: 'naranja', texto: 'Circuito en días de ciclo: tocaba muy suave (movilización y paseos)', detalle: 'confirmar que el hospital lo ve bien' })
    if (ctx.phase === 'valle' && c.tipo === 'aire' && libresHechos(c).some((x) => esSalto(x.nombre))) out.ejercicio.push({ color: 'naranja', texto: 'Saltos en el valle (D7-14): tocaba sesión suave, sin saltos' })
    const rec = recuperas(c)
    const max = pulsoMax(c)
    if (c.reposo || rec.length || max) {
      const enMeta = rec.filter((v) => v <= 1).length, noBajo = rec.filter((v) => v === 3).length
      out.ejercicio.push({
        color: noBajo ? 'naranja' : rec.length && enMeta === rec.length ? 'verde' : rec.length ? 'amarillo' : 'gris',
        texto: [c.reposo ? `Pulso en reposo ${c.reposo}` : '', max ? `${c.reposo ? 'más' : 'Pulso más'} alto ${max}` : '', rec.length ? `bajó de ${PULSO_META} en 1–1½ min ${enMeta} de ${rec.length} veces` : '', noBajo ? `${noBajo} sin bajar en 2 min` : ''].filter(Boolean).join(' · '),
        detalle: PEND,
      })
    }
    // Volvió a empezar un bloque con el pulso aún en 120 o más (los de 2 min sin bajar ya salen arriba).
    const altos = medidas(c).filter((m) => (m.pulso_desc ?? 0) >= PULSO_META && m.rec !== 3).length
    if (altos) out.ejercicio.push({ color: 'naranja', texto: `Tras descansar seguía en ${PULSO_META} o más: ${altos} ${altos === 1 ? 'vez' : 'veces'}`, detalle: PEND })
    const dm = descansoMedio(c)
    if (hechos && dm != null) out.ejercicio.push({ color: 'gris', texto: `Descanso medio entre bloques: ${dm} s` })
    const fin = finSesion(c)
    if (hechos) out.ejercicio.push(fin ? { color: (c.fatiga_fin ?? 0) >= 8 ? 'naranja' : c.fatiga_fin != null ? 'verde' : 'gris', texto: fin[0].toUpperCase() + fin.slice(1) } : { color: 'gris', texto: 'Fatiga y pulso al terminar sin registrar' })
    const alarmas = ej.rojo.filter((t) => t.startsWith('En el ejercicio'))
    if (hechos) out.ejercicio.push(alarmas.length ? { color: 'gris', texto: `Síntomas al terminar: ${alarmas.map((t) => t.replace('En el ejercicio: ', '')).join(', ')}`, detalle: 'en rojo en Signos y síntomas' } : { color: 'verde', texto: 'Al terminar: sin síntomas de alarma' })
  }
  const esf = log.extra?.effort
  if (esf != null) out.ejercicio.push({ color: esf >= 8 ? 'naranja' : 'verde', texto: `Esfuerzo: ${esf}/10` })
  if (log.extra?.respiracion?.min) out.ejercicio.push({ color: log.extra.respiracion.min >= 10 ? 'verde' : 'naranja', texto: `Respiración 4·4·4: ${log.extra.respiracion.min} de 10 min` })
  else out.ejercicio.push({ color: 'gris', texto: 'Respiración 4·4·4 sin registrar' })
  const mano = MANO_HORAS.filter((h) => log.extra?.mano?.[h]).length
  out.ejercicio.push({ color: mano >= MANO_HORAS.length / 2 ? 'verde' : mano > 0 ? 'naranja' : 'gris', texto: `Ejercicios de la mano: ${mano} de ${MANO_HORAS.length} rondas` })
  if (enCasa(log)) {
    const princ = PRINCIPALES.filter((s) => tomada(log.meals.find((m) => m.slot === s)))
    if (princ.length) {
      const n = princ.filter((s) => log.extra?.move_after?.[s]).length
      out.ejercicio.push({ color: n >= princ.length ? 'verde' : 'naranja', texto: `Caminar tras comer: ${n} de ${princ.length}` })
    }
  }
  // El pulso que no baja ya sale en Ejercicio; no se repite en Signos.
  out.notas = log.notes?.trim() || null

  out.signos = porGravedad(out.signos)
  const todas = [...out.signos, ...out.constantes, ...out.boca, ...(out.orina ? [out.orina] : []), ...(out.preventivos ? [out.preventivos.linea] : []), ...(out.suplementos ? [out.suplementos.linea] : []), ...(out.deposiciones ? [out.deposiciones] : []), ...out.nutricion, ...(out.hidratacion ? [out.hidratacion] : []), ...out.descanso, ...out.ejercicio, ...out.otros, { color: out.peso.color, texto: '' }]
  if (out.proteina) todas.push({ color: out.proteina.color, texto: '' }, ...out.proteina.tomas.map((t) => ({ color: t.color, texto: '' })))
  out.rojos = todas.filter((l) => l.color === 'rojo').length
  out.naranjas = todas.filter((l) => l.color === 'naranja').length
  return out
}

/** Título y texto del aviso de las 9:00 (corto: el detalle está en la app).
 *  0.56.0: salen TODOS los signos y síntomas marcados (también los leves), no solo los tres primeros naranja o rojo. */
export function avisoParte(p: Parte): { title: string; body: string } {
  // 0.61.0 · El peso es lo primero: va en el título (lo que más grande se ve en el móvil) y en la primera línea.
  const tp = textoPeso(p.peso)
  const title = `${p.peso.kg != null ? `⚖️ ${es(p.peso.kg, 2)} kg${p.peso.delDia ? '' : ` (${diaMes(p.peso.fecha!)})`} · ` : ''}Parte del ${fechaCorta(p.date)} 🌅`
  const lineaPeso = `⚖️ ${tp.principal}${tp.ref ? `\n${PUNTO[p.peso.ref!.color]} ${tp.ref}` : ''}${tp.liquidos?.length ? `\n💧 ${tp.liquidos.join('\n💧 ')}` : ''}${tp.aviso ? `\n${tp.aviso}` : ''}${tp.detalle ? `\n   ${tp.detalle}` : ''}`
  if (p.sinDatos) return { title, body: `${lineaPeso}\nAyer no se registró nada en Huma.` }
  const lineas: string[] = [lineaPeso]
  const BOCA_CUIDADO = /^Boca revisada|^Revisión de boca|^Boca no revisada/
  const clinicas = porGravedad([...p.constantes, ...p.boca.filter((b) => !BOCA_CUIDADO.test(b.texto)), ...p.signos, ...(p.orina ? [p.orina] : [])])
  const presentes = clinicas.filter((s) => s.color !== 'verde')
  lineas.push(presentes.length ? presentes.map((s) => `${PUNTO[s.color]} ${s.texto}`).join('\n') : '🟢 Sin signos ni síntomas')
  const dadas = p.rescate.filter((r) => r.estado === 'dada')
  lineas.push(dadas.length ? `💊 Rescate: ${dadas.map((r) => `${r.nombre}${r.veces > 1 ? ` ×${r.veces}` : ''}`).join(', ')}` : '💊 Sin medicación de rescate')
  lineas.push(...lineasSuplementos(p.suplementos))
  const nut: string[] = []
  if (p.proteina) nut.push(`${PUNTO[p.proteina.color]} Proteína ${p.proteina.total} g`)
  if (p.hidratacion && p.hidratacion.color !== 'gris') nut.push(`${PUNTO[p.hidratacion.color]} Líquidos ${p.hidratacion.texto.replace(/ de .*/, '')}`)
  const ay = p.nutricion.find((l) => l.texto.startsWith('Ayuno') && l.color !== 'gris')
  if (ay) nut.push(`${PUNTO[ay.color]} ${ay.texto.replace('Ayuno de la noche: ', 'Ayuno ')}`)
  if (nut.length) lineas.push(nut.join(' · '))
  if (p.deposiciones) lineas.push(`${PUNTO[p.deposiciones.color]} ${p.deposiciones.texto}`)
  if (p.preventivos && p.preventivos.linea.color !== 'verde') lineas.push(`${PUNTO[p.preventivos.linea.color]} ${p.preventivos.linea.texto}`)
  const cenaL = p.nutricion.find((l) => l.texto.startsWith('Cena:'))
  if (cenaL) lineas.push(`${PUNTO[cenaL.color]} ${cenaL.texto}`)
  const ejAlerta = p.ejercicio.filter((l) => l.color === 'rojo' || l.color === 'naranja')
  const ejSesion = p.ejercicio.find((l) => /^Circuito (sándwich|al aire)/.test(l.texto))
  if (ejSesion || ejAlerta.length) lineas.push([ejSesion ? `🏃 ${ejSesion.texto}` : '', ...ejAlerta.map((l) => `${PUNTO[l.color]} ${l.texto}`)].filter(Boolean).join('\n'))
  if (p.sinRellenar.length) lineas.push(`⚪ Sin rellenar: ${p.sinRellenar.join(', ')}`)
  return { title, body: lineas.join('\n') }
}

const fs = (xs: SupFila[], motivo = false) => xs.map((x) => `${x.nombre} (${x.momento}${motivo && x.motivo ? ` · ${x.motivo}` : ''})`).join(', ')
/** 0.63.0 · Suplementos en texto (aviso al móvil y Telegram): la línea de resumen y, debajo, cuáles no se dieron,
 *  cuáles no precisaba y cuáles quedaron sin marcar. */
export function lineasSuplementos(s: SuplementosParte | null): string[] {
  if (!s) return []
  return [
    `${PUNTO[s.linea.color]} 💊 ${s.linea.texto}`,
    s.noDadas.length ? `   ✗ No se dio: ${fs(s.noDadas, true)}` : '',
    s.noPrecisa.length ? `   – No precisa: ${fs(s.noPrecisa)}` : '',
    s.sinMarcar.length ? `   ⚪ Sin marcar: ${fs(s.sinMarcar)}` : '',
  ].filter(Boolean)
}

/** 0.56.0 · Parte completo en texto (para Telegram, que admite mensajes largos): todos los bloques, línea a línea. */
export function textoParte(p: Parte): string {
  const tp = textoPeso(p.peso)
  // 0.61.0 · El peso abre el mensaje, separado del resto.
  const t = `⚖️ ${tp.principal}\n${[tp.ref ? `${PUNTO[p.peso.ref!.color]} ${tp.ref}` : '', ...(tp.liquidos ?? []).map((x) => `💧 ${x}`), tp.aviso, tp.detalle ? `${PUNTO[p.peso.color]} ${tp.detalle}` : '', tp.ultimas ? `Últimas pesadas: ${tp.ultimas}` : ''].filter(Boolean).join('\n')}\n━━━━━━━━━━━━\nHuma · Parte del ${fechaLarga(p.date)} 🌅`.replace(/\n\n/g, '\n')
  if (p.sinDatos) return `${t}\n\nAyer no se registró nada en Huma.`
  const l = (x: Linea) => `${PUNTO[x.color]} ${x.texto}${x.detalle ? ` · ${x.detalle}` : ''}`
  const bloque = (titulo: string, xs: Linea[]) => (xs.length ? `\n${titulo}\n${xs.map(l).join('\n')}` : '')
  const cab = [`${p.fase}${p.lugar ? ` · ${p.lugar}` : ''}`, `${p.rojos ? `🔴 ${p.rojos}  ` : ''}${p.naranjas ? `🟠 ${p.naranjas}` : ''}`.trim(), p.sinRellenar.length ? `⚪ Se cerró sin rellenar: ${p.sinRellenar.join(', ')}` : ''].filter(Boolean)
  const res = p.rescate.map((r) => `• ${r.nombre}: ${{ dada: 'dado', np: 'no precisó', no_dada: 'no dado', sin_marcar: 'sin marcar' }[r.estado]}${r.estado === 'dada' && r.momentos.length ? ` (${r.momentos.join(', ')})` : ''}`)
  const prot = p.proteina ? [{ color: p.proteina.color, texto: `Proteína del día ${p.proteina.total} g`, detalle: p.proteina.tomas.map((x) => `${x.label} ${x.registrada ? `${x.g} g` : '—'}`).join(' · ') }] : []
  return [
    t, ...cab,
    bloque('🌡 Constantes y dolor', p.constantes),
    bloque('👄 Boca y mucosas', p.boca),
    bloque('🩺 Signos y síntomas', [...p.signos, ...(p.deposiciones ? [p.deposiciones] : []), ...(p.orina ? [p.orina] : [])]),
    p.preventivos ? bloque('🧴 Cuidados preventivos', [p.preventivos.linea]) : '',
    res.length ? `\n💊 Medicación de rescate\n${res.join('\n')}` : '',
    p.suplementos ? `\n🌿 Suplementos\n${lineasSuplementos(p.suplementos).join('\n')}` : '',
    bloque('🍽 Nutrición', [...p.nutricion, ...prot]),
    p.hidratacion ? bloque('💧 Hidratación', [p.hidratacion]) : '',
    bloque('😴 Energía y descanso', p.descanso),
    bloque('🏃 Ejercicio', p.ejercicio),
    bloque('📌 Otros', p.otros),
    p.notas ? `\n📝 Notas: ${p.notas}` : '',
  ].filter(Boolean).join('\n')
}

export { DIA_MAX, META_PRINCIPAL }
