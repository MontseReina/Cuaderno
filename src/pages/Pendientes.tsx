import type React from 'react'
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { backend, currentPatientId, remove, save, useRows } from '../store'
import { PROFESSIONALS, type Priority, type Professional, type Todo } from '../store/types'
import { PILLARS } from '../domain/catalogs'
import { fmtDate, fmtDateTime, todayStr } from '../domain/dates'
import { Field, Segmented } from '../components/ui'
import { knownUsers } from '../domain/users'
import { confirmar } from '../components/Confirmar'
import { diasEsperando, esperando, estadoDe, palabrasDe, respondido, textoPendiente, txtDias, type EstadoPendiente } from '../domain/pendientes'

/** 0.64.0 · Pendientes con buscador, filtro por persona, «esperando respuesta» y la respuesta a la vista en Realizados. */
export default function Pendientes() {
  const todos = useRows('todos')
  const { id } = useParams()
  const navigate = useNavigate()
  const [editing, setEditing] = useState<Partial<Todo> | null>(null)
  // Si se llega desde la portada o desde «Preguntas al equipo» con /pendientes/<id>, abrir ese pendiente.
  useEffect(() => {
    if (!id) return
    const t = todos.find((x) => x.id === id)
    if (t) setEditing(t)
  }, [id, todos])
  const [showDone, setShowDone] = useState(false)
  const [buscar, setBuscar] = useState('')
  const [persona, setPersona] = useState<string>('') // '' = todos · 'nadie' = sin asignar · id de usuario
  const today = todayStr()
  const users = knownUsers()
  const me = backend.currentUserId()
  const nameOf = (id: string) => users.find((u) => u.id === id)?.name ?? 'alguien'

  const palabras = palabrasDe(buscar)
  const buscando = palabras.length > 0
  const dePersona = (t: Todo) => !persona || (persona === 'nadie' ? t.assignees.length === 0 : t.assignees.includes(persona))
  const coincide = (t: Todo) => { if (!buscando) return true; const x = textoPendiente(t); return palabras.every((w) => x.includes(w)) }
  const visibles = todos.filter((t) => dePersona(t) && coincide(t))

  const dateOf = (t: Todo) => t.do_date ?? t.due_date ?? null
  const abiertos = todos.filter((t) => t.status === 'pendiente')
  const pr = { urgente: 0, importante: 1, normal: 2 }
  const porHacer = visibles.filter((t) => estadoDe(t) === 'por_hacer').sort((a, b) => (dateOf(a) ?? '9').localeCompare(dateOf(b) ?? '9') || pr[a.priority] - pr[b.priority])
  const enEspera = visibles.filter(esperando).sort((a, b) => (a.waiting_since ?? '').localeCompare(b.waiting_since ?? ''))
  const done = visibles.filter((t) => t.status === 'hecho').sort((a, b) => (b.done_at ?? '').localeCompare(a.done_at ?? ''))
  const verRealizados = showDone || buscando

  const closeForm = () => { setEditing(null); if (id) navigate('/pendientes', { replace: true }) }
  if (editing) return <TodoForm initial={editing} onClose={closeForm} />

  const complete = (t: Todo, v: boolean) =>
    save('todos', { ...t, status: v ? 'hecho' : 'pendiente', done_at: v ? new Date().toISOString() : null, done_by: v ? me : null })

  const Personas = ({ t }: { t: Todo }) => <>{t.assignees.length ? t.assignees.map((u) => <span key={u} className="tag persona">{nameOf(u)}</span>) : <span className="tag gray">sin asignar</span>}</>
  const nAbiertos = (f: (t: Todo) => boolean) => abiertos.filter(f).length

  return (
    <div>
      <div className="row between">
        <h1>Pendientes</h1>
        <button className="btn sm" onClick={() => setEditing({ assignees: [], priority: 'normal', origin: 'manual', status: 'pendiente', do_date: today })}>+ Pendiente</button>
      </div>

      <div className="buscador">
        <input type="search" placeholder="🔍 Buscar en pendientes, notas y respuestas" value={buscar} onChange={(e) => setBuscar(e.target.value)} aria-label="Buscar en pendientes" />
        {buscar && <button type="button" className="buscador-borrar" onClick={() => setBuscar('')} aria-label="Borrar la búsqueda">✕</button>}
      </div>
      <div className="chips" style={{ marginBottom: '.8rem' }}>
        <button type="button" className={'chip ' + (persona === '' ? 'on' : '')} onClick={() => setPersona('')}>Todos · {abiertos.length}</button>
        {users.map((u) => <button key={u.id} type="button" className={'chip ' + (persona === u.id ? 'on' : '')} onClick={() => setPersona(persona === u.id ? '' : u.id)}>{u.name} · {nAbiertos((t) => t.assignees.includes(u.id))}</button>)}
        {nAbiertos((t) => t.assignees.length === 0) > 0 && <button type="button" className={'chip ' + (persona === 'nadie' ? 'on' : '')} onClick={() => setPersona(persona === 'nadie' ? '' : 'nadie')}>Sin asignar · {nAbiertos((t) => t.assignees.length === 0)}</button>}
      </div>
      {buscando && <p className="muted small">{visibles.length ? `${visibles.length} resultado${visibles.length > 1 ? 's' : ''} para «${buscar.trim()}», también entre los realizados.` : `«${buscar.trim()}» no aparece en ningún pendiente. Prueba con otra palabra o con una parte de ella.`}</p>}

      {enEspera.length > 0 && <h3 className="pend-rotulo">⏳ Esperando respuesta · {enEspera.length}</h3>}
      {enEspera.map((t) => (
        <div className="card tight pend" key={t.id} onClick={() => setEditing(t)}>
          <div className="pend-tags">
            <span className="tag ambar">Esperando respuesta · {txtDias(diasEsperando(t, today))}</span>
            {t.professional && <span className="tag">{t.professional}</span>}
            <Personas t={t} />
          </div>
          <div className="pend-titulo">{t.title}</div>
          <div className="meta">Trasladado el {fmtDate(t.waiting_since)}{t.pillar && ` · ${t.pillar}`}</div>
          {t.notes && <div className="small muted pend-texto">{t.notes}</div>}
          <button className="btn sm secondary" style={{ marginTop: '.4rem' }} onClick={(e) => { e.stopPropagation(); setEditing(t) }}>Escribir la respuesta</button>
        </div>
      ))}

      {(enEspera.length > 0 || buscando) && porHacer.length > 0 && <h3 className="pend-rotulo">☑️ Por hacer · {porHacer.length}</h3>}
      {!buscando && porHacer.length === 0 && enEspera.length === 0 && <div className="empty">Nada pendiente. 🎉</div>}
      {porHacer.map((t) => (
        <div className="card tight pend" key={t.id}>
          <label className="check" style={{ borderBottom: 'none', alignItems: 'flex-start' }}>
            <input type="checkbox" checked={false} onChange={() => complete(t, true)} aria-label="Marcar como hecho" />
            <span style={{ flex: 1 }} onClick={(e) => { e.preventDefault(); setEditing(t) }}>
              <span className="pend-tags">
                {t.priority === 'urgente' && <span className="tag rojo">urgente</span>}
                {t.priority === 'importante' && <span className="tag ambar">importante</span>}
                {dateOf(t) && dateOf(t)! < today && <span className="tag rojo">atrasado</span>}
                {t.origin !== 'manual' && <span className="tag gray">{t.origin}</span>}
                {t.professional && <span className="tag">{t.professional}</span>}
                <Personas t={t} />
              </span>
              <span className="pend-titulo">{t.title}</span>
              <div className="meta">
                {t.do_date ? (t.do_date === today ? 'Para hoy' : `Para el ${fmtDate(t.do_date)}`) : 'Sin fecha'}
                {t.due_date && ` · límite ${fmtDate(t.due_date)}`}
                {t.pillar && ` · ${t.pillar}`}
              </div>
              {t.notes && <div className="small muted pend-texto">{t.notes}</div>}
            </span>
          </label>
        </div>
      ))}

      <div className="row between" style={{ marginTop: '1rem' }}>
        <h3 className="pend-rotulo" style={{ margin: 0 }}>Realizados · {done.length}</h3>
        {!buscando && <button className="btn sm ghost" onClick={() => setShowDone(!showDone)}>{showDone ? 'Ocultar' : 'Ver'}</button>}
      </div>
      {verRealizados && done.length === 0 && <div className="muted small">Ninguno.</div>}
      {verRealizados && done.map((t) => (
        <div className="card tight pend hecho" key={t.id} onClick={() => setEditing(t)}>
          <div className="pend-tags">
            {respondido(t) ? <span className="tag verde">Respondido</span> : <span className="tag gray">Hecho</span>}
            {t.professional && <span className="tag">{t.professional}</span>}
            <Personas t={t} />
          </div>
          <div className="pend-titulo">{t.title}</div>
          {t.notes && <div className="small pend-texto"><strong>Nota:</strong> {t.notes}</div>}
          {t.answer?.trim() && (
            <div className="pend-respuesta">
              <div className="pend-respuesta-rotulo">Respuesta</div>
              <div className="pend-texto">{t.answer}</div>
            </div>
          )}
          <div className="meta">
            {t.answer?.trim() && (t.answered_by || t.answered_at) ? `${t.answered_by ? `Respondió ${t.answered_by}` : 'Respuesta'}${t.answered_at ? ` · ${fmtDate(t.answered_at)}` : ''} · ` : ''}
            Hecho {fmtDateTime(t.done_at)} por {nameOf(t.done_by ?? '')}
            {t.professional && t.answer?.trim() ? ' · también en Pautas' : ''}
          </div>
        </div>
      ))}
    </div>
  )
}

/** Como Field, pero para grupos de botones: dentro de un <label>, tocar el texto pulsaría el primer botón. */
function Grupo({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="field" role="group" aria-label={label}>
      <span>{label}</span>
      {children}
      {hint && <div className="muted small">{hint}</div>}
    </div>
  )
}

function TodoForm({ initial, onClose }: { initial: Partial<Todo>; onClose: () => void }) {
  const [t, setT] = useState<Partial<Todo>>(initial)
  const [estado, setEstado] = useState<EstadoPendiente>(initial.status ? estadoDe(initial as Todo) : 'por_hacer')
  const users = knownUsers()
  const today = todayStr()
  const set = <K extends keyof Todo>(k: K, v: Todo[K]) => setT((x) => ({ ...x, [k]: v }))
  const pregunta = t.question_id ? backend.all('questions').find((q) => q.id === t.question_id) : undefined
  const hayRespuesta = !!t.answer?.trim()

  const guardar = async () => {
    const me = backend.currentUserId()
    const answer = t.answer?.trim() || null
    const fila: Partial<Todo> = {
      ...t,
      patient_id: currentPatientId(),
      answer,
      answered_by: answer ? (t.answered_by?.trim() || null) : null,
      answered_at: answer ? (t.answered_at || today) : null,
      status: estado === 'hecho' ? 'hecho' : 'pendiente',
      waiting_since: estado === 'esperando' ? (t.waiting_since || today) : estado === 'por_hacer' ? null : (t.waiting_since ?? null),
      done_at: estado === 'hecho' ? (t.done_at ?? new Date().toISOString()) : null,
      done_by: estado === 'hecho' ? (t.done_by ?? me) : null,
    }
    await save('todos', fila as Todo)
    // Si sale de una pregunta de «Preguntas al equipo», la respuesta queda también allí (y en Pautas), sin escribirla dos veces.
    if (pregunta && answer && estado === 'hecho') {
      await save('questions', { ...pregunta, answer, status: 'respondida', answered_by: fila.answered_by || backend.currentUserName(), answered_at: fila.answered_at })
    }
    onClose()
  }

  return (
    <div>
      <div className="row between"><h1>{t.id ? 'Pendiente' : 'Nuevo pendiente'}</h1><button className="btn sm ghost" onClick={onClose}>Cancelar</button></div>
      <div className="card">
        <Field label="Qué hay que hacer"><textarea rows={2} value={t.title ?? ''} onChange={(e) => set('title', e.target.value)} /></Field>
        {pregunta && <p className="muted small" style={{ marginTop: 0 }}>Viene de «Preguntas al equipo». Al guardar la respuesta aquí, la pregunta queda respondida allí también.</p>}
        <Field label="Prioridad"><Segmented options={[{ value: 'normal', label: 'Normal' }, { value: 'importante', label: 'Importante' }, { value: 'urgente', label: 'Urgente' }] as { value: Priority; label: string }[]} value={t.priority} onChange={(v) => set('priority', v ?? 'normal')} /></Field>
        <Grupo label="Lo lleva" hint="Sin selección = cualquiera">
          <div className="chips">
            {users.map((u) => (
              <button key={u.id} type="button" className={'chip ' + (t.assignees?.includes(u.id) ? 'on' : '')} onClick={() => set('assignees', t.assignees?.includes(u.id) ? t.assignees.filter((x) => x !== u.id) : [...(t.assignees ?? []), u.id])}>{u.name}</button>
            ))}
          </div>
        </Grupo>
        <Grupo label="Profesional (opcional)" hint="Si eliges uno, la respuesta se ve también en Pautas, en su documento.">
          <div className="chips">
            <button type="button" className={'chip ' + (!t.professional ? 'on' : '')} onClick={() => set('professional', null)}>Ninguno</button>
            {PROFESSIONALS.map((p) => <button key={p} type="button" className={'chip ' + (t.professional === p ? 'on' : '')} onClick={() => set('professional', p as Professional)}>{p}</button>)}
          </div>
        </Grupo>
        <div className="grid2">
          <Field label="Día en que se hace" hint="Es el día en el que aparece en «Hoy».">
            <input type="date" value={t.do_date ?? ''} onChange={(e) => set('do_date', e.target.value || null)} />
          </Field>
          <Field label="Fecha límite" hint="Último día para hacerla (opcional).">
            <input type="date" value={t.due_date ?? ''} onChange={(e) => set('due_date', e.target.value || null)} />
          </Field>
        </div>
        <div className="grid2">
          <Field label="Pilar">
            <select value={t.pillar ?? ''} onChange={(e) => set('pillar', e.target.value || undefined)}>
              <option value="">—</option>
              {PILLARS.map((p) => <option key={p}>{p}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Notas"><textarea value={t.notes ?? ''} onChange={(e) => set('notes', e.target.value)} /></Field>

        <Grupo label="Estado" hint={estado === 'esperando' ? `Trasladado el ${fmtDate(t.waiting_since || today)}. En «Hoy» sale solo en el resumen, no como tarea atrasada.` : estado === 'hecho' ? 'Pasa a Realizados.' : undefined}>
          <div className="seg">
            {([['por_hacer', 'Por hacer'], ['esperando', 'Esperando respuesta'], ['hecho', hayRespuesta ? 'Respondido' : 'Hecho']] as [EstadoPendiente, string][]).map(([v, l]) => (
              <button key={v} type="button" className={estado === v ? 'on' : ''} onClick={() => setEstado(v)}>{l}</button>
            ))}
          </div>
        </Grupo>
        <Field label="Respuesta o resultado" hint="Al escribirla, el pendiente pasa a Realizados con la respuesta a la vista.">
          <textarea rows={4} value={t.answer ?? ''} placeholder="Escribe o pega aquí lo que han contestado" onChange={(e) => { const v = e.target.value; if (v.trim() && !hayRespuesta) setEstado('hecho'); set('answer', v) }} />
        </Field>
        {hayRespuesta && (
          <div className="grid2">
            <Field label="Quién la dio"><input type="text" value={t.answered_by ?? ''} placeholder="Nombre" onChange={(e) => set('answered_by', e.target.value)} /></Field>
            <Field label="Fecha"><input type="date" value={t.answered_at ?? today} onChange={(e) => set('answered_at', e.target.value || null)} /></Field>
          </div>
        )}
      </div>
      <div className="row">
        <button className="btn" disabled={!t.title?.trim()} onClick={guardar}>Guardar</button>
        {t.id && <button className="btn danger" onClick={async () => { if (await confirmar('¿Borrar?')) { await remove('todos', t.id!); onClose() } }}>Borrar</button>}
      </div>
    </div>
  )
}
