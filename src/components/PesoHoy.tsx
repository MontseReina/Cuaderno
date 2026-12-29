import { useState } from 'react'
import { currentPatientId, save, useRows } from '../store'
import { nowLocalInput } from '../domain/dates'
import { pesoDelParte } from '../domain/parte'
import { NOTA_PARTIDA, PESO_PERDIDA_MAX_PCT, pesoDePartida } from '../domain/pesoControl'
import type { WeightEntry, WeightSource } from '../store/types'

const es = (n: number, dec = 2) => String(Math.round(n * 10 ** dec) / 10 ** dec).replace('.', ',')
const diaMes = (d: string) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`
const BASCULAS: { value: WeightSource; label: string }[] = [
  { value: 'casa', label: 'Casa' }, { value: 'hospital', label: 'Hospital' }, { value: 'inbody', label: 'InBody' },
]

/** 0.62.0 · El peso, lo primero de «Hoy» (pedido de Montserrate, 29/12/2026, por el cambio de dieta).
 *  0.62.2 · Solo lo imprescindible (tras ver la 0.62.1 dijo que seguía sin ser visual y con información repetida):
 *  peso de hoy, cuánto ha perdido desde el peso de partida, y un indicador de partida → límite del 5 %.
 *  Fuera: últimas pesadas, diferencia con la pesada anterior y la marca del 2 %. El peso de partida se fija
 *  marcando la casilla al apuntar una pesada. */
export default function PesoHoy({ today, enHospital }: { today: string; enHospital: boolean }) {
  const logs = useRows('daily_logs')
  const weights = useRows('weights')
  const w = pesoDelParte(today, { logs, weights })
  const partida = pesoDePartida(weights, today)
  const [kg, setKg] = useState('')
  const [src, setSrc] = useState<WeightSource>(enHospital ? 'hospital' : 'casa')
  const [esPartida, setEsPartida] = useState(false)
  const [abierto, setAbierto] = useState(false)
  const num = Number(kg.replace(',', '.'))
  const valido = kg !== '' && num >= 5 && num <= 150
  const guardar = async () => {
    await save('weights', { at: nowLocalInput(), kg: Math.round(num * 100) / 100, source: src, patient_id: currentPatientId(), ...(esPartida ? { notes: NOTA_PARTIDA } : {}) } as WeightEntry)
    setKg(''); setAbierto(false); setEsPartida(false)
  }
  const r = w.ref
  const color = r?.color ?? 'naranja'
  const form = (
    <div className="peso-hoy-form">
      <input type="text" inputMode="decimal" placeholder="kg" aria-label="Peso de hoy en kilos" value={kg} onChange={(e) => setKg(e.target.value.replace(/[^\d.,]/g, ''))} />
      <div className="peso-hoy-basculas" role="group" aria-label="Báscula">
        {BASCULAS.map((b) => <button key={b.value} type="button" className={'btn sm ' + (src === b.value ? '' : 'ghost')} onClick={() => setSrc(b.value)}>{b.label}</button>)}
      </div>
      <button className="btn" disabled={!valido} onClick={guardar}>Guardar peso</button>
      <label className="peso-hoy-partida"><input type="checkbox" checked={esPartida} onChange={(e) => setEsPartida(e.target.checked)} /><span>Es el nuevo <strong>peso de partida</strong> (el 5 % se cuenta desde aquí)</span></label>
    </div>
  )
  return (
    <section className={'card peso-hoy parte-' + color} aria-label="Peso">
      <div className="peso-hoy-arriba">
        <div>
          <div className="parte-peso-tit">⚖️ Peso{w.kg != null && !w.delDia ? ` · ${diaMes(w.fecha!)}` : w.delDia ? ' · hoy' : ''}</div>
          <div className="peso-hoy-kg">{w.kg != null ? <>{es(w.kg)}<span> kg</span></> : '—'}</div>
        </div>
        {r && (
          <div className={'peso-hoy-sello parte-' + r.color}>
            <span aria-hidden="true">{r.difKg < 0 ? '📉' : r.difKg > 0 ? '📈' : '✅'}</span>
            <strong>{r.difKg < 0 ? `−${es(-r.pct, 1)} %` : r.difKg > 0 ? `+${es(r.pct, 1)} %` : '0 %'}</strong>
            <small>{r.difKg < 0 ? `ha perdido ${es(-r.difKg)} kg` : r.difKg > 0 ? `ha ganado ${es(r.difKg)} kg` : 'no ha perdido'}</small>
          </div>
        )}
      </div>

      {r && (
        <>
          <div className="peso-hoy-regla" role="img" aria-label={`Ha gastado el ${r.gastadoPct} % del margen entre el peso de partida y el límite`}>
            <div className="peso-hoy-degradado" />
            <b className="peso-hoy-punto" style={{ left: `${Math.min(Math.max(r.gastadoPct, 2), 98)}%` }} />
          </div>
          <div className="peso-hoy-extremos">
            <div><small>🟢 Partida · {diaMes(partida.fecha)}</small><strong>{es(r.refKg)} kg</strong></div>
            <div><small>🔴 Límite −{PESO_PERDIDA_MAX_PCT} %</small><strong>{es(r.limiteKg)} kg</strong></div>
          </div>
          {r.margenKg <= 0 && <div className="peso-hoy-alerta">🚨 Ha llegado al límite del {PESO_PERDIDA_MAX_PCT} %: avisar hoy al equipo</div>}
        </>
      )}

      {!w.delDia ? (
        <div className="peso-hoy-falta"><strong>✏️ Falta el peso de hoy</strong>{form}</div>
      ) : abierto ? form : (
        <div><button type="button" className="btn sm ghost" onClick={() => setAbierto(true)}>✏️ Cambiar el peso de hoy</button></div>
      )}
    </section>
  )
}
