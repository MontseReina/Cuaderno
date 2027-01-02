import { useState } from 'react'
import { Link } from 'react-router-dom'
import { currentPatientId, save, useRows } from '../store'
import { nowLocalInput } from '../domain/dates'
import { pesoDelParte } from '../domain/parte'
import { NOTA_PARTIDA, PESO_PERDIDA_MAX_PCT, pesoDePartida } from '../domain/pesoControl'
import { conSueros, mlConSigno, NOTA_SUEROS } from '../domain/liquidos'
import { knownUsers } from '../domain/users'
import { emptyLog } from '../store/useDailyDraft'
import type { DailyLog, WeightEntry, WeightSource } from '../store/types'

const es = (n: number, dec = 2) => String(Math.round(n * 10 ** dec) / 10 ** dec).replace('.', ',')
const diaMes = (d: string) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`
const BASCULAS: { value: WeightSource; label: string }[] = [
  { value: 'casa', label: 'Casa' }, { value: 'hospital', label: 'Hospital' }, { value: 'inbody', label: 'InBody' },
]
const BASCULA_TXT: Record<string, string> = { casa: 'Casa', hospital: 'Hospital', inbody: 'InBody' }
const num = (s: string) => Number(s.replace(',', '.'))
const soloNum = (s: string) => s.replace(/[^\d.,]/g, '')

/** 0.62.x · El peso, lo primero de «Hoy».
 *  0.65.0 · Tarjeta pequeña y desplegable (pedido de Montserrate, 02/01/2027):
 *  - Plegada: peso de la báscula, quién lo apuntó y a qué hora, y el «peso que cuenta».
 *  - Ingresado: lo que la báscula sube por los sueros se aparta como líquido (src/domain/liquidos.ts) y el % se
 *    cuenta con el peso real estimado. Se apuntan sueros + perfusión y orina de 24 h (dato de enfermería).
 *  - Desplegada: las últimas pesadas con su etiqueta y un enlace a Nutrición › Peso y altura. */
export default function PesoHoy({ today, enHospital }: { today: string; enHospital: boolean }) {
  const logs = useRows('daily_logs')
  const weights = useRows('weights')
  const w = pesoDelParte(today, { logs, weights })
  const ing = w.ingreso ?? null
  const ingresado = !!ing
  const partida = pesoDePartida(weights, today)
  const [abierta, setAbierta] = useState(false)
  const [editando, setEditando] = useState(false)
  const [kg, setKg] = useState('')
  const [src, setSrc] = useState<WeightSource>(enHospital ? 'hospital' : 'casa')
  const [sueros, setSueros] = useState<boolean | null>(null)
  const [esPartida, setEsPartida] = useState(false)
  const logHoy = logs.find((l) => l.date === today && !l.deleted_at)
  const [ivMl, setIvMl] = useState('')
  const [orMl, setOrMl] = useState('')
  const [fuente, setFuente] = useState<'enfermeria' | 'familia'>('enfermeria')
  const [liqAbierto, setLiqAbierto] = useState(false)
  const nombres = new Map(knownUsers().map((u) => [u.id, u.name]))

  const suerosEf = sueros ?? ingresado
  const valido = kg !== '' && num(kg) >= 5 && num(kg) <= 150
  const guardarPeso = async () => {
    const notas = [esPartida ? NOTA_PARTIDA : '', suerosEf ? NOTA_SUEROS : ''].filter(Boolean).join(' · ')
    await save('weights', { at: nowLocalInput(), kg: Math.round(num(kg) * 100) / 100, source: src, patient_id: currentPatientId(), ...(notas ? { notes: notas } : {}) } as WeightEntry)
    setKg(''); setEditando(false); setEsPartida(false); setSueros(null)
  }

  const ivHoy = logHoy?.extra?.iv_ml ?? null
  const orHoy = logHoy?.urine_ml ?? null
  const faltaLiqHoy = ingresado && ing!.inicio < today && (ivHoy == null || orHoy == null)
  const liqValido = ivMl !== '' && orMl !== '' && num(ivMl) >= 0 && num(ivMl) <= 10000 && num(orMl) >= 0 && num(orMl) <= 10000
  const guardarLiq = async () => {
    const base: DailyLog = logHoy ?? ({ ...emptyLog(today), patient_id: currentPatientId() } as DailyLog)
    await save('daily_logs', { ...base, urine_ml: Math.round(num(orMl)), extra: { ...(base.extra ?? {}), iv_ml: Math.round(num(ivMl)), liq_src: fuente } } as DailyLog)
    setIvMl(''); setOrMl(''); setLiqAbierto(false)
  }
  const abrirLiq = () => { setIvMl(ivHoy != null ? String(ivHoy) : ''); setOrMl(orHoy != null ? String(orHoy) : ''); setFuente(logHoy?.extra?.liq_src ?? 'enfermeria'); setLiqAbierto(true) }

  // Pesadas (de la tabla de pesos), una por día, la última apuntada; las 5 más recientes.
  const lista = [...new Map(weights.filter((x) => !x.deleted_at && x.at.slice(0, 10) <= today).sort((a, b) => a.at.localeCompare(b.at)).map((x) => [x.at.slice(0, 10), x])).values()].slice(-5).reverse()
  const ultima = lista[0]
  const quien = (x?: WeightEntry) => x ? `${nombres.get(x.updated_by || x.created_by) ?? 'alguien'} a las ${x.at.slice(11, 16)}` : ''

  const r = w.ref
  const liq = ing?.liquidoKg ?? null
  const real = ing?.real ?? null
  const color = r?.color ?? 'naranja'

  const formPeso = (
    <div className="pz-form">
      <div className="pz-fila">
        <input type="text" inputMode="decimal" placeholder="kg" aria-label="Peso de hoy en kilos" value={kg} onChange={(e) => setKg(soloNum(e.target.value))} />
        <div className="pz-botones" role="group" aria-label="Báscula">
          {BASCULAS.map((b) => <button key={b.value} type="button" className={'btn sm ' + (src === b.value ? '' : 'ghost')} onClick={() => setSrc(b.value)}>{b.label}</button>)}
        </div>
      </div>
      <div className="pz-pregunta">
        <span>¿Lleva sueros o perfusión ahora?</span>
        <div className="pz-botones" role="group" aria-label="¿Lleva sueros o perfusión?">
          <button type="button" className={'btn sm ' + (suerosEf ? '' : 'ghost')} onClick={() => setSueros(true)}>Sí</button>
          <button type="button" className={'btn sm ' + (!suerosEf ? '' : 'ghost')} onClick={() => setSueros(false)}>No</button>
        </div>
      </div>
      <label className="pz-check"><input type="checkbox" checked={esPartida} onChange={(e) => setEsPartida(e.target.checked)} /><span>Es el nuevo <strong>peso de partida</strong> (el 5 % se cuenta desde aquí)</span></label>
      <div className="pz-fila">
        <button className="btn" disabled={!valido} onClick={guardarPeso}>Guardar peso</button>
        {w.delDia && <button type="button" className="btn sm ghost" onClick={() => setEditando(false)}>Cancelar</button>}
      </div>
    </div>
  )

  const formLiq = (
    <div className="pz-form">
      <div className="pz-liq-campos">
        <label htmlFor="pz-iv">Sueros + perfusión, 24 h (ml)</label>
        <input id="pz-iv" type="text" inputMode="numeric" placeholder="ml" value={ivMl} onChange={(e) => setIvMl(soloNum(e.target.value))} />
        <label htmlFor="pz-or">Orina, 24 h (ml)</label>
        <input id="pz-or" type="text" inputMode="numeric" placeholder="ml" value={orMl} onChange={(e) => setOrMl(soloNum(e.target.value))} />
      </div>
      <div className="pz-pregunta">
        <span>Dato de</span>
        <div className="pz-botones" role="group" aria-label="De dónde sale el dato">
          <button type="button" className={'btn sm ' + (fuente === 'enfermeria' ? '' : 'ghost')} onClick={() => setFuente('enfermeria')}>Enfermería</button>
          <button type="button" className={'btn sm ' + (fuente === 'familia' ? '' : 'ghost')} onClick={() => setFuente('familia')}>Medido por nosotros</button>
        </div>
      </div>
      <div className="pz-fila">
        <button className="btn" disabled={!liqValido} onClick={guardarLiq}>Guardar líquidos</button>
        <button type="button" className="btn sm ghost" onClick={() => setLiqAbierto(false)}>Cancelar</button>
      </div>
      <div className="small muted">Pedirlo a enfermería cada mañana a la misma hora: «balance de líquidos de las últimas 24 h, entradas y diuresis». Lo que bebe ya sale de Hidratación.</div>
    </div>
  )

  return (
    <section className={'card pz pz-' + color} aria-label="Peso">
      <div className="pz-cab">
        <span className="pz-tit">⚖️ Peso</span>
        <strong className="pz-kg">{w.kg != null ? `${es(w.kg)} kg` : '—'}</strong>
        <span className="pz-cuando">{w.kg != null ? `${w.delDia ? 'hoy' : diaMes(w.fecha!)}${w.bascula ? ' · ' + w.bascula.toLowerCase().replace(/^báscula (del |de la |de )?/, '') : ''}` : ''}</span>
        <button type="button" className="pz-flecha" aria-expanded={abierta} aria-label={abierta ? 'Recoger el peso' : 'Ver el peso y las pesadas'} onClick={() => setAbierta(!abierta)}>{abierta ? '▲' : '▼'}</button>
      </div>

      {r && (
        <div className="pz-chips">
          {liq != null && liq > 0 && <span className="pz-chip pz-chip-agua">💧 +{es(liq)} kg de sueros · no cuenta</span>}
          <span className={'pz-chip ' + (r.difKg < 0 ? 'pz-chip-pierde' : 'pz-chip-gana')}>{real != null && liq ? `Cuenta ${es(real)} kg · ` : ''}{r.difKg < 0 ? `−${es(-r.pct, 1)} %` : r.difKg > 0 ? `+${es(r.pct, 1)} %` : '0 %'} desde la partida</span>
          {faltaLiqHoy && <button type="button" className="pz-chip pz-chip-falta" onClick={() => { setAbierta(true); abrirLiq() }}>💧 Faltan sueros y orina de hoy</button>}
        </div>
      )}
      {ultima && <div className="pz-quien">Apuntado por {quien(ultima)}{ultima.at.slice(0, 10) !== today ? ` (${diaMes(ultima.at.slice(0, 10))})` : ''}</div>}
      {r && r.margenKg <= 0 && <div className="peso-hoy-alerta">🚨 Ha llegado al límite del {PESO_PERDIDA_MAX_PCT} %: avisar hoy al equipo</div>}

      {!w.delDia && <div className="peso-hoy-falta"><strong>✏️ Falta el peso de hoy</strong>{formPeso}</div>}

      {abierta && (
        <div className="pz-cuerpo">
          {r && (
            <div className="pz-caja pz-caja-cuenta">
              <div className="pz-caja-tit">Peso que cuenta</div>
              <div><strong className="pz-grande">{es(real ?? w.kg!)} kg</strong> <span className={'pz-dif ' + (r.difKg < 0 ? 'pz-pierde' : 'pz-gana')}>{r.difKg < 0 ? '−' : r.difKg > 0 ? '+' : '±'}{es(Math.abs(r.difKg))} kg · {r.difKg < 0 ? '−' : r.difKg > 0 ? '+' : '±'}{es(Math.abs(r.pct), 1)} %</span></div>
              <div className="small">Frente a la partida del {diaMes(partida.fecha)} ({es(r.refKg)} kg). Quedan {es(Math.max(r.margenKg, 0))} kg hasta el límite del {PESO_PERDIDA_MAX_PCT} % ({es(r.limiteKg)} kg).</div>
            </div>
          )}

          {ingresado && (
            <div className="pz-caja pz-caja-agua">
              <div className="pz-caja-tit">💧 Ingreso desde el {diaMes(ing!.inicio)}</div>
              {ing!.pesoIngreso && <div className="small">Peso al ingresar, antes de los sueros: <strong>{es(ing!.pesoIngreso.kg)} kg</strong> ({diaMes(ing!.pesoIngreso.fecha)}).</div>}
              {real != null && ing!.bascula && liq != null && (
                <div className="small">Báscula {es(ing!.bascula.kg)} = <strong>{es(real)} kg de peso real</strong> {liq >= 0 ? '+' : '−'} {es(Math.abs(liq))} kg de líquido{ing!.metodo === 'balance' ? ', según el balance.' : '. Falta el balance de algún día para confirmarlo.'}</div>
              )}
              {ing!.acumulado != null && <div className="small">Balance desde el ingreso: <strong>{mlConSigno(ing!.acumulado)}</strong> (1 ml ≈ 1 g; aproximado: no cuenta sudor ni aliento).</div>}
              {ing!.dias.length > 0 && (
                <div className="pz-dias">
                  {ing!.dias.slice(-4).map((d) => (
                    <div key={d.d} className="pz-dia">
                      <strong>{diaMes(d.d)}</strong>
                      <span>entra {d.sueros != null ? `${d.sueros} + ${d.bebido ?? 0}` : '—'} · sale {d.orina ?? '—'}</span>
                      <span>{d.balance != null ? mlConSigno(d.balance) : 'sin datos'}</span>
                    </div>
                  ))}
                </div>
              )}
              {ing!.inicio < today && (liqAbierto ? formLiq : (
                <button type="button" className="btn sm" onClick={abrirLiq}>{ivHoy != null && orHoy != null ? '✏️ Cambiar sueros y orina de hoy' : '💧 Apuntar sueros y orina de 24 h'}</button>
              ))}
            </div>
          )}

          <div>
            <div className="pz-caja-tit">Pesadas</div>
            {lista.map((x) => {
              const d = x.at.slice(0, 10)
              const tags = [
                (x.notes ?? '').toLowerCase().startsWith(NOTA_PARTIDA.toLowerCase()) ? 'partida' : '',
                ing && d === ing.inicio ? 'al ingreso · peso real' : '',
                conSueros(x.notes) ? 'con sueros' : '',
              ].filter(Boolean)
              return (
                <div key={x.id} className="pz-pesada">
                  <strong>{diaMes(d)}</strong>
                  <strong>{es(x.kg)}</strong>
                  <span className="pz-pesada-info">{BASCULA_TXT[x.source] ?? x.source} · {quien(x)}{tags.length ? <> · <em>{tags.join(' · ')}</em></> : null}</span>
                </div>
              )
            })}
            <Link to="/nutricion" className="small">Ver todas en Nutrición › Peso y altura</Link>
          </div>

          {w.delDia && (editando ? formPeso : <div><button type="button" className="btn sm ghost" onClick={() => setEditando(true)}>✏️ Cambiar el peso de hoy</button></div>)}
        </div>
      )}
    </section>
  )
}
