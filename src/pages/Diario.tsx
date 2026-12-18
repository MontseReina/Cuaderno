import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { backend, useRows } from '../store'
import { useDailyDraft } from '../store/useDailyDraft'
import type { DailyLog, FeverCause, NauseaDia, OtherSymptom, PhlegmColor, PreventiveMark, VomitEpisode, VomitKind } from '../store/types'
import { addDays, fmtDate, todayStr } from '../domain/dates'
import { cycleContext, dailyTraffic, isMtxPerfusionDay, symptomsForToday, vomitSeverity } from '../domain/cycle'
import { medicationProgress, trafficWindow } from '../domain/medication'
import {
  BRISTOL_HELP, FATIGUE_LABELS, FEVER_CAUSES, MOOD_FACES, MODE_LABELS,
  PREVENTIVE, PHLEGM_COLORS, VOMIT_KINDS, SEVERITY_LABELS, STOOL_COLORS, SYMPTOMS, URINE_COLORS, URINE_LABELS, DRUG_WATCH, DRUG_LABELS,
  LOCATIONS, GAS_KINDS, DIGEST_SIGNS, HUNGER_LEVELS, DISTENSION_LEVELS, distensionASintoma, TOMAS, STOOL_SIGNS, MOUTH_SIGNS, SKIN_SIGNS, NAIL_SIGNS, ABD_ZONES,
  VITAL_SLOTS,
} from '../domain/catalogs'
import { dayNutrition, totalFluids, weekMode } from '../domain/nutrition'
import { DateNav } from '../components/DateNav'
import { Nauseas } from '../components/Nauseas'
import { controlDelDia, faseNausea, nauseaMax, resumenSesion, severidadDesdeEscala } from '../domain/nausea'
import { sesionesTratamiento } from '../domain/fases'
import { bristolRepresentativo } from '../domain/deposiciones'
import { Bristol, Check, Faces, Field, Section, Segmented, Severity, Stepper, TriButton, type TriState } from '../components/ui'
import { IgualQueAyer } from '../components/IgualQueAyer'
import { diaTratamiento } from '../domain/diaTratamiento'

export default function Diario() {
  const params = useParams()
  const date = params.date ?? todayStr()
  const { draft, set, setExtra, logs, toastNode, cerrado } = useDailyDraft(date)
  // Los vómitos se apuntan por episodios (hora y tipo); la gravedad del síntoma se calcula sola.
  const setVomitos = (vomits: VomitEpisode[], noLiquidos: boolean) => {
    const extra = { ...(draft.extra ?? {}), vomits, vomit_no_liquids: noLiquidos }
    setExtra({ vomits, vomit_no_liquids: noLiquidos })
    set('symptoms', { ...draft.symptoms, vomitos: vomitSeverity(extra) })
  }
  const cycles = useRows('cycles')
  const products = useRows('products')
  const intakes = useRows('intakes')
  const diagnoses = useRows('diagnoses')
  const patientVoids = useRows('patients')[0]?.usual_voids ?? null
  const patient = backend.all('patients')[0]
  const protocolStart = useRows('patients')[0]?.protocol_start
  // Náuseas (0.25.0): fase respecto a la quimio, control del día y resumen de la sesión.
  const sesiones = sesionesTratamiento(protocolStart, cycles)
  const faseN = faseNausea(protocolStart, cycles, date, sesiones)
  const controlN = controlDelDia(draft)
  const sesionN = faseN && faseN.fase !== 'vispera' ? sesiones.find((s) => s.date === faseN.sesion) : undefined
  const resumenN = sesionN ? resumenSesion(sesionN, [...logs.filter((l) => l.date !== date), draft], date) : null
  const aDemanda = products.filter((p) => !p.moments?.length && (!p.end_date || p.end_date >= date)).map((p) => p.name)
  const antiemeticos = aDemanda.filter((n) => /ondansetr|zofran|yatrox|nux|arsenic|metoclopr|primperan|domperid|granisetr|aprepit|emend|antiem/i.test(n))
  // Deposiciones (0.28.0): un tipo de Bristol por cada deposición; `bristol` guarda el más alejado del 4.
  const tiposDepos: (number | null)[] = draft.extra?.stools?.map((x) => x.bristol ?? null) ?? (draft.bristol != null ? [draft.bristol] : [])
  const setTipoDepos = (i: number, v: number | null) => {
    const lista = [...tiposDepos]
    while (lista.length <= i) lista.push(null)
    lista[i] = v
    setExtra({ stools: lista.map((b) => ({ bristol: b })) })
    set('bristol', bristolRepresentativo(lista.slice(0, Math.max(1, draft.stools_n ?? 1))))
  }
  const setNumDepos = (n: number | null) => {
    set('stools_n', n)
    set('bristol', n === 0 ? null : bristolRepresentativo(tiposDepos.slice(0, Math.max(1, n ?? 1))))
  }
  const setNausea = (n: NauseaDia) => {
    setExtra({ nausea: n })
    const max = nauseaMax(n)
    if (max != null) set('symptoms', { ...draft.symptoms, nauseas: severidadDesdeEscala(max) })
  }

  const ctx = cycleContext(cycles, date)
  const defs = symptomsForToday(ctx, diagnoses)
  const mode = weekMode(draft, ctx)
  const [listMode, setListMode] = useState<'auto' | 'quimio' | 'nadir'>('auto')
  const shownMode = listMode === 'auto' ? mode : listMode
  // Lista de síntomas por semana: quimio = siempre + ciclo · nadir = siempre + fuera (+ signos de diagnósticos activos)
  const shownDefs = shownMode === mode ? defs : [...SYMPTOMS.filter((s) => s.when === 'siempre' || (shownMode === 'quimio' ? s.when === 'ciclo' : s.when === 'fuera')), ...defs.filter((d) => d.key.startsWith('dx_'))]
  const nut = dayNutrition(draft, mode)
  const med = medicationProgress(products, intakes, cycles, date)
  const byDate = new Map(logs.map((l) => [l.date, l]))
  const prev = [1, 2, 3].map((n) => byDate.get(addDays(date, -n))).filter((l): l is DailyLog => !!l)
  const traffic = dailyTraffic(draft, prev, ctx, defs)
  const hasCatheter = !!patient?.catheter_type
  const preventive = PREVENTIVE.filter((p) => !p.when || p.when === 'siempre' || (p.when === 'nadir' && ctx.nadir) || (p.when === 'cateter' && hasCatheter) || (p.when === 'mtx' && isMtxPerfusionDay(cycles, date)) || (p.when === 'infusion' && trafficWindow(ctx, date) === 'infusion'))
  const groups = useMemo(() => Array.from(new Set(preventive.map((p) => p.group))), [preventive])
  const otros = draft.extra?.other_symptoms ?? []
  const symptomsMarked = Object.values(draft.symptoms).filter((v) => v > 0).length + otros.filter((o) => o.text?.trim()).length
  const gases = draft.extra?.gases ?? {}
  const gasesTotal = GAS_KINDS.reduce((t, k) => t + (gases[k.key] ?? 0), 0)
  const dist = draft.extra?.distension ?? {}
  const distLevel = dist.level ?? (draft.symptoms.distension ? Math.min(3, draft.symptoms.distension) : 0)
  const setDist = (n: number) => { setExtra({ distension: { ...dist, level: n } }); set('symptoms', { ...draft.symptoms, distension: distensionASintoma(n) }) }
  const hungerTxt = draft.extra?.hunger != null ? ` · ${HUNGER_LEVELS[draft.extra.hunger].label.toLowerCase()}` : ''
  const mouthN = Object.values(draft.extra?.mouth ?? {}).filter(Boolean).length
  const skinN = Object.values(draft.extra?.skin ?? {}).filter(Boolean).length
  const nailsN = NAIL_SIGNS.filter((n) => draft.extra?.nails?.[n.key]).length
  const nailsTxt = draft.extra?.nails?.sin_cambios ? ' (sin cambios)' : nailsN ? ` (${nailsN})` : ''
  const prevDone = preventive.filter((p) => draft.preventive[p.key] === true).length

  return (
    <div>
      {toastNode}
      <DateNav date={date} base="/diario" sub={diaTratamiento(protocolStart, cycles, date)?.texto ?? 'sin ciclo'} />

      <div className={'traffic ' + traffic.level} style={{ padding: '.6rem .9rem' }}>
        <strong>
          {traffic.level === 'rojo' ? 'ROJO: llamar a oncología / urgencias' : traffic.level === 'amarillo' ? 'AMARILLO: vigilar y consultar hoy' : 'Sin señales de alarma'}
        </strong>
        {traffic.reasons.length > 0 && <div className="small">{traffic.reasons.join(' · ')}</div>}
        {traffic.level === 'rojo' && patient?.phone_oncology && <div><a href={`tel:${patient.phone_oncology}`} style={{ color: 'inherit' }}>📞 {patient.phone_oncology}</a></div>}
      </div>

      {!cerrado && <IgualQueAyer key={date} ayer={byDate.get(addDays(date, -1))} draft={draft} cuidados={preventive.map((p) => p.key)} sintomas={defs.map((d) => d.key)} set={set} setExtra={setExtra} />}

      <Section title="🌡️ Dónde está y constantes" open>
        <Segmented
          options={LOCATIONS.map((l) => ({ value: l.value, label: l.label }))}
          value={draft.location}
          onChange={(v) => set('location', v ?? undefined)}
        />
        <Field label="Constantes del día" hint="Mañana, tarde y noche. Con rellenar lo que se mida es suficiente.">
          <div className="table-wrap">
            <table className="table vitals">
              <thead>
                <tr><th></th><th>Temp. (°C)</th><th>Tensión (alta / baja)</th><th>Pulso</th><th>Sat. O₂ (%)</th></tr>
              </thead>
              <tbody>
                {VITAL_SLOTS.map((sl) => {
                  const v = draft.extra?.vitals?.[sl.key] ?? {}
                  const setV = (patch: Partial<typeof v>) => {
                    const vitals = { ...(draft.extra?.vitals ?? {}), [sl.key]: { ...v, ...patch } }
                    setExtra({ vitals })
                    const temps = VITAL_SLOTS.map((x) => (x.key === sl.key ? { ...v, ...patch } : vitals[x.key])?.temp).filter((t): t is number => t != null)
                    set('temp_max', temps.length ? Math.max(...temps) : null)
                  }
                  const num = (e: { target: { value: string } }) => (e.target.value === '' ? null : Number(e.target.value))
                  return (
                    <tr key={sl.key}>
                      <th scope="row">{sl.label}</th>
                      <td><input type="number" inputMode="decimal" step="0.1" min={34} max={43} value={v.temp ?? ''} onChange={(e) => setV({ temp: num(e) })} /></td>
                      <td>
                        <div className="row" style={{ gap: '.25rem', flexWrap: 'nowrap' }}>
                          <input type="number" inputMode="numeric" min={50} max={200} placeholder="alta" value={v.sys ?? ''} onChange={(e) => setV({ sys: num(e) })} />
                          <span className="muted">/</span>
                          <input type="number" inputMode="numeric" min={30} max={140} placeholder="baja" value={v.dia ?? ''} onChange={(e) => setV({ dia: num(e) })} />
                        </div>
                      </td>
                      <td><input type="number" inputMode="numeric" min={30} max={220} value={v.pulse ?? ''} onChange={(e) => setV({ pulse: num(e) })} /></td>
                      <td><input type="number" inputMode="numeric" min={50} max={100} value={v.spo2 ?? ''} onChange={(e) => setV({ spo2: num(e) })} /></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="row between" style={{ marginTop: '.3rem' }}>
            <div className="muted small">Temperatura máxima del día: <strong>{draft.temp_max ?? '—'}</strong>{draft.temp_max != null && draft.temp_max >= 38 ? ' — 38 °C o más: llamar a oncología' : ''}</div>
            {draft.temp_max == null && <NoMedido k="temp" extra={draft.extra} onChange={(nm) => setExtra({ not_measured: nm })} />}
          </div>
          {VITAL_SLOTS.some((sl) => { const o = draft.extra?.vitals?.[sl.key]?.spo2; return o != null && o < 94 }) && (
            <div className="notice">Saturación por debajo de 94 %: repetir la medición con la mano caliente y quieta y, si se confirma, comentarlo con oncología.</div>
          )}
        </Field>
      </Section>

      <Section title="🚽 Orina" open>
        <Field label="Color de la orina">
          <div className="urine">
            {URINE_COLORS.map((c, i) => (
              <button key={i} type="button" title={URINE_LABELS[i]} style={{ background: c }} className={draft.urine_color === i + 1 ? 'on' : ''} onClick={() => set('urine_color', draft.urine_color === i + 1 ? null : i + 1)} />
            ))}
          </div>
          {draft.urine_color && <div className="muted small">{URINE_LABELS[draft.urine_color - 1]}</div>}
          {!draft.urine_color && !draft.urine_amount && <div style={{ marginTop: '.3rem' }}><NoMedido k="urine" extra={draft.extra} onChange={(nm) => setExtra({ not_measured: nm })} /> <span className="muted small">(no se ha visto la orina)</span></div>}
        </Field>
        <Field label="Cantidad de orina">
          <Segmented options={[{ value: 'menos', label: 'Menos de lo habitual' }, { value: 'normal', label: 'Normal' }, { value: 'mas', label: 'Más' }]} value={draft.urine_amount} onChange={(v) => set('urine_amount', v)} />
        </Field>
        {!(ctx.mtxDay || draft.location === 'ingreso') && (
          <Field label="Micciones (nº)" hint={patientVoids ? `Lo habitual: ${patientVoids} al día` : 'Lo habitual se pone en Más → Ajustes'}><Stepper value={draft.urine_count} onChange={(v) => set('urine_count', v)} /></Field>
        )}
        {(ctx.mtxDay || draft.location === 'ingreso') && (
          <div className="grid3">
            <Field label="Micciones (nº)"><Stepper value={draft.urine_count} onChange={(v) => set('urine_count', v)} /></Field>
            <Field label="Orina (ml)"><input type="number" inputMode="numeric" value={draft.urine_ml ?? ''} onChange={(e) => set('urine_ml', e.target.value === '' ? null : Number(e.target.value))} /></Field>
            <Field label="pH orina"><input type="number" inputMode="decimal" step="0.5" value={draft.urine_ph ?? ''} onChange={(e) => set('urine_ph', e.target.value === '' ? null : Number(e.target.value))} /></Field>
          </div>
        )}
        {(ctx.mtxDay || draft.location === 'ingreso') && (draft.urine_ml == null || draft.urine_ph == null) && (
          <div className="row" style={{ gap: '.5rem', marginBottom: '.5rem' }}>
            {draft.urine_ml == null && <span className="small">ml: <NoMedido k="urine_ml" extra={draft.extra} onChange={(nm) => setExtra({ not_measured: nm })} /></span>}
            {draft.urine_ph == null && <span className="small">pH: <NoMedido k="urine_ph" extra={draft.extra} onChange={(nm) => setExtra({ not_measured: nm })} /></span>}
          </div>
        )}
      </Section>

      <Section title={`💩 Heces${draft.stools_n != null ? ` (${draft.stools_n})` : ''}`} open>
        <Field label="Deposiciones (nº)" hint="Si hoy no ha hecho, apunta 0: así se ve el estreñimiento."><Stepper value={draft.stools_n} onChange={setNumDepos} /></Field>
        {(draft.stools_n ?? 1) > 0 && (
          <div className="field">
            <span>{(draft.stools_n ?? 1) > 1 ? 'Tipo de cada deposición (escala de Bristol)' : 'Tipo de deposición (escala de Bristol)'}</span>
            {Array.from({ length: Math.max(1, draft.stools_n ?? 1) }, (_, i) => (
              <div key={i} className="bristol-fila">
                {(draft.stools_n ?? 1) > 1 && <div className="small bristol-num">Deposición {i + 1}</div>}
                <Bristol value={tiposDepos[i] ?? null} onChange={(v) => setTipoDepos(i, v)} help={BRISTOL_HELP} />
              </div>
            ))}
          </div>
        )}
        {(draft.stools_n ?? 1) > 0 && (
          <div className="field">
            <span>Color de las heces</span>
            <div className="stool-colors">
              {STOOL_COLORS.map((c) => (
                <button key={c.key} type="button" className={'stool-color' + (draft.stool_color === c.key ? ' on' : '') + (c.alerta ? ' alerta' : '')} onClick={() => set('stool_color', draft.stool_color === c.key ? null : c.key)}>
                  <span className="swatch" style={{ background: c.color }} aria-hidden />
                  <span>{c.label}</span>
                </button>
              ))}
            </div>
            {(() => { const c = STOOL_COLORS.find((x) => x.key === draft.stool_color); return c?.help ? <div className={c.alerta ? 'notice' : 'muted small'}>{c.help}</div> : null })()}
          </div>
        )}
        {(draft.stools_n ?? 1) > 0 && (
          <div className="field">
            <span>¿Cómo han sido?</span>
            <Chips items={STOOL_SIGNS} value={draft.extra?.stool_signs ?? {}} onChange={(v) => setExtra({ stool_signs: v })} />
            <div className="muted small">Marca solo lo que haya habido hoy.</div>
          </div>
        )}
        <div className="field">
          <span>💨 Gases · P2{gasesTotal ? ` (${gasesTotal} hoy)` : ''}</span>
          <div className="gases-grid">
            {GAS_KINDS.map((k) => {
              const n = gases[k.key] ?? 0
              return (
                <div key={k.key} className={'gas-btn' + (n > 0 ? ' on' : '')}>
                  <button type="button" className="gas-tap" aria-label={`Sumar uno: ${k.label}`} onClick={() => setExtra({ gases: { ...gases, [k.key]: n + 1 } })}>
                    <span className="gas-emoji" aria-hidden>{k.emoji}</span>
                    <span className="gas-label">{k.grupo}<br />{k.olor.toLowerCase()}</span>
                    {n > 0 && <span className="gas-count">{n}</span>}
                  </button>
                  {n > 0 && <button type="button" className="gas-menos" aria-label={`Quitar uno: ${k.label}`} onClick={() => setExtra({ gases: { ...gases, [k.key]: n - 1 || null } })}>−1</button>}
                </div>
              )
            })}
          </div>
          <div className="muted small">Toca el dibujo cada vez que haya uno. Si te equivocas, «−1» lo quita. No es obligatorio.</div>
        </div>
        <div className="field">
          <span>Tripa hinchada · toca la barriga para hincharla</span>
          <BellyKid level={distLevel} onChange={setDist} />
          {distLevel > 0 && (
            <>
              <div className="row" style={{ gap: '.4rem', marginTop: '.35rem' }}>
                <span className="small">🕒 Desde las</span>
                <input type="time" value={dist.from ?? ''} onChange={(e) => setExtra({ distension: { ...dist, from: e.target.value || null } })} style={{ width: '7.2rem' }} />
              </div>
              <div className="small" style={{ marginTop: '.45rem' }}>🍽️ ¿Lo relacionas con alguna comida?</div>
              <Chips items={TOMAS.map((t) => ({ key: t.key as string, label: t.label }))} value={Object.fromEntries((dist.meals ?? []).map((m) => [m, true]))} onChange={(v) => setExtra({ distension: { ...dist, meals: Object.keys(v).filter((k) => v[k]) } })} />
              <input type="text" placeholder="¿Con qué alimento? (p. ej. legumbres, batido, pan…)" value={dist.food ?? ''} onChange={(e) => setExtra({ distension: { ...dist, food: e.target.value } })} />
            </>
          )}
        </div>
        <div className="field">
          <span>Dolor de tripa: ¿dónde?</span>
          <Abdomen value={draft.extra?.distension?.zones ?? []} onChange={(z) => setExtra({ distension: { ...(draft.extra?.distension ?? {}), zones: z } })} />
          <div className="muted small">Toca la zona donde le duele (derecha e izquierda <strong>del niño</strong>). Si no le duele, no toques nada.</div>
        </div>
        <div className="field">
          <span>Otros signos de la digestión</span>
          <Chips items={DIGEST_SIGNS} value={draft.extra?.digest ?? {}} onChange={(v) => setExtra({ digest: v })} />
        </div>
      </Section>

      <Section title={`👄 Boca${mouthN ? ` (${mouthN})` : ''}`} open>
        <div className="field">
          <span>Llagas o dolor al comer</span>
          <Severity value={draft.symptoms.mucositis} onChange={(v) => set('symptoms', { ...draft.symptoms, mucositis: v })} labels={SEVERITY_LABELS} />
          {(draft.symptoms.mucositis ?? 0) > 0 && <div className="muted small">{SYMPTOMS.find((x) => x.key === 'mucositis')?.help}</div>}
        </div>
        <div className="field">
          <span>¿Qué se ve o qué nota?</span>
          <Chips items={MOUTH_SIGNS} value={draft.extra?.mouth ?? {}} onChange={(v) => setExtra({ mouth: v })} />
          <div className="muted small">Marca solo lo que haya. Si no hay nada, déjalo en blanco.</div>
          {(draft.extra?.mouth?.sangrado || draft.extra?.mouth?.dolor_tragar) && <div className="notice">Sangrado o dolor al tragar: comentarlo con el equipo, sobre todo si bebe menos o está en el valle (D7-14).</div>}
        </div>
      </Section>

      <Section title="🩹 Dolor" open>
        <Field label={`Dolor máximo del día: ${draft.pain_max ?? '—'} / 10`}>
          <input type="range" min={0} max={10} value={draft.pain_max ?? 0} onChange={(e) => set('pain_max', Number(e.target.value))} style={{ width: '100%' }} />
          <input type="text" placeholder="¿Dónde?" value={draft.pain_location ?? ''} onChange={(e) => set('pain_location', e.target.value)} />
        </Field>
      </Section>

      <Section title={`🧴 Piel${skinN ? ` (${skinN})` : ''}`} open>
        <Chips items={SKIN_SIGNS} value={draft.extra?.skin ?? {}} onChange={(v) => setExtra({ skin: v })} />
        {skinN > 0 && (
          <>
            <Field label="Intensidad"><Severity value={draft.symptoms.piel} onChange={(v) => set('symptoms', { ...draft.symptoms, piel: v })} labels={SEVERITY_LABELS} /></Field>
            <Field label="¿Dónde?"><input type="text" placeholder="p. ej. manos, cara, pliegues, zona del catéter…" value={draft.extra?.skin_where ?? ''} onChange={(e) => setExtra({ skin_where: e.target.value })} /></Field>
          </>
        )}
        <Field label="Otro signo de la piel"><input type="text" placeholder="Lo que no esté en la lista" value={draft.extra?.skin_other ?? ''} onChange={(e) => setExtra({ skin_other: e.target.value })} /></Field>
        {(draft.extra?.skin?.amarillenta || draft.extra?.skin?.moratones) && <div className="notice">Piel u ojos amarillentos, moratones o puntitos rojos sin golpe: comentarlo con el equipo hoy.</div>}
      </Section>

      <Section title={`💅 Uñas${nailsTxt}`} open>
        <Chips items={[{ key: 'sin_cambios', label: 'Sin cambios', emoji: '👍' }, ...NAIL_SIGNS]} value={draft.extra?.nails ?? {}} onChange={(v, k) => setExtra({ nails: k === 'sin_cambios' ? (v.sin_cambios ? { sin_cambios: true } : {}) : { ...v, sin_cambios: false } })} />
        <div className="muted small">Mirarlas una vez a la semana es suficiente. Los cambios de la quimio suelen salir semanas después y crecen con la uña.</div>
      </Section>

      <Section title="🔋 Fatiga" open>
        <Field label="¿Cómo está de energía?">
          <Segmented options={FATIGUE_LABELS.map((l, i) => ({ value: i, label: l }))} value={draft.fatigue} onChange={(v) => set('fatigue', v)} />
        </Field>
      </Section>

      <Section title="🙂 Ánimo del niño" open>
        <Field label="¿Cómo está hoy?">
          <Faces value={draft.mood_child} onChange={(v) => set('mood_child', v)} faces={MOOD_FACES} />
        </Field>
      </Section>

      <Section title={`🍽️ Hambre${hungerTxt}`} open>
        <div className="big-faces">
          {HUNGER_LEVELS.map((h) => (
            <button key={h.value} type="button" className={draft.extra?.hunger === h.value ? 'on' : ''} onClick={() => setExtra({ hunger: draft.extra?.hunger === h.value ? null : h.value })}>
              <span className="emo" aria-hidden>{h.emoji}</span><span>{h.label}</span>
            </button>
          ))}
        </div>
        <div className="muted small">Cómo ha tenido el hambre hoy en general. Por qué deja cada comida se marca en Nutrición, debajo de cada ingesta.</div>
      </Section>

      <Section title={`Síntomas y signos (${symptomsMarked} marcados)`} open right={<span className="tag gray">{MODE_LABELS[shownMode]}</span>}>
        <Segmented
          options={[{ value: 'quimio', label: 'Semana de quimio' }, { value: 'nadir', label: 'Semana nadir' }]}
          value={shownMode}
          onChange={(v) => setListMode(v && v !== mode ? v : 'auto')}
        />
        <p className="muted small">Marca solo lo que hay. Lo que no se toca cuenta como "No". La lista cambia sola con el ciclo; se puede ver la otra.</p>
        {shownDefs.filter((d) => !EN_SU_RECUADRO.has(d.key)).map((d) => (
          <div key={d.key} style={{ margin: '.5rem 0' }}>
            <div className="small" style={{ marginBottom: '.2rem' }}>{d.label}</div>
            {d.key === 'vomitos'
              ? <Vomitos episodios={draft.extra?.vomits ?? []} noLiquidos={!!draft.extra?.vomit_no_liquids} onChange={setVomitos} />
              : d.key === 'nauseas'
                ? <Nauseas value={draft.extra?.nausea ?? {}} legacy={draft.symptoms.nauseas ?? 0} fase={faseN} control={controlN} resumen={resumenN} antiemeticos={antiemeticos.length ? antiemeticos : aDemanda} onChange={setNausea} />
                : <Severity value={draft.symptoms[d.key]} onChange={(v) => set('symptoms', { ...draft.symptoms, [d.key]: v })} labels={SEVERITY_LABELS} />}
            {d.key !== 'vomitos' && d.key !== 'nauseas' && d.help && (draft.symptoms[d.key] ?? 0) > 0 && <div className="muted small">{d.help}</div>}
            {d.key === 'fiebre' && (draft.symptoms.fiebre ?? 0) > 0 && (
              <div style={{ marginTop: '.35rem' }}>
                <div className="muted small" style={{ marginBottom: '.2rem' }}>Motivo de la fiebre</div>
                <Segmented
                  options={FEVER_CAUSES.map((f) => ({ value: f.value, label: f.label }))}
                  value={draft.extra?.fever_cause ?? null}
                  onChange={(v) => setExtra({ fever_cause: (v as FeverCause) ?? null })}
                />
                {draft.extra?.fever_cause === 'otro' && (
                  <input type="text" style={{ marginTop: '.35rem' }} placeholder="¿Cuál?" value={draft.extra?.fever_cause_other ?? ''} onChange={(e) => setExtra({ fever_cause_other: e.target.value })} />
                )}
              </div>
            )}
            {d.key === 'flemas' && (draft.symptoms.flemas ?? 0) > 0 && (
              <div style={{ marginTop: '.35rem' }}>
                <div className="muted small" style={{ marginBottom: '.2rem' }}>Color de las flemas</div>
                <Segmented
                  options={PHLEGM_COLORS.map((p) => ({ value: p.value, label: p.label }))}
                  value={draft.extra?.phlegm_color ?? null}
                  onChange={(v) => setExtra({ phlegm_color: (v as PhlegmColor) ?? null })}
                />
                {PHLEGM_COLORS.find((p) => p.value === draft.extra?.phlegm_color)?.alerta && (
                  <div className="notice">Flemas verdes o con sangre: comentarlo con el equipo, sobre todo si hay fiebre o está en el valle (D7-14).</div>
                )}
              </div>
            )}
          </div>
        ))}
        <OtrosSintomas lista={otros} onChange={(l) => setExtra({ other_symptoms: l })} />
        {ctx.cycle && ctx.inCycle && ctx.cycle.drugs.some((dr) => DRUG_WATCH[dr]?.length) && (
          <div className="notice">
            <strong>Vigilancia de estos días</strong>
            {ctx.cycle.drugs.map((dr) => (
              <div key={dr} className="small">{DRUG_LABELS[dr]}: {DRUG_WATCH[dr].join(' · ')}</div>
            ))}
          </div>
        )}
      </Section>

      <Section title={`Cuidados preventivos (${prevDone}/${preventive.length})`} open>
        {patient?.catheter_last_dressing && <p className="muted small">Última cura del catéter: {fmtDate(patient.catheter_last_dressing)}{patient.catheter_dressing_days ? ` · siguiente ${fmtDate(addDays(patient.catheter_last_dressing, patient.catheter_dressing_days))}` : ''}</p>}
        <p className="muted small">Toca una vez <strong>✓ hecho</strong>, dos veces <strong>✗ no hecho</strong>, tres veces <strong>NP no precisa</strong>; la cuarta lo deja en blanco.</p>
        {groups.map((g) => (
          <div key={g}>
            <h3>{g}</h3>
            {preventive.filter((p) => p.group === g).map((p) => (
              <div key={p.key} className={'tri-row ' + (prevTri(draft.preventive[p.key]) ?? '')}>
                <TriButton value={prevTri(draft.preventive[p.key])} onChange={(v) => set('preventive', { ...draft.preventive, [p.key]: v === 'si' ? true : v === 'no' ? 'x' : v === 'np' ? 'np' : false })} label={p.label} />
                <div><span className="lbl">{p.label}</span>{p.help && <div className="muted small">{p.help}</div>}</div>
              </div>
            ))}
          </div>
        ))}
      </Section>

      <div className="card tight">
        <strong>Otros registros del día</strong>
        <div className="item"><div className="main"><Link to={`/medicacion/${date}`}>💊 Medicación</Link><div className="meta">{med.planned ? `${med.taken}/${med.planned} tomas` : 'hoy no hay tomas previstas'}</div></div></div>
        <div className="item"><div className="main"><Link to={`/nutricion/${date}`}>🥣 Nutrición</Link><div className="meta"><span className={'dot ' + nut.level} />{nut.meals}/{nut.target} comidas · {MODE_LABELS[mode].toLowerCase()}</div></div></div>
        <div className="item"><div className="main"><Link to={`/hidratacion/${date}`}>💧 Hidratación</Link><div className="meta">{totalFluids(draft) != null ? `${totalFluids(draft)} ml` : 'sin registrar'}</div></div></div>
        <div className="item"><div className="main"><Link to={`/ejercicio/${date}`}>🏃 Ejercicio</Link><div className="meta">{draft.steps ? `${draft.steps} pasos` : ''}{draft.activity_min ? ` · ${draft.activity_min} min` : ''}{!draft.steps && !draft.activity_min ? 'sin registrar' : ''}</div></div></div>
        <div className="item"><div className="main"><Link to={`/biohacking/${date}`}>🌙 Biohacking</Link><div className="meta">{draft.sleep_start && draft.sleep_end ? `${draft.sleep_start}–${draft.sleep_end}` : 'sin registrar'}{draft.wakeups ? ` · ${draft.wakeups} despertares` : ''}</div></div></div>
      </div>

      <Section title="Notas del día" open={!!draft.notes}>
        <textarea value={draft.notes ?? ''} onChange={(e) => set('notes', e.target.value)} placeholder="Cualquier cosa que no esté en las listas…" />
      </Section>
    </div>
  )
}

/** Síntomas que ahora tienen su propio recuadro (0.51.0) y no se repiten en la lista. */
const EN_SU_RECUADRO = new Set(['mucositis', 'piel', 'distension'])

/** Casillas tipo chip: se marcan y desmarcan tocando. */
function Chips<K extends string>({ items, value, onChange }: { items: { key: K; label: string; emoji?: string }[]; value: Partial<Record<K, boolean>>; onChange: (v: Partial<Record<K, boolean>>, k: K) => void }) {
  return (
    <div className="chips-wrap">
      {items.map((it) => (
        <button key={it.key} type="button" aria-pressed={!!value[it.key]} className={'chip big' + (value[it.key] ? ' on' : '')} onClick={() => onChange({ ...value, [it.key]: !value[it.key] }, it.key)}>
          {it.emoji && <span className="emo" aria-hidden>{it.emoji}</span>}<span>{it.label}</span>{value[it.key] && <span className="tick" aria-hidden>✓</span>}
        </button>
      ))}
    </div>
  )
}

/** Niño de perfil: cada toque en la barriga la hincha un nivel (0 plana … 4 como un balón); el quinto vuelve a plana. */
function BellyKid({ level, onChange }: { level: number; onChange: (n: number) => void }) {
  const rx = [4, 13, 22, 32, 44][level] ?? 4
  const ry = [30, 32, 34, 37, 40][level] ?? 30
  const col = ['#f3e6d6', '#f6dcc0', '#f2c79e', '#eba679', '#e0835a'][level]
  return (
    <div className="belly">
      <svg viewBox="0 0 170 230" width="150" height="200" role="button" aria-label={`Tripa: ${DISTENSION_LEVELS[level]}. Toca para hinchar`} onClick={() => onChange((level + 1) % 5)}>
        <circle cx="70" cy="34" r="24" className="kid" />
        <circle cx="80" cy="30" r="2.6" fill="#3d3328" />
        <path d="M78 42 q5 4 10 0" stroke="#3d3328" strokeWidth="2" fill="none" />
        <rect x="64" y="56" width="14" height="10" className="kid" />
        <path d="M48 66 h44 v84 h-44 z" className="kid" />
        <ellipse cx={92} cy={118} rx={rx} ry={ry} fill={col} stroke="#c9a37f" strokeWidth="2" className="belly-bulge" />
        <path d="M52 76 q-14 30 -6 58" stroke="#c9a37f" strokeWidth="9" fill="none" strokeLinecap="round" />
        <rect x="52" y="148" width="14" height="66" rx="6" className="kid" /><rect x="72" y="148" width="14" height="66" rx="6" className="kid" />
        {level === 0 && <text x="104" y="122" className="belly-hint">👆</text>}
      </svg>
      <div className="belly-levels">
        {DISTENSION_LEVELS.map((l, i) => (
          <button key={l} type="button" className={'chip' + (level === i ? ' on' : '')} onClick={() => onChange(i)}>{i}<br /><span className="small">{l}</span></button>
        ))}
      </div>
    </div>
  )
}

type Zona = (typeof ABD_ZONES)[number]['key']
/** Dibujo de la tripa de frente: cuatro zonas alrededor del ombligo + difuso. La derecha del niño queda a la izquierda del dibujo. */
function Abdomen({ value, onChange }: { value: Zona[]; onChange: (z: Zona[]) => void }) {
  const tog = (z: Zona) => onChange(z === 'difuso' ? (value.includes('difuso') ? [] : ['difuso']) : value.includes(z) ? value.filter((x) => x !== z) : [...value.filter((x) => x !== 'difuso'), z])
  const on = (z: Zona) => value.includes(z) || value.includes('difuso')
  const zona = (z: Zona, x: number, y: number) => (
    <rect key={z} x={x} y={y} width={70} height={70} rx={6} className={'abd-zona' + (on(z) ? ' on' : '')} onClick={() => tog(z)} role="button" aria-label={ABD_ZONES.find((a) => a.key === z)?.label} aria-pressed={on(z)} />
  )
  return (
    <div className="abdomen">
      <svg viewBox="0 0 220 220" width="220" height="220" aria-label="Dibujo de la tripa">
        <path d="M45 10 Q30 110 40 205 L180 205 Q190 110 175 10 Z" className="abd-cuerpo" />
        {zona('sup_der', 38, 38)}{zona('sup_izq', 112, 38)}{zona('inf_der', 38, 112)}{zona('inf_izq', 112, 112)}
        <line x1="110" y1="30" x2="110" y2="190" className="abd-linea" /><line x1="30" y1="110" x2="190" y2="110" className="abd-linea" />
        <circle cx="110" cy="110" r="5" className="abd-ombligo" />
        <text x="20" y="218" className="abd-txt">Derecha</text><text x="160" y="218" className="abd-txt">Izquierda</text>
      </svg>
      <button type="button" className={'chip' + (value.includes('difuso') ? ' on' : '')} onClick={() => tog('difuso')}>{value.includes('difuso') ? '✓ ' : ''}Difuso / toda la tripa</button>
      {value.length > 0 && <div className="small">{value.map((z) => ABD_ZONES.find((a) => a.key === z)?.label).join(' · ')}</div>}
    </div>
  )
}

const horaAhora = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }

/** Vómitos del día: un episodio por fila, con hora y tipo. */
function Vomitos({ episodios, noLiquidos, onChange }: { episodios: VomitEpisode[]; noLiquidos: boolean; onChange: (eps: VomitEpisode[], noLiquidos: boolean) => void }) {
  const upd = (i: number, patch: Partial<VomitEpisode>) => onChange(episodios.map((e, j) => (j === i ? { ...e, ...patch } : e)), noLiquidos)
  const sev = vomitSeverity({ vomits: episodios, vomit_no_liquids: noLiquidos })
  const alertas = episodios.filter((e) => VOMIT_KINDS.find((k) => k.value === e.kind)?.alerta)
  return (
    <div>
      {episodios.length === 0 && <div className="muted small" style={{ marginBottom: '.3rem' }}>Sin vómitos hoy.</div>}
      {episodios.map((e, i) => {
        const k = VOMIT_KINDS.find((x) => x.value === e.kind)
        return (
          <div key={i} style={{ marginBottom: '.4rem' }}>
            <div className="row" style={{ gap: '.4rem', flexWrap: 'nowrap' }}>
              <input type="time" value={e.time} onChange={(ev) => upd(i, { time: ev.target.value })} style={{ width: '7.2rem' }} />
              <select value={e.kind ?? ''} onChange={(ev) => upd(i, { kind: (ev.target.value || null) as VomitKind | null })} style={{ flex: 1 }}>
                <option value="">Tipo de vómito…</option>
                {VOMIT_KINDS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
              </select>
              <button type="button" className="btn sm ghost" aria-label="Quitar este vómito" onClick={() => onChange(episodios.filter((_, j) => j !== i), noLiquidos)}>✕</button>
            </div>
            {k && <div className={'small ' + (k.alerta ? '' : 'muted')} style={k.alerta ? { color: 'var(--red)' } : undefined}>{k.help}</div>}
          </div>
        )
      })}
      <div className="row" style={{ gap: '.6rem' }}>
        <button type="button" className="btn sm secondary" onClick={() => onChange([...episodios, { time: horaAhora(), kind: null }], noLiquidos)}>+ Vómito</button>
        {episodios.length > 0 && <span className="small">{episodios.length} {episodios.length === 1 ? 'episodio' : 'episodios'} · <strong>{SEVERITY_LABELS[sev]}</strong></span>}
      </div>
      {episodios.length > 0 && (
        <Check checked={noLiquidos} onChange={(v) => onChange(episodios, v)}>No retiene ni líquidos <span className="muted small">(cuenta como intenso)</span></Check>
      )}
      {(alertas.length > 0 || (noLiquidos && episodios.length > 0)) && (
        <div className="notice">{alertas.length ? 'Vómito con sangre, en posos, en escopetazo o fecaloideo' : 'No retiene líquidos'}: es criterio para llamar al equipo hoy.</div>
      )}
    </div>
  )
}

/** Otros síntomas (0.42.0): lo que no está en el listado y hay que vigilar. Se escribe y se marca la intensidad. */
function OtrosSintomas({ lista, onChange }: { lista: OtherSymptom[]; onChange: (l: OtherSymptom[]) => void }) {
  const upd = (i: number, patch: Partial<OtherSymptom>) => onChange(lista.map((o, j) => (j === i ? { ...o, ...patch } : o)))
  return (
    <div className="otros-sintomas" style={{ margin: '.8rem 0 .5rem', paddingTop: '.6rem', borderTop: '1px solid var(--line, #e5e0d6)' }}>
      <div className="small" style={{ marginBottom: '.2rem' }}><strong>Otros síntomas</strong></div>
      <div className="muted small" style={{ marginBottom: '.35rem' }}>Lo que no aparece en la lista y hay que tener en alerta. Sale como «a vigilar» en el semáforo y en los informes.</div>
      {lista.map((o, i) => (
        <div key={i} style={{ marginBottom: '.5rem' }}>
          <div className="row" style={{ gap: '.4rem', flexWrap: 'nowrap' }}>
            <input type="text" placeholder="¿Qué síntoma? (p. ej. dolor de cabeza, ojo rojo…)" value={o.text} onChange={(e) => upd(i, { text: e.target.value })} style={{ flex: 1 }} />
            <button type="button" className="btn sm ghost" aria-label="Quitar este síntoma" onClick={() => onChange(lista.filter((_, j) => j !== i))}>✕</button>
          </div>
          <div style={{ marginTop: '.3rem' }}>
            <Severity value={o.sev} onChange={(v) => upd(i, { sev: (v < 1 ? 1 : v) as OtherSymptom['sev'] })} labels={SEVERITY_LABELS.slice(1).map(String)} offset={1} />
          </div>
        </div>
      ))}
      <button type="button" className="btn sm secondary" onClick={() => onChange([...lista, { text: '', sev: 1 }])}>+ Otro síntoma</button>
    </div>
  )
}

/** Chip para decir que hoy esa medida no se ha podido obtener (no es un olvido). */
function NoMedido({ k, extra, onChange }: { k: 'temp' | 'urine' | 'urine_ml' | 'urine_ph'; extra: DailyLog['extra']; onChange: (nm: NonNullable<DailyLog['extra']>['not_measured']) => void }) {
  const on = !!extra?.not_measured?.[k]
  return (
    <button type="button" className={'chip ' + (on ? 'on' : '')} style={{ fontSize: '.8rem', padding: '.25rem .55rem' }} onClick={() => onChange({ ...(extra?.not_measured ?? {}), [k]: !on })}>
      {on ? '✓ ' : ''}No se ha podido medir
    </button>
  )
}

const prevTri = (v: PreventiveMark | undefined): TriState => (v === true ? 'si' : v === 'x' ? 'no' : v === 'np' ? 'np' : null)
