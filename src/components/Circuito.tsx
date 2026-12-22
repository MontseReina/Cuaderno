import { useEffect, useState } from 'react'
import { currentPatientId, remove, save } from '../store'
import type { CircuitoDia, DailyLog, EjercicioLibre, ExerciseSession, SaltosOk } from '../store/types'
import { aerobicosDelCircuito, esSalto, libresDe, nombreAerobico, recuperas, textoLibre, ANTES, DESCANSOS, DESPUES, PASOS_SANDWICH, PAUSA_MAX_S, PULSO_META, ejerciciosDelCircuito, esAerobico, minutosBici, pasosHechos, recuperaDe, semaforoEjercicio, textoDescanso } from '../domain/circuito'
import { EFFORT_FACES } from '../domain/catalogs'
import { fmtDate } from '../domain/dates'
import { confirmar } from './Confirmar'
import { Segmented } from './ui'

type Extra = NonNullable<DailyLog['extra']>
interface Base {
  date: string
  draft: DailyLog
  set: <K extends keyof DailyLog>(k: K, v: DailyLog[K]) => void
  setExtra: (p: Partial<Extra>) => void
  cerrado: boolean
  onSalir: () => void
}

/** Segundos desde `t0`. Se calcula con el reloj del móvil, así no se atrasa si la pantalla se apaga. */
function useSegundos(t0: number | null, max: number) {
  const [, tic] = useState(0)
  const seg = t0 == null ? 0 : Math.min(max, Math.floor((Date.now() - t0) / 1000))
  const corre = t0 != null && seg < max
  useEffect(() => { if (!corre) return; const t = setInterval(() => tic((n) => n + 1), 500); return () => clearInterval(t) }, [corre])
  return seg
}
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
const finde = (d: string) => [0, 6].includes(new Date(d + 'T12:00').getDay())

const pide = (v: string) => (v === '' ? undefined : Number(v))
/** Quita la clave si no hay valor. */
function pon<T>(o: Record<number, T> | undefined, i: number, v: T | undefined): Record<number, T> {
  const n = { ...(o ?? {}) }
  if (v === undefined) delete n[i]; else n[i] = v
  return n
}

function Pulso({ label, value, onChange }: { label: string; value?: number | null; onChange: (v: number | undefined) => void }) {
  return (
    <label className="sw-pulso"><span className="lab">❤️ {label}</span>
      <span className="in"><input type="number" inputMode="numeric" min={40} max={220} placeholder="—" value={value ?? ''} onChange={(e) => onChange(pide(e.target.value))} /><span className="small">ppm</span></span>
    </label>
  )
}

/** 0.59.0 · La práctica del día, a la vista en Ejercicio: cómo está, el sándwich por bloques (con pulso y descanso) y cómo termina.
 *  Se puede apuntar siempre, también por la noche: el semáforo avisa, pero no esconde ni bloquea los bloques. */
export function Circuito({ date, draft, set, setExtra, cerrado, phase, limites, plaquetas, saltos, fuerza, aero, motivos, usados }: Base & {
  usados: { fuerza: string[]; aerobico: string[] }
  phase: string; limites?: string | null; plaquetas: { valor: number; fecha: string } | null; saltos: SaltosOk | null
  fuerza: ExerciseSession[]; aero: ExerciseSession[]; motivos: string[]
}) {
  const c: CircuitoDia = draft.extra?.circuito ?? { tipo: finde(date) ? 'aire' : 'sandwich' }
  // Cualquier cambio quita la marca de guardado: hay que volver a guardar para que pase a Fuerza y Aeróbico.
  const upd = (p: Partial<CircuitoDia>) => setExtra({ circuito: { ...c, guardado: undefined, ...p } })
  const sem = semaforoEjercicio(c, draft, phase)
  const hechos = pasosHechos(c)
  const marcados = ANTES.filter((a) => c.antes?.[a.key]).length
  const [verAntes, setVerAntes] = useState(false)
  const pendiente = PASOS_SANDWICH.findIndex((_, i) => !c.pasos?.[i])
  const [abierto, setAbierto] = useState<number | null>(() => (pendiente >= 0 && !cerrado ? pendiente : null))
  const [crono, setCrono] = useState<{ i: number; t0: number } | null>(null)
  const [libreAbierto, setLibreAbierto] = useState<number | null>(() => (cerrado || libresDe(c).length ? null : 0))
  const seg = useSegundos(crono?.t0 ?? null, PAUSA_MAX_S)
  const [noHoy, setNoHoy] = useState(false)
  const [quien, setQuien] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  const tocarAntes = (k: string) => {
    const a = { ...(c.antes ?? {}) }
    if (k === 'nada') { upd({ antes: a.nada ? {} : { nada: true } }); setVerAntes(false); return }
    delete a.nada
    if (a[k]) delete a[k]; else a[k] = true
    upd({ antes: a })
  }
  /** Pulso y descanso de un bloque: al cambiar uno se recalcula en cuánto bajó de 120. */
  const medir = (i: number, p: { pulso?: number; descanso?: number; pulso_desc?: number }) => {
    const pulso = pon(c.pulso, i, 'pulso' in p ? p.pulso : c.pulso?.[i])
    const descanso = pon(c.descanso, i, 'descanso' in p ? p.descanso : c.descanso?.[i])
    const pulso_desc = pon(c.pulso_desc, i, 'pulso_desc' in p ? p.pulso_desc : c.pulso_desc?.[i])
    upd({ pulso, descanso, pulso_desc, recupera: pon(c.recupera, i, recuperaDe(pulso[i], descanso[i], pulso_desc[i])) })
  }
  const hacer = (i: number, v: number | true | 'abd' | undefined) => upd({ pasos: pon(c.pasos, i, v) })
  const cerrarBloque = (i: number) => {
    const pasos = c.pasos?.[i] ? c.pasos : pon(c.pasos, i, true as const)
    upd({ pasos })
    setCrono(null)
    const sig = PASOS_SANDWICH.findIndex((_, j) => j > i && !pasos?.[j])
    setAbierto(sig >= 0 ? sig : null)
  }
  const borrarBloque = (i: number) => upd({ pasos: pon(c.pasos, i, undefined), pulso: pon(c.pulso, i, undefined), descanso: pon(c.descanso, i, undefined), pulso_desc: pon(c.pulso_desc, i, undefined), recupera: pon(c.recupera, i, undefined) })
  const noBaja = recuperas(c).some((v) => v === 3)
  const alarma = DESPUES.some((d) => d.alarma && c.despues?.[d.key])

  const guardar = async () => {
    if (cerrado) return
    setGuardando(true)
    try {
      const comun = { date, patient_id: currentPatientId() }
      // Fuerza: se cambian solo los ejercicios que puso el circuito; lo escrito a mano (y sus series) se respeta.
      const nuevos = ejerciciosDelCircuito(c)
      const s = fuerza[0]
      const previos = s?.exercises ?? []
      const lista = [...previos.filter((e) => !e.circuito), ...nuevos.map((n) => (n.series ? undefined : previos.find((e) => e.circuito && e.name === n.name)) ?? n)]
      if (lista.length) await save('exercise_sessions', { ...(s ?? {}), ...comun, kind: 'fuerza', exercises: lista } as ExerciseSession)
      else if (s && previos.some((e) => e.circuito)) await remove('exercise_sessions', s.id)
      const b = aero.find((x) => x.exercises[0]?.circuito)
      const min = minutosBici(c), que = aerobicosDelCircuito(c)
      if (que) await save('exercise_sessions', { ...(b ?? {}), ...comun, kind: 'aerobico', exercises: [{ ...(b?.exercises[0] ?? {}), name: que, circuito: true }], minutes: min || null } as ExerciseSession)
      else if (b) await remove('exercise_sessions', b.id)
      const otrosAero = aero.some((x) => x !== b)
      set('activity', { ...(draft.activity ?? {}), fuerza: lista.length > 0, aerobico: !!que || otrosAero })
      const no = { ...(draft.extra?.ex_no ?? {}) }
      if (lista.length) delete no.fuerza
      if (que) delete no.aerobico
      const d = new Date()
      setExtra({ ex_no: no, circuito: { ...c, guardado: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` } })
      setAbierto(null)
    } finally { setGuardando(false) }
  }
  const noSeHace = (m: string) => { setExtra({ circuito: c, ex_no: { ...(draft.extra?.ex_no ?? {}), ...(fuerza.length ? {} : { fuerza: m }), ...(aero.length ? {} : { aerobico: m }) } }); setNoHoy(false); setAbierto(null) }
  const motivoNo = !hechos ? draft.extra?.ex_no?.fuerza ?? draft.extra?.ex_no?.aerobico : null

  const Descanso = ({ valor, poner }: { valor?: number | null; poner: (v: number | undefined) => void }) => (
    <div className="sw-op cinco">
      {DESCANSOS.map((s) => <button key={s} type="button" className={'ej-sino' + (valor === s ? ' on' : '')} aria-pressed={valor === s} onClick={() => poner(valor === s ? undefined : s)}>{s === 0 ? 'Nada' : textoDescanso(s)}</button>)}
    </div>
  )

  type Med = { pulso?: number; descanso?: number; pulso_desc?: number }
  /** Pulso al acabar, descanso (botones o cronómetro) y pulso tras descansar: igual en el gimnasio y al aire libre. */
  const medidasBloque = (i: number, m: Med, poner: (p: Med) => void) => {
    const corre = crono?.i === i
    return (
      <>
        <Pulso label="Pulso al acabar" value={m.pulso} onChange={(x) => poner({ pulso: x })} />
        <div className="sw-desc">
          <span className="lab" style={{ margin: 0 }}>⏱ ¿Cuánto descansa?</span>
          {Descanso({ valor: m.descanso, poner: (x) => { setCrono(null); poner({ descanso: x }) } })}
          <button type="button" className="btn secondary block" onClick={() => { if (corre) { poner({ descanso: seg }); setCrono(null) } else setCrono({ i, t0: Date.now() }) }}>{corre ? `Parar y apuntar · ${mmss(seg)}` : 'Cronometrar el descanso'}</button>
          {corre && seg >= PAUSA_MAX_S && <span className="small" role="alert"><strong>Ya van 2 minutos.</strong> Mirad el pulso.</span>}
          <Pulso label="Pulso tras descansar" value={m.pulso_desc} onChange={(x) => poner({ pulso_desc: x })} />
          <span className="muted small">Meta de Celia: bajar de {PULSO_META} en 1–1½ min. Sin reloj: latidos en 15 segundos × 4.</span>
        </div>
      </>
    )
  }
  const detMed = (m: Med) => [m.pulso ? `❤️ ${m.pulso}` : '', m.descanso != null ? (m.descanso ? `descanso ${textoDescanso(m.descanso)}` : 'sin descanso') + (m.pulso_desc ? ` → ❤️ ${m.pulso_desc}` : '') : ''].filter(Boolean)

  // ---------- 0.60.0 · Aire libre: los ejercicios se escriben a mano, de fuerza o aeróbicos ----------
  // Si aún no hay nada se enseñan cuatro huecos (fuerza, aeróbico, fuerza, aeróbico); los que queden sin nombre no cuentan.
  const guardados = libresDe(c)
  const libres: EjercicioLibre[] = guardados.length ? guardados : cerrado ? [] : [{ tipo: 'fuerza', nombre: '' }, { tipo: 'aerobico', nombre: '' }, { tipo: 'fuerza', nombre: '' }, { tipo: 'aerobico', nombre: '' }]
  const ponLibre = (i: number, p: Partial<EjercicioLibre>) => upd({ libre: libres.map((e, j) => (j === i ? { ...e, ...p } : e)) })
  const conNombre = libres.filter((e) => e.nombre.trim())
  const faltaCierre = conNombre.length > 0 && conNombre[conNombre.length - 1].tipo === 'fuerza'
  const anadir = (tipo: EjercicioLibre['tipo']) => { upd({ libre: [...libres, { tipo, nombre: '' }] }); setLibreAbierto(libres.length); setCrono(null) }
  const sugerencias = (t: EjercicioLibre['tipo']) => {
    const base = t === 'fuerza' ? ['Sentadillas', 'Piernas con pesas en los tobillos', 'Gomas: piernas hacia fuera', 'Gomas: pecho y espalda, con un brazo', 'Abdominales'] : ['Tabata', 'Caminar deprisa', 'Bici', ...(saltos && sem.nivel === 'bien' ? ['Saltos en zigzag', 'Saltos de lado a lado', 'Sentadilla con salto'] : [])]
    const mios = usados[t].filter((x) => t === 'fuerza' || !esSalto(x) || (saltos && sem.nivel === 'bien'))
    return [...mios, ...base.filter((x) => !mios.some((m) => m.toLowerCase() === x.toLowerCase()))].slice(0, 8)
  }
  const Num = (label: string, value: number | null | undefined, on: (v: number | null) => void, paso?: string) => (
    <label key={label} className="sw-num"><span className="small">{label}</span><input type="number" inputMode={paso ? 'decimal' : 'numeric'} step={paso} min={0} placeholder="—" value={value ?? ''} onChange={(e) => on(pide(e.target.value) ?? null)} /></label>
  )

  return (
    <div className="circ">
      <h2 className="sw-h">El sándwich de Celia</h2>
      <p className="muted small" style={{ margin: '.1rem 0 .5rem' }}>Aeróbico, fuerza, aeróbico, fuerza… y siempre se cierra con aeróbico.</p>
      <Segmented options={[{ value: 'sandwich' as const, label: 'Gimnasio' }, { value: 'aire' as const, label: 'Aire libre' }]} value={c.tipo} onChange={(v) => v && upd({ tipo: v })} />
      {limites && <div className="notice"><strong>Límites de traumatología:</strong> {limites}</div>}

      <section className="card">
        <h3 className="circ-h">1 · Antes de empezar</h3>
        <Pulso label="Pulso en reposo" value={c.reposo} onChange={(v) => upd({ reposo: v ?? null })} />
        <div className="circ-dos">
          <button type="button" className={'ej-sino' + (c.antes?.nada ? ' on' : '')} aria-pressed={!!c.antes?.nada} onClick={() => tocarAntes('nada')}>{c.antes?.nada ? '✓ ' : ''}Está bien</button>
          <button type="button" className={'ej-sino' + (marcados ? ' ojo' : '')} aria-expanded={verAntes || !!marcados} onClick={() => setVerAntes(!verAntes)}>{marcados ? `Tiene ${marcados} cosa${marcados > 1 ? 's' : ''}` : 'Tiene algo…'}</button>
          {(verAntes || !!marcados) && ANTES.map((a) => (
            <button key={a.key} type="button" className={'ej-sino' + (c.antes?.[a.key] ? (a.nivel > 1 ? ' mal' : ' ojo') : '')} aria-pressed={!!c.antes?.[a.key]} onClick={() => tocarAntes(a.key)}>{c.antes?.[a.key] ? '✓ ' : ''}{a.label}</button>
          ))}
        </div>
        <div className={'circ-sem ' + sem.nivel} role="status"><strong>{sem.titulo}</strong><span>{sem.texto}</span></div>
        <p className="muted small" style={{ margin: '.5rem 0 0' }}>Temperatura de hoy: {draft.temp_max != null ? `${String(draft.temp_max).replace('.', ',')} °C` : 'sin apuntar'} · Últimas plaquetas: {plaquetas ? `${plaquetas.valor} (${fmtDate(plaquetas.fecha)})` : 'sin datos'}</p>
      </section>

      {c.tipo === 'sandwich' && (
        <section className="card">
          <h3 className="circ-h">2 · El sándwich · {hechos} de {PASOS_SANDWICH.length}</h3>
          <div className="sw-capas">
            {PASOS_SANDWICH.map((p, i) => (
              <button key={i} type="button" className={(esAerobico(i) ? 'ae' : 'fz') + (c.pasos?.[i] ? ' hecho' : '') + (abierto === i ? ' on' : '')} aria-label={`Bloque ${i + 1}, ${esAerobico(i) ? 'aeróbico' : 'fuerza'}, ${p.titulo}`} onClick={() => setAbierto(abierto === i ? null : i)}>
                <span className="emo" aria-hidden="true">{esAerobico(i) ? '🚴' : '💪'}</span><span>{c.pasos?.[i] ? '✓' : i + 1}</span>
              </button>
            ))}
          </div>
          <p className="muted small" style={{ margin: 0 }}>Tocad un bloque para apuntarlo. Si un día hace menos, dejad el resto en blanco.</p>
          {PASOS_SANDWICH.map((p, i) => {
            const v = c.pasos?.[i], ae = esAerobico(i), ultimo = i === PASOS_SANDWICH.length - 1
            const det = [typeof v === 'number' ? `${v} min` : v === 'abd' ? '3 min de abdominales' : '', ...detMed({ pulso: c.pulso?.[i], descanso: c.descanso?.[i], pulso_desc: c.pulso_desc?.[i] })].filter(Boolean).join(' · ')
            return (
              <div key={i} className={'sw-b ' + (ae ? 'ae' : 'fz') + (v ? ' hecho' : '')}>
                <button type="button" className="sw-cab" aria-expanded={abierto === i} onClick={() => setAbierto(abierto === i ? null : i)}>
                  <span className="ej-num">{v ? '✓' : i + 1}</span>
                  <span className="t"><span className="k">{ae ? 'AERÓBICO' : 'FUERZA'}{ultimo ? ' · CIERRE' : ''}</span><strong>{ae ? nombreAerobico(c, i) : c.nombres?.[i] || (p.ejemplo ?? p.titulo)}</strong><span className="d">{det || (v ? 'hecho' : p.texto)}</span></span>
                  <span aria-hidden="true">{abierto === i ? '▴' : '▾'}</span>
                </button>
                {abierto === i && (
                  <div className="sw-form">
                    {ae ? (
                      <><label><span className="lab">¿Qué aeróbico?</span><input type="text" value={c.nombres?.[i] ?? 'Bici'} onChange={(e) => upd({ nombres: { ...(c.nombres ?? {}), [i]: e.target.value } })} /></label>
                      <div><span className="lab">Minutos</span>
                        <div className="sw-op">
                          {[3, 5, 8, 10].map((m) => <button key={m} type="button" className={'ej-sino' + (v === m ? ' on' : '')} aria-pressed={v === m} onClick={() => hacer(i, v === m ? undefined : m)}>{m}</button>)}
                          <button type="button" className={'ej-sino' + (v === 'abd' ? ' on' : '')} style={{ gridColumn: '1 / -1' }} aria-pressed={v === 'abd'} onClick={() => hacer(i, v === 'abd' ? undefined : 'abd')}>Bici ocupada: 3 min de abdominales</button>
                        </div>
                      </div></>
                    ) : p.tipo === 'maquina' && (
                      <label><span className="lab">¿Qué ejercicio?</span><input type="text" value={c.nombres?.[i] ?? p.ejemplo ?? ''} onChange={(e) => upd({ nombres: { ...(c.nombres ?? {}), [i]: e.target.value } })} /></label>
                    )}
                    {!ultimo && (
                      <>
                        {medidasBloque(i, { pulso: c.pulso?.[i], descanso: c.descanso?.[i], pulso_desc: c.pulso_desc?.[i] }, (x) => medir(i, x))}
                      </>
                    )}
                    {ultimo && <span className="muted small">El pulso y la fatiga del final se apuntan abajo, en «Cómo termina».</span>}
                    <button type="button" className="btn block" disabled={ae && !v} onClick={() => cerrarBloque(i)}>{ae && !v ? 'Elegid antes los minutos' : ultimo ? 'Hecho' : 'Hecho, siguiente bloque'}</button>
                    {v && <button type="button" className="btn sm ghost" onClick={() => borrarBloque(i)}>Borrar este bloque</button>}
                  </div>
                )}
              </div>
            )
          })}
          {noBaja && <div className="circ-sem no" role="alert"><strong>Terminad la sesión</strong><span>El pulso no ha bajado de {PULSO_META} tras 2 minutos. Descansar, guardarlo y comentarlo con el equipo.</span></div>}
        </section>
      )}

      {c.tipo === 'aire' && (
        <section className="card">
          <h3 className="circ-h">2 · Al aire libre · {conNombre.length} {conNombre.length === 1 ? 'ejercicio' : 'ejercicios'}</h3>
          <p className="muted small" style={{ margin: 0 }}>Escribid lo que hace, en orden: fuerza, aeróbico, fuerza… y cerrad con aeróbico. Lo que quede sin nombre no cuenta.</p>
          {libres.map((e, i) => {
            const ae = e.tipo === 'aerobico', on = libreAbierto === i, nombre = e.nombre.trim()
            const det = [textoLibre(e), ...detMed(e)].filter(Boolean).join(' · ')
            return (
              <div key={i} className={'sw-b ' + (ae ? 'ae' : 'fz') + (nombre ? ' hecho' : '')}>
                <button type="button" className="sw-cab" aria-expanded={on} onClick={() => { setCrono(null); setLibreAbierto(on ? null : i) }}>
                  <span className="ej-num">{i + 1}</span>
                  <span className="t"><span className="k">{ae ? 'AERÓBICO' : 'FUERZA'}</span>{nombre ? <strong>{nombre}</strong> : <span className="vacio">Tocad para escribirlo</span>}{det && <span className="d">{det}</span>}</span>
                  <span aria-hidden="true">{on ? '▴' : '▾'}</span>
                </button>
                {on && (
                  <div className="sw-form">
                    <div className="circ-dos" style={{ marginTop: 0 }}>
                      {(['fuerza', 'aerobico'] as const).map((t) => <button key={t} type="button" className={'ej-sino' + (e.tipo === t ? ' on' : '')} aria-pressed={e.tipo === t} onClick={() => ponLibre(i, { tipo: t })}>{t === 'fuerza' ? '💪 Fuerza' : '🏃 Aeróbico'}</button>)}
                    </div>
                    <div>
                      <label><span className="lab">¿Qué ha hecho?</span><input type="text" value={e.nombre} placeholder={ae ? 'Ej.: tabata, saltos en zigzag…' : 'Ej.: sentadillas con goma…'} onChange={(x) => ponLibre(i, { nombre: x.target.value })} /></label>
                      {!nombre && <div className="chips-wrap">{sugerencias(e.tipo).map((x) => <button key={x} type="button" className="chip" onClick={() => ponLibre(i, { nombre: x })}>{x}</button>)}</div>}
                    </div>
                    {esSalto(nombre) && (!saltos || sem.nivel === 'suave' || sem.nivel === 'no') && (
                      <div className="notice" style={{ margin: 0 }}>⚠️ {!saltos ? 'Los saltos esperan el visto bueno de la fisio y la cifra de plaquetas del equipo. Si ya los ha hecho, apuntadlo igual y comentadlo.' : 'Hoy tocaba sin saltos. Si ya los ha hecho, apuntadlo igual y comentadlo.'}</div>
                    )}
                    <div className={ae ? 'circ-dos' : 'sw-tres'} style={{ marginTop: 0 }}>
                      {ae ? [Num('Minutos', e.min, (v) => ponLibre(i, { min: v })), Num('Repeticiones', e.reps, (v) => ponLibre(i, { reps: v }))]
                        : [Num('Series', e.series, (v) => ponLibre(i, { series: v })), Num('Repeticiones', e.reps, (v) => ponLibre(i, { reps: v })), Num('Peso (kg)', e.kg, (v) => ponLibre(i, { kg: v }), '0.5')]}
                    </div>
                    {medidasBloque(100 + i, e, (p) => ponLibre(i, p))}
                    <button type="button" className="btn block" disabled={!nombre} onClick={() => { setCrono(null); setLibreAbierto(i + 1 < libres.length ? i + 1 : null) }}>{!nombre ? 'Escribid antes el ejercicio' : i + 1 < libres.length ? 'Hecho, siguiente' : 'Hecho'}</button>
                    <button type="button" className="btn sm ghost" onClick={() => { upd({ libre: libres.filter((_, j) => j !== i) }); setLibreAbierto(null); setCrono(null) }}>Quitar este ejercicio</button>
                  </div>
                )}
              </div>
            )
          })}
          {!cerrado && (
            <div className="circ-dos">
              <button type="button" className="btn secondary" onClick={() => anadir('fuerza')}>+ Fuerza</button>
              <button type="button" className="btn secondary" onClick={() => anadir('aerobico')}>+ Aeróbico</button>
            </div>
          )}
          {faltaCierre && <p className="small" style={{ margin: '.6rem 0 0' }}>Falta cerrar con aeróbico.</p>}
          {noBaja && <div className="circ-sem no" role="alert"><strong>Terminad la sesión</strong><span>El pulso no ha bajado de {PULSO_META} tras 2 minutos. Descansar, guardarlo y comentarlo con el equipo.</span></div>}
          <details style={{ marginTop: '.8rem' }}>
            <summary className="small"><strong>Saltos:</strong> {saltos ? `visto bueno del ${fmtDate(saltos.fecha)}` : 'pendientes del visto bueno de la fisio'}</summary>
            {!saltos ? (quien == null ? <button type="button" className="btn secondary block" style={{ marginTop: '.5rem' }} onClick={() => setQuien('')}>Ya hay visto bueno: apuntarlo</button> : (
              <>
                <label className="field"><span>¿Quién lo ha dicho y con qué límites?</span><input type="text" value={quien} placeholder="Ej.: la fisio, con plaquetas por encima de…" onChange={(e) => setQuien(e.target.value)} /></label>
                <button type="button" className="btn block" disabled={quien.trim().length < 4} onClick={() => { setExtra({ saltos_ok: { quien: quien.trim(), fecha: date } }); setQuien(null) }}>Guardar el visto bueno</button>
              </>
            )) : (
              <>
                <p className="muted small">{saltos.quien}</p>
                <button type="button" className="btn sm ghost" onClick={async () => { if (await confirmar('¿Volver a bloquear los saltos?', { aceptar: 'Bloquear' })) setExtra({ saltos_ok: { quien: '', fecha: date, bloqueado: true } }) }}>Volver a bloquear</button>
              </>
            )}
          </details>
        </section>
      )}

      <section className="card">
        <h3 className="circ-h">3 · Cómo termina la sesión</h3>
        <strong className="small">¿Con qué fatiga termina? Que lo diga él.</strong>
        <div className="ej-caras">
          {EFFORT_FACES.map((f) => (
            <button key={f.value} type="button" className={'ej-cara' + (c.fatiga_fin === f.value ? ' on' : '')} aria-pressed={c.fatiga_fin === f.value} onClick={() => upd({ fatiga_fin: c.fatiga_fin === f.value ? null : f.value })}>
              <span className="f" aria-hidden="true">{f.face}</span><span className="n">{f.value}</span><span className="l">{f.value === 0 ? 'Ninguna' : f.value === 2 ? 'Muy poca' : f.value === 4 ? 'Algo' : f.value === 6 ? 'Bastante' : f.value === 8 ? 'Mucha' : 'Agotado'}</span>
            </button>
          ))}
        </div>
        <div style={{ display: 'grid', gap: '.5rem', marginTop: '.8rem' }}>
          <Pulso label="Pulso al terminar" value={c.pulso_fin} onChange={(v) => upd({ pulso_fin: v ?? null })} />
          <Pulso label="Pulso a los 2 minutos" value={c.pulso_fin2} onChange={(v) => upd({ pulso_fin2: v ?? null })} />
        </div>
        {(c.pulso_fin2 ?? 0) >= PULSO_META && <div className="circ-sem suave"><strong>A los 2 minutos sigue en {c.pulso_fin2}</strong><span>Que descanse y comentadlo con el equipo.</span></div>}
        <strong className="small" style={{ display: 'block', margin: '.8rem 0 .3rem' }}>¿Ha notado algo?</strong>
        <div className="circ-dos">
          <button type="button" className={'ej-sino ancho' + (c.despues?.nada ? ' on' : '')} aria-pressed={!!c.despues?.nada} onClick={() => upd({ despues: c.despues?.nada ? {} : { nada: true } })}>{c.despues?.nada ? '✓ ' : ''}Nada</button>
          {DESPUES.map((d) => <button key={d.key} type="button" className={'ej-sino' + (c.despues?.[d.key] ? (d.alarma ? ' mal' : ' ojo') : '')} aria-pressed={!!c.despues?.[d.key]} onClick={() => { const x = { ...(c.despues ?? {}) }; delete x.nada; if (x[d.key]) delete x[d.key]; else x[d.key] = true; upd({ despues: x }) }}>{c.despues?.[d.key] ? '✓ ' : ''}{d.label}</button>)}
        </div>
        {alarma && <div className="circ-sem no" role="alert"><strong>Parar y avisar al equipo</strong><span>Queda en rojo en Signos y síntomas.</span></div>}
      </section>

      {!cerrado && (
        <div className="ej-pie">
          {hechos > 0 && <button type="button" className={'btn block' + (c.guardado ? ' secondary' : '')} disabled={guardando || !!c.guardado} onClick={guardar}>{guardando ? 'Guardando…' : c.guardado ? `✓ Sesión guardada a las ${c.guardado}` : 'Guardar la sesión'}</button>}
          {!hechos && motivoNo && <p className="small" style={{ textAlign: 'center' }}>Hoy no se ha hecho · {motivoNo}</p>}
          {!hechos && !noHoy && <button type="button" className="btn block ej-no" onClick={() => setNoHoy(true)}>{motivoNo ? 'Cambiar el motivo' : 'Hoy no se hace · decir motivo'}</button>}
        </div>
      )}
      {!hechos && noHoy && <div className="ej-motivos">{motivos.map((m) => <button key={m} type="button" className="ej-motivo" onClick={() => noSeHace(m)}>{m}</button>)}</div>}
    </div>
  )
}

const DIEZ_MIN = 600
export function Respiracion({ draft, setExtra, onSalir }: Base) {
  const r = draft.extra?.respiracion
  const [aguanta, setAguanta] = useState<2 | 4>(r?.aguanta ?? 4)
  const [t0, setT0] = useState<number | null>(null)
  const seg = useSegundos(t0, DIEZ_MIN)
  const corre = t0 != null && seg < DIEZ_MIN
  const ciclo = 8 + aguanta, s = seg % ciclo
  const fase = s < 4 ? 0 : s < 4 + aguanta ? 1 : 2
  const n = fase === 0 ? s + 1 : fase === 1 ? s - 3 : s - 3 - aguanta
  const fin = t0 != null && seg >= DIEZ_MIN
  const marcar = (min: number) => setExtra({ respiracion: { ...(r ?? {}), min, aguanta } })
  useEffect(() => { if (fin && (r?.min ?? 0) < 10) marcar(10) }, [fin]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="circ">
      <div className="resp-marco"><div className={'resp-bola f' + (corre ? fase : 'x')}><strong>{corre ? n : fin ? '✓' : '4'}</strong><span>{fin ? 'Hecho' : ['Coge aire', 'Aguanta', 'Suelta'][corre ? fase : 0]}</span></div></div>
      <p style={{ textAlign: 'center' }}>{['Por la nariz, las costillas se abren', 'Quieto, como cargando energía', 'Despacio, hasta vaciar'][corre ? fase : 0]}</p>
      <div className="circ-crono" style={{ textAlign: 'center' }}>{mmss(seg)} <span className="muted small">de 10:00</span></div>
      <button type="button" className="btn block" style={{ minHeight: '3rem', margin: '.6rem 0' }} onClick={() => {
        if (corre) { const m = Math.round(seg / 60); if (m > (r?.min ?? 0)) marcar(m); setT0(null) } else setT0(Date.now())
      }}>{corre ? 'Parar' : fin ? 'Otra vez' : 'Empezar'}</button>
      {!corre && <Segmented options={[{ value: 4 as const, label: '4 · 4 · 4' }, { value: 2 as const, label: '4 · 2 · 4, más fácil' }]} value={aguanta} onChange={(v) => v && setAguanta(v)} />}
      <div className="card" style={{ marginTop: '.8rem' }}>
        <button type="button" className={'ej-sino ancho' + ((r?.min ?? 0) >= 10 ? ' on' : '')} style={{ width: '100%' }} aria-pressed={(r?.min ?? 0) >= 10} onClick={() => marcar((r?.min ?? 0) >= 10 ? 0 : 10)}>{(r?.min ?? 0) >= 10 ? '✓ Hecha hoy, 10 minutos' : 'Ya la ha hecho: marcar 10 minutos'}</button>
        {!!r?.min && r.min < 10 && <p className="small">Hoy lleva {r.min} min.</p>}
        <div className="field"><span>Su momento fijo</span>
          <Segmented options={[{ value: 'luz_roja' as const, label: 'Con la luz roja' }, { value: 'tras_ejercicio' as const, label: 'Tras el ejercicio' }, { value: 'dormir' as const, label: 'Antes de dormir' }]} value={r?.momento ?? null} onChange={(v) => setExtra({ respiracion: { ...(r ?? {}), momento: v } })} />
        </div>
        <p className="muted small">Tumbado boca arriba, rodillas dobladas y manos sobre las costillas de abajo. Si se marea o le falta el aire, que pare y respire normal.</p>
      </div>
      <div className="ej-pie"><button type="button" className="btn block" onClick={onSalir}>Listo</button></div>
    </div>
  )
}
