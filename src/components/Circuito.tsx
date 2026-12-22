import { useEffect, useState } from 'react'
import { currentPatientId, remove, save } from '../store'
import type { CircuitoDia, DailyLog, ExerciseSession, SaltosOk } from '../store/types'
import { ANTES, DESPUES, FUERZA_AIRE, PASOS_SANDWICH, PAUSA_MAX_S, RECUPERA, SALTOS_AIRE, ejerciciosDelCircuito, minutosBici, pasosHechos, semaforoEjercicio } from '../domain/circuito'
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

export function Circuito({ date, draft, set, setExtra, cerrado, onSalir, phase, limites, plaquetas, saltos, fuerza, aero, motivos }: Base & {
  phase: string; limites?: string | null; plaquetas: { valor: number; fecha: string } | null; saltos: SaltosOk | null
  fuerza: ExerciseSession[]; aero: ExerciseSession[]; motivos: string[]
}) {
  const c: CircuitoDia = draft.extra?.circuito ?? { tipo: finde(date) ? 'aire' : 'sandwich' }
  const upd = (p: Partial<CircuitoDia>) => setExtra({ circuito: { ...c, ...p } })
  const sem = semaforoEjercicio(c, draft, phase)
  const puede = sem.nivel === 'bien' || sem.nivel === 'suave'
  const suave = sem.nivel === 'suave'
  const hechos = pasosHechos(c)
  const [pausa, setPausa] = useState<number | null>(null)
  const seg = useSegundos(pausa, PAUSA_MAX_S)
  const [noHoy, setNoHoy] = useState(false)
  const [quien, setQuien] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  const tocarAntes = (k: string) => {
    const a = { ...(c.antes ?? {}) }
    if (k === 'nada') { upd({ antes: a.nada ? {} : { nada: true } }); return }
    delete a.nada
    if (a[k]) delete a[k]; else a[k] = true
    upd({ antes: a })
  }
  const actual = PASOS_SANDWICH.findIndex((_, i) => !c.pasos?.[i])
  const hacer = (i: number, v: number | true | 'abd') => { upd({ pasos: { ...(c.pasos ?? {}), [i]: v } }); setPausa(null) }
  const quitar = (i: number) => {
    const p = { ...(c.pasos ?? {}) }, r = { ...(c.recupera ?? {}) }
    delete p[i]; delete r[i]
    upd({ pasos: p, recupera: r })
  }
  // La pausa del pulso es de la última bici hecha que aún no la tiene.
  const ultimaBici = PASOS_SANDWICH.reduce((u, p, i) => (p.tipo === 'bici' && typeof c.pasos?.[i] === 'number' ? i : u), -1)
  const noBaja = Object.values(c.recupera ?? {}).some((v) => v === 3)
  const alarma = DESPUES.some((d) => d.alarma && c.despues?.[d.key])

  const guardar = async () => {
    if (cerrado) { onSalir(); return }
    setGuardando(true)
    try {
      const comun = { date, patient_id: currentPatientId() }
      // Fuerza: se cambian solo los ejercicios que puso el circuito; lo escrito a mano (y sus series) se respeta.
      const nuevos = ejerciciosDelCircuito(c)
      const s = fuerza[0]
      const previos = s?.exercises ?? []
      const lista = [...previos.filter((e) => !e.circuito), ...nuevos.map((n) => previos.find((e) => e.circuito && e.name === n.name) ?? n)]
      if (lista.length) await save('exercise_sessions', { ...(s ?? {}), ...comun, kind: 'fuerza', exercises: lista } as ExerciseSession)
      else if (s && previos.some((e) => e.circuito)) await remove('exercise_sessions', s.id)
      const b = aero.find((x) => x.exercises[0]?.circuito)
      const min = c.tipo === 'sandwich' ? minutosBici(c) : 0
      if (min) await save('exercise_sessions', { ...(b ?? {}), ...comun, kind: 'aerobico', exercises: [{ ...(b?.exercises[0] ?? {}), name: 'Bicicleta', circuito: true }], minutes: min } as ExerciseSession)
      else if (b) await remove('exercise_sessions', b.id)
      const otrosAero = aero.some((x) => x !== b)
      set('activity', { ...(draft.activity ?? {}), fuerza: lista.length > 0, aerobico: !!min || otrosAero })
      const no = { ...(draft.extra?.ex_no ?? {}) }
      if (lista.length) delete no.fuerza
      if (min) delete no.aerobico
      const d = new Date()
      setExtra({ ex_no: no, circuito: { ...c, guardado: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` } })
      onSalir()
    } finally { setGuardando(false) }
  }
  const noSeHace = (m: string) => { setExtra({ circuito: c, ex_no: { ...(draft.extra?.ex_no ?? {}), ...(fuerza.length ? {} : { fuerza: m }), ...(aero.length ? {} : { aerobico: m }) } }); onSalir() }

  return (
    <div className="circ">
      <Segmented options={[{ value: 'sandwich' as const, label: 'Gimnasio' }, { value: 'aire' as const, label: 'Aire libre' }]} value={c.tipo} onChange={(v) => v && upd({ tipo: v })} />
      {limites && <div className="notice"><strong>Límites de traumatología:</strong> {limites}</div>}

      <section className="card">
        <h2 className="circ-h">1. ¿Cómo está ahora?</h2>
        <div className="circ-dato"><span>Temperatura de hoy</span><strong>{draft.temp_max != null ? `${String(draft.temp_max).replace('.', ',')} °C` : 'sin apuntar'}</strong></div>
        <div className="circ-dato"><span>Últimas plaquetas</span><strong>{plaquetas ? `${plaquetas.valor} (${fmtDate(plaquetas.fecha)})` : 'sin datos'}</strong></div>
        <div className="muted small">La cifra a partir de la cual hay que bajar la intensidad la da oncología.</div>
        <label className="circ-dato" style={{ marginTop: '.5rem' }}><span>Pulso en reposo, tras 5 min sentado</span>
          <input type="number" inputMode="numeric" min={40} max={220} placeholder="Opcional" value={c.reposo ?? ''} onChange={(e) => upd({ reposo: e.target.value === '' ? null : Number(e.target.value) })} />
        </label>
        <div className="circ-dos">
          <button type="button" className={'ej-sino ancho' + (c.antes?.nada ? ' on' : '')} aria-pressed={!!c.antes?.nada} onClick={() => tocarAntes('nada')}>{c.antes?.nada ? '✓ ' : ''}Nada de esto, está bien</button>
          {ANTES.map((a) => (
            <button key={a.key} type="button" className={'ej-sino' + (c.antes?.[a.key] ? (a.nivel > 1 ? ' mal' : ' ojo') : '')} aria-pressed={!!c.antes?.[a.key]} onClick={() => tocarAntes(a.key)}>{c.antes?.[a.key] ? '✓ ' : ''}{a.label}</button>
          ))}
        </div>
        <div className={'circ-sem ' + sem.nivel} role="status"><strong>{sem.titulo}</strong><span>{sem.texto}</span></div>
      </section>

      {/* 0.58.0 · Los pasos se ven siempre; hasta revisar cómo está (o si hoy no se entrena) no se pueden marcar. */}
      {!puede && (
        <section className="card circ-previa">
          <h2 className="circ-h">2. {c.tipo === 'aire' ? 'Uno de fuerza, uno de corazón' : `El circuito · ${PASOS_SANDWICH.length} pasos`}</h2>
          <div className="notice">🔒 {sem.nivel === 'no' ? 'Hoy no se entrena: los pasos son solo para verlos.' : 'Para poder marcarlos, contestad antes «¿Cómo está ahora?».'}</div>
          {c.tipo === 'sandwich' ? PASOS_SANDWICH.map((p, i) => (
            <div key={i} className={'circ-paso ' + p.tipo + (c.pasos?.[i] ? ' hecho' : '')}>
              <div className="circ-paso-cab">
                <span className="ej-num">{c.pasos?.[i] ? '✓' : i + 1}</span>
                <div className="circ-paso-txt"><strong>{p.titulo}{p.ejemplo ? ` · p. ej. ${p.ejemplo.toLowerCase()}` : ''}</strong><span>{p.texto}</span></div>
              </div>
            </div>
          )) : (
            <>
              <strong className="small">Fuerza</strong>
              <ul>{FUERZA_AIRE.map((e) => <li key={e.key}>{c.aire?.[e.key] ? '✓ ' : ''}{e.label}</li>)}</ul>
              <strong className="small">Saltos{saltos ? '' : ' · bloqueados hasta el visto bueno de la fisio'}</strong>
              <ul>{SALTOS_AIRE.map((e) => <li key={e.key}>{c.aire?.[e.key] ? '✓ ' : ''}{e.label}</li>)}</ul>
            </>
          )}
        </section>
      )}

      {puede && c.tipo === 'sandwich' && (
        <section className="card">
          <h2 className="circ-h">2. El circuito · {hechos} de {PASOS_SANDWICH.length}</h2>
          {PASOS_SANDWICH.map((p, i) => {
            const v = c.pasos?.[i]
            const toca = i === actual && !noBaja && !alarma
            return (
              <div key={i} className={'circ-paso ' + p.tipo + (v ? ' hecho' : toca ? ' toca' : '')}>
                <div className="circ-paso-cab">
                  <span className="ej-num">{v ? '✓' : i + 1}</span>
                  <div className="circ-paso-txt">
                    <strong>{p.tipo === 'maquina' && v ? (c.nombres?.[i] ?? p.ejemplo) : p.titulo}</strong>
                    {v ? <span>{v === 'abd' ? '3 min de abdominales en su lugar' : typeof v === 'number' ? `${v} min${c.recupera?.[i] != null ? ` · pulso: ${RECUPERA[c.recupera[i]].toLowerCase()}` : ''}` : 'hecho'}</span>
                      : toca && <span>{suave && p.tipo === 'bici' ? 'Hoy, 5 minutos suaves.' : p.texto}</span>}
                  </div>
                  {v && <button type="button" className="btn sm ghost" onClick={() => quitar(i)}>Quitar</button>}
                </div>
                {toca && p.tipo === 'maquina' && (
                  <>
                    <input type="text" aria-label={`Qué máquina es la ${p.titulo}`} value={c.nombres?.[i] ?? p.ejemplo ?? ''} onChange={(e) => upd({ nombres: { ...(c.nombres ?? {}), [i]: e.target.value } })} />
                    <button type="button" className="btn block" onClick={() => hacer(i, true)}>Hecho, siguiente</button>
                  </>
                )}
                {toca && p.tipo === 'core' && <button type="button" className="btn block" onClick={() => hacer(i, true)}>Hecho, siguiente</button>}
                {toca && p.tipo === 'bici' && (
                  <div className="circ-dos">
                    {i !== 0 && !suave && <button type="button" className="btn" onClick={() => hacer(i, 3)}>3 min, fuerte</button>}
                    <button type="button" className={'btn' + (i === 0 || suave ? ' ancho' : '')} onClick={() => hacer(i, 5)}>{i === 0 || suave ? '5 min hechos' : '5 min, suave'}</button>
                    <button type="button" className="btn secondary ancho" onClick={() => hacer(i, 'abd')}>Bici ocupada: 3 min de abdominales</button>
                  </div>
                )}
                {i === ultimaBici && c.recupera?.[i] == null && (
                  <div className="circ-pausa">
                    <div className="row between"><strong>Pausa del pulso</strong><span className="circ-crono">{mmss(seg)}</span></div>
                    <div className="circ-barra"><div style={{ width: `${(seg / PAUSA_MAX_S) * 100}%` }} className={seg > 90 ? 'tarde' : ''} /></div>
                    <button type="button" className="btn secondary block" onClick={() => setPausa(pausa ? null : Date.now())}>{pausa ? 'Poner a cero' : 'Empezar a contar'}</button>
                    <div className="small">¿En cuánto ha bajado de 120?{c.reposo ? ` En reposo tenía ${c.reposo}.` : ''}</div>
                    <div className="circ-dos">
                      {RECUPERA.map((t, k) => <button key={t} type="button" className="ej-sino" onClick={() => { upd({ recupera: { ...(c.recupera ?? {}), [i]: k } }); setPausa(null) }}>{t}</button>)}
                    </div>
                    <div className="muted small">Sin reloj: contad los latidos 15 segundos y multiplicad por 4. Si no se puede medir, seguid con el paso siguiente cuando haya recuperado el aliento.</div>
                  </div>
                )}
              </div>
            )
          })}
          {noBaja && <div className="circ-sem no" role="alert"><strong>Terminad la sesión</strong><span>El pulso no ha bajado de 120 tras 2 minutos. Descansar, guardarlo y comentarlo con el equipo.</span></div>}
        </section>
      )}

      {puede && c.tipo === 'aire' && (
        <section className="card">
          <h2 className="circ-h">2. Uno de fuerza, uno de corazón</h2>
          <p className="muted small">Y vuelta a empezar. Él elige el orden. Tocad lo que haya hecho; las repeticiones las marca la entrenadora.</p>
          <div className="circ-lista">
            {FUERZA_AIRE.map((e) => <button key={e.key} type="button" className={'ej-sino' + (c.aire?.[e.key] ? ' on' : '')} aria-pressed={!!c.aire?.[e.key]} onClick={() => upd({ aire: { ...(c.aire ?? {}), [e.key]: !c.aire?.[e.key] } })}>{c.aire?.[e.key] ? '✓ ' : ''}{e.label}</button>)}
          </div>
          <h3>Saltos</h3>
          {!saltos ? (
            <>
              <div className="notice">🔒 <strong>Bloqueados</strong> hasta que la fisio dé el visto bueno y el equipo diga a partir de qué cifra de plaquetas puede saltar. Mientras tanto, para subir el pulso: caminar deprisa o bici, si la fisio está de acuerdo.</div>
              {quien == null ? <button type="button" className="btn secondary block" onClick={() => setQuien('')}>Ya hay visto bueno: apuntarlo</button> : (
                <>
                  <label className="field"><span>¿Quién lo ha dicho y con qué límites?</span><input type="text" value={quien} placeholder="Ej.: la fisio, con plaquetas por encima de…" onChange={(e) => setQuien(e.target.value)} /></label>
                  <button type="button" className="btn block" disabled={quien.trim().length < 4} onClick={() => { setExtra({ saltos_ok: { quien: quien.trim(), fecha: date } }); setQuien(null) }}>Guardar el visto bueno</button>
                </>
              )}
            </>
          ) : (
            <>
              <div className="muted small">Visto bueno del {fmtDate(saltos.fecha)}: {saltos.quien}</div>
              {suave ? <div className="notice">Hoy es sesión suave: sin saltos.</div> : (
                <div className="circ-lista">
                  {SALTOS_AIRE.map((e) => <button key={e.key} type="button" className={'ej-sino' + (c.aire?.[e.key] ? ' on' : '')} aria-pressed={!!c.aire?.[e.key]} onClick={() => upd({ aire: { ...(c.aire ?? {}), [e.key]: !c.aire?.[e.key] } })}>{c.aire?.[e.key] ? '✓ ' : ''}{e.label}</button>)}
                </div>
              )}
              <button type="button" className="btn sm ghost" style={{ marginTop: '.5rem' }} onClick={async () => { if (await confirmar('¿Volver a bloquear los saltos?', { aceptar: 'Bloquear' })) setExtra({ saltos_ok: { quien: '', fecha: date, bloqueado: true } }) }}>Volver a bloquear</button>
            </>
          )}
        </section>
      )}

      {(hechos > 0 || alarma) && (
        <section className="card">
          <h2 className="circ-h">3. Al terminar</h2>
          <strong className="small">¿Cuánto le ha costado? Que lo diga él.</strong>
          <div className="ej-caras">
            {EFFORT_FACES.map((f) => (
              <button key={f.value} type="button" className={'ej-cara' + (draft.extra?.effort === f.value ? ' on' : '')} aria-pressed={draft.extra?.effort === f.value} onClick={() => setExtra({ effort: draft.extra?.effort === f.value ? null : f.value })}>
                <span className="f" aria-hidden="true">{f.face}</span><span className="n">{f.value}</span><span className="l">{f.label}</span>
              </button>
            ))}
          </div>
          <strong className="small" style={{ display: 'block', margin: '.8rem 0 .3rem' }}>¿Ha notado algo durante la sesión?</strong>
          <div className="circ-dos">
            <button type="button" className={'ej-sino ancho' + (c.despues?.nada ? ' on' : '')} aria-pressed={!!c.despues?.nada} onClick={() => upd({ despues: c.despues?.nada ? {} : { nada: true } })}>{c.despues?.nada ? '✓ ' : ''}Nada</button>
            {DESPUES.map((d) => <button key={d.key} type="button" className={'ej-sino' + (c.despues?.[d.key] ? (d.alarma ? ' mal' : ' ojo') : '')} aria-pressed={!!c.despues?.[d.key]} onClick={() => { const x = { ...(c.despues ?? {}) }; delete x.nada; if (x[d.key]) delete x[d.key]; else x[d.key] = true; upd({ despues: x }) }}>{c.despues?.[d.key] ? '✓ ' : ''}{d.label}</button>)}
          </div>
          {alarma && <div className="circ-sem no" role="alert"><strong>Parar y avisar al equipo</strong><span>Queda en rojo en Signos y síntomas.</span></div>}
        </section>
      )}

      <div className="ej-pie">
        {hechos > 0 && <button type="button" className="btn block" disabled={guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar la sesión'}</button>}
        {!hechos && !noHoy && <button type="button" className="btn block ej-no" onClick={() => setNoHoy(true)}>Hoy no se hace · decir motivo</button>}
      </div>
      {!hechos && noHoy && <div className="ej-motivos">{motivos.map((m) => <button key={m} type="button" className="ej-motivo" onClick={() => noSeHace(m)}>{m}</button>)}</div>}
      {hechos > 0 && <p className="muted small" style={{ textAlign: 'center' }}>Al guardar, pasa también a Fuerza y Aeróbico. Allí se pueden añadir las series y los kilos.</p>}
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
