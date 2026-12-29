import { useState } from 'react'
import { Link } from 'react-router-dom'
import { currentPatientId, save, useRows } from '../store'
import { nowLocalInput } from '../domain/dates'
import { pesoDelParte } from '../domain/parte'
import { PESO_AVISO_PCT, PESO_PERDIDA_MAX_PCT, PESO_REF } from '../domain/pesoControl'
import type { WeightEntry, WeightSource } from '../store/types'

const es = (n: number, dec = 2) => String(Math.round(n * 10 ** dec) / 10 ** dec).replace('.', ',')
const signo = (n: number, dec = 2) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${es(Math.abs(n), dec)}`
const diaMes = (d: string) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`
const BASCULAS: { value: WeightSource; label: string }[] = [
  { value: 'casa', label: 'Casa' }, { value: 'hospital', label: 'Hospital' }, { value: 'inbody', label: 'InBody' },
]

/** 0.62.0 · El peso, lo primero de «Hoy» (pedido de Montserrate, 29/12/2026, por el cambio de dieta): peso de hoy
 *  (o la última pesada), cuánto ha perdido frente a la referencia de 23,8 kg, cuánto queda hasta el límite del 5 %
 *  y un hueco para apuntar el peso del día sin salir de la pantalla. */
export default function PesoHoy({ today, enHospital }: { today: string; enHospital: boolean }) {
  const logs = useRows('daily_logs')
  const weights = useRows('weights')
  const w = pesoDelParte(today, { logs, weights })
  const [kg, setKg] = useState('')
  const [src, setSrc] = useState<WeightSource>(enHospital ? 'hospital' : 'casa')
  const [abierto, setAbierto] = useState(false)
  const num = Number(kg.replace(',', '.'))
  const valido = kg !== '' && num >= 5 && num <= 150
  const guardar = async () => {
    await save('weights', { at: nowLocalInput(), kg: Math.round(num * 100) / 100, source: src, patient_id: currentPatientId() } as WeightEntry)
    setKg(''); setAbierto(false)
  }
  const r = w.ref
  const color = !w.delDia && (!r || r.color === 'verde') ? 'naranja' : r?.color ?? 'naranja'
  const form = (
    <div className="peso-hoy-form">
      <input type="text" inputMode="decimal" placeholder="kg" aria-label="Peso de hoy en kilos" value={kg} onChange={(e) => setKg(e.target.value.replace(/[^\d.,]/g, ''))} />
      <div className="peso-hoy-basculas" role="group" aria-label="Báscula">
        {BASCULAS.map((b) => <button key={b.value} type="button" className={'btn sm ' + (src === b.value ? '' : 'ghost')} onClick={() => setSrc(b.value)}>{b.label}</button>)}
      </div>
      <button className="btn" disabled={!valido} onClick={guardar}>Guardar peso</button>
    </div>
  )
  return (
    <section className={'card peso-hoy parte-' + color} aria-label="Peso">
      <div className="peso-hoy-cab">
        <span className="parte-peso-tit">⚖️ Peso</span>
        <span className="small">{w.kg == null ? '' : w.delDia ? 'pesado hoy' : `última pesada: ${diaMes(w.fecha!)} (hace ${w.dias} ${w.dias === 1 ? 'día' : 'días'})`}</span>
      </div>
      <div className="peso-hoy-kg">{w.kg != null ? <>{es(w.kg)}<span> kg</span></> : '—'}</div>

      {r && (
        <>
          <div className="peso-hoy-dif">
            {r.difKg < 0 ? <>Ha perdido <strong>{es(-r.difKg)} kg ({es(-r.pct, 1)} %)</strong></> : r.difKg > 0 ? <>Ha ganado <strong>{es(r.difKg)} kg ({es(r.pct, 1)} %)</strong></> : <>Se mantiene</>}
            {' '}frente a {es(PESO_REF.kg)} kg
          </div>
          <div className="peso-hoy-barra" role="img" aria-label={`Gastado el ${r.gastadoPct} % del margen hasta el límite del ${PESO_PERDIDA_MAX_PCT} %`}>
            <div className={'peso-hoy-barra-in parte-' + r.color} style={{ width: `${r.gastadoPct}%` }} />
            <i style={{ left: `${(PESO_AVISO_PCT / PESO_PERDIDA_MAX_PCT) * 100}%` }} />
          </div>
          <div className="peso-hoy-escala small"><span>{es(r.refKg)} kg</span><span>−{PESO_AVISO_PCT} %</span><span>límite −{PESO_PERDIDA_MAX_PCT} % · {es(r.limiteKg)} kg</span></div>
          <div className="peso-hoy-margen">
            {r.margenKg > 0
              ? <>Quedan <strong>{es(r.margenKg)} kg</strong> hasta el límite del {PESO_PERDIDA_MAX_PCT} %</>
              : <strong>Límite del {PESO_PERDIDA_MAX_PCT} % alcanzado: avisar hoy al equipo</strong>}
          </div>
        </>
      )}
      {w.dif != null && <div className="small">Desde la pesada anterior ({diaMes(w.antFecha!)}): <strong>{signo(w.dif)} kg</strong>{w.otraBascula ? ' · básculas distintas: la diferencia no es fiable' : ''}</div>}
      {w.ultimas.length > 1 && <div className="muted small">Últimas pesadas: {w.ultimas.map((p) => `${es(p.kg)} (${diaMes(p.d)})`).join(' → ')}</div>}

      {!w.delDia ? (
        <div className="peso-hoy-falta">
          <strong>Falta el peso de hoy.</strong> Se pesa todos los días, a la misma hora y con la misma báscula.
          {form}
        </div>
      ) : abierto ? form : (
        <div className="small"><button type="button" className="btn sm ghost" onClick={() => setAbierto(true)}>Apuntar otra pesada</button> · <Link to="/nutricion">ver todas</Link></div>
      )}
    </section>
  )
}
