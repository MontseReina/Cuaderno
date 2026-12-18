import { useState } from 'react'
import type { DailyLog } from '../store/types'
import { copiaDeAyer } from '../domain/igualQueAyer'

type Extra = NonNullable<DailyLog['extra']>
interface Props {
  ayer: DailyLog | undefined
  draft: DailyLog
  cuidados: string[]
  sintomas: string[]
  set: <K extends keyof DailyLog>(k: K, v: DailyLog[K]) => void
  setExtra: (patch: Partial<Extra>) => void
}

const igual = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const ahora = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }

/** Botón «Igual que ayer» (0.54.0): deja marcado lo habitual del día anterior y después se cambia lo que sea distinto. */
export function IgualQueAyer({ ayer, draft, cuidados, sintomas, set, setExtra }: Props) {
  // Lo que había antes y lo que se puso, para poder deshacer sin borrar lo que se haya cambiado después.
  const [copia, setCopia] = useState<{ antes: DailyLog; campos: Partial<DailyLog>; extra: Partial<Extra> } | null>(null)
  const marca = draft.extra?.igual_que_ayer
  const c = copiaDeAyer(ayer, draft, cuidados, sintomas)
  if (!ayer || (!marca && c.n === 0)) return null

  const copiar = () => {
    setCopia({ antes: draft, campos: c.campos, extra: c.extra })
    for (const [k, v] of Object.entries(c.campos)) set(k as keyof DailyLog, v as never)
    setExtra({ ...c.extra, igual_que_ayer: { from: ayer.date, at: ahora() } })
  }
  const deshacer = () => {
    if (!copia) return
    for (const [k, v] of Object.entries(copia.campos)) {
      const key = k as keyof DailyLog
      if (igual(draft[key], v)) set(key, (copia.antes[key] ?? null) as never)
    }
    const atras: Record<string, unknown> = { igual_que_ayer: null }
    for (const [k, v] of Object.entries(copia.extra)) {
      const key = k as keyof Extra
      if (igual(draft.extra?.[key], v)) atras[k] = copia.antes.extra?.[key] ?? null
    }
    setExtra(atras as Partial<Extra>)
    setCopia(null)
  }

  return (
    <section className="card igual-ayer" aria-label="Igual que ayer">
      {marca ? (
        <div className="row between">
          <div><strong>✓ Marcado igual que ayer</strong> <span className="muted small">a las {marca.at}</span></div>
          {copia && <button type="button" className="btn sm ghost" onClick={deshacer}>Deshacer</button>}
        </div>
      ) : (
        <button type="button" className="btn igual-ayer-btn" onClick={copiar}>📋 Igual que ayer</button>
      )}
      <div className="small">{marca ? 'Cambia abajo lo que hoy haya sido distinto. Se puede modificar hasta las 00:00.' : 'Deja marcado lo habitual de ayer. Después cambias lo que hoy sea distinto.'}</div>
      <div className="muted small">Esto se apunta cada día: temperatura y constantes, micciones, heces, tripa, náuseas, vómitos y fiebre, y las revisiones de la boca y del catéter.</div>
      {c.revisar.length > 0 && <div className="notice">Ayer también había: <strong>{c.revisar.join(' · ')}</strong>. No se copia: míralo hoy y márcalo si sigue.</div>}
    </section>
  )
}
