import { backend } from '../store'
import { ayunoDeCiclo, textoAyuno } from './ayunoAnalitica'
import { TABLE_NAMES, type TableName } from '../store/types'
import { addDays, fmtDate, todayStr } from './dates'
import { alertasEjercicio, pasosHechos, resumenCircuito } from './circuito'
import { corticoidText, cycleContext, dailyTraffic, hasCorticoid, isCisplatinDay, otroSintomaTexto, otrosSintomas, symptomsForToday } from './cycle'
import { hambre, motivosNoTermina, resumenBoca, resumenHeces, resumenPiel, resumenTripa, resumenUnas } from './digestion'
import { ANALYTES, BLOCK_LABELS, DRUG_LABELS, FEVER_CAUSES, GAS_KINDS, STOOL_COLORS, FRACTION_LABELS, MODE_LABELS, PREVENTIVE, SEVERITY_LABELS, SYMPTOMS, VOMIT_KINDS } from './catalogs'
import { kcalDia } from './kcal'
import { menuActivo, menuDelDia } from './menu'
import { carbProfile, dayNutrition, fastingHours, meanIntake, mealTraffic, weekMode } from './nutrition'
import { controlDelDia, faseNausea, nauseaMax, resumenDeCiclo } from './nausea'
import { tiposBristol } from './deposiciones'
import { resumenEjercicio } from './ejercicio'

export const APP_VERSION = '0.56.0'
export const SCHEMA_VERSION = 1
const LAST_EXPORT_KEY = 'cuaderno-last-export'

export function lastExportAt(): string | null {
  try { return localStorage.getItem(LAST_EXPORT_KEY) } catch { return null }
}
function markExported() {
  try { localStorage.setItem(LAST_EXPORT_KEY, new Date().toISOString()) } catch { /* ignore */ }
}

/** Iniciales para no exportar nombres completos. */
export function initials(name?: string) {
  if (!name) return 'N.'
  return name.trim().split(/\s+/).map((w) => w[0]?.toUpperCase() + '.').join(' ')
}

declare global { interface Window { claude?: { use?: (name: string) => Promise<{ save: (r: { filename: string; data: string }) => Promise<unknown> } | null> } } }

/** Descarga un archivo. En la demo publicada en claude.ai pasa por el permiso de descargas del visor; en el resto, descarga normal. */
async function download(filename: string, content: string, mime = 'application/json') {
  if (window.claude?.use) {
    try {
      const dl = await window.claude.use('downloads')
      if (dl) { await dl.save({ filename, data: content }); return }
    } catch (e) { const code = (e as { code?: string })?.code; if (code === 'declined') return; /* si no, descarga normal */ }
  }
  const blob = new Blob([content], { type: mime + ';charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  document.body.appendChild(a)
  a.click()
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove() }, 1000)
}

// ---------- 1. Copia completa (JSON) ----------
export interface FullBackup {
  app: 'cuaderno-cuidados'
  app_version: string
  schema_version: number
  exported_at: string
  exported_by: string
  tables: Record<string, unknown[]>
}
export function buildBackup(): FullBackup {
  const tables: Record<string, unknown[]> = {}
  // 0.34.0: los móviles con avisos no van en la copia (son datos de cada teléfono).
  for (const t of TABLE_NAMES) if (t !== 'push_subscriptions') tables[t] = backend.all(t)
  return { app: 'cuaderno-cuidados', app_version: APP_VERSION, schema_version: SCHEMA_VERSION, exported_at: new Date().toISOString(), exported_by: backend.currentUserName(), tables }
}
export function exportBackup() {
  const b = buildBackup()
  download(`cuaderno_${todayStr()}.json`, JSON.stringify(b, null, 1))
  markExported()
}

/** Importar y fusionar: por id; si existe en ambos, gana el updated_at más reciente. Nunca sobrescribe sin más. */
export async function importBackup(text: string): Promise<{ added: number; updated: number; skipped: number }> {
  const b = JSON.parse(text) as Partial<FullBackup>
  if (b.app !== 'cuaderno-cuidados' || !b.tables) throw new Error('El archivo no es una copia de Huma')
  const migrated = migrate(b as FullBackup)
  let added = 0, updated = 0, skipped = 0
  for (const t of TABLE_NAMES) {
    // 0.34.0: los avisos los escribe solo el servidor; los móviles con avisos no se importan.
    if (t === 'avisos' || t === 'push_subscriptions') continue
    const incoming = (migrated.tables[t] ?? []) as { id: string; updated_at?: string }[]
    const current = new Map(backend.all(t).map((r) => [r.id, r as { id: string; updated_at?: string }]))
    for (const row of incoming) {
      const ex = current.get(row.id)
      if (!ex) { await backend.upsert(t, row as never); added++ }
      else if ((row.updated_at ?? '') > (ex.updated_at ?? '')) { await backend.upsert(t, row as never); updated++ }
      else skipped++
    }
  }
  return { added, updated, skipped }
}

/** Migraciones entre versiones de esquema (de momento solo la 1). */
function migrate(b: FullBackup): FullBackup {
  const v = b.schema_version ?? 1
  if (v === SCHEMA_VERSION) return b
  // Futuras migraciones: if (v === 1) { ...; b.schema_version = 2 }
  return b
}

// ---------- 2. CSV por tabla ----------
export function exportCsv(table: TableName) {
  const rows = backend.all(table) as unknown as Record<string, unknown>[]
  if (!rows.length) return false
  const cols = Array.from(new Set(rows.flatMap((r) => Object.keys(r))))
  const esc = (v: unknown) => {
    const s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)
    return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
  }
  const csv = [cols.join(';'), ...rows.map((r) => cols.map((c) => esc(r[c])).join(';'))].join('\n')
  download(`${table}_${todayStr()}.csv`, '﻿' + csv, 'text/csv')
  return true
}

// ---------- 3. Informe para IA (Markdown) ----------
export function buildAiReport(from: string, to: string): string {
  const patient = backend.all('patients')[0]
  const name = initials(patient?.name)
  const inRange = (d: string) => d >= from && d <= to
  const logs = backend.all('daily_logs').filter((l) => inRange(l.date)).sort((a, b) => a.date.localeCompare(b.date))
  const cycles = backend.all('cycles')
  const diagnoses = backend.all('diagnoses')
  const products = backend.all('products')
  const intakes = backend.all('intakes').filter((i) => inRange(i.date) && (i.taken || i.status === 'no_dada' || i.status === 'no_precisa'))
  const events = backend.all('calendar_events').filter((e) => inRange(e.start_at.slice(0, 10)))
  const todos = backend.all('todos').filter((t) => t.done_at && inRange(t.done_at.slice(0, 10)))
  const panels = backend.all('lab_panels').filter((p) => inRange(p.date)).sort((a, b) => a.date.localeCompare(b.date))
  const results = backend.all('lab_results')
  const questions = backend.all('questions')
  const weeklyChild = backend.all('weekly_child').filter((w) => inRange(w.week_start))
  const weeklyCg = backend.all('weekly_caregiver').filter((w) => inRange(w.week_start))
  const sessions = backend.all('exercise_sessions').filter((s) => inRange(s.date))
  const micro = backend.all('microbiome_tests').filter((m) => inRange(m.date))
  const organ = backend.all('organ_tests').filter((o) => inRange(o.date))
  const pname = (id: string) => products.find((p) => p.id === id)?.name ?? id
  const sym = (k: string) => SYMPTOMS.find((s) => s.key === k)?.label ?? k.replace(/^dx_/, '').replace(/_/g, ' ')

  const L: string[] = []
  L.push(`# Informe de seguimiento — ${name} — ${fmtDate(from)} a ${fmtDate(to)}`)
  L.push('')
  L.push(`Generado por Huma v${APP_VERSION} el ${new Date().toLocaleString('es-ES')}. Solo iniciales; sin datos identificativos. La IA ordena información y prepara preguntas; no diagnostica ni propone cambios de tratamiento.`)
  L.push('')
  L.push('## 1. Perfil y pautas vigentes')
  L.push(`- Paciente: ${name}${patient?.birth_year ? ` (nacido en ${patient.birth_year})` : ''} · Protocolo: ${patient?.protocol ?? '—'}${patient?.arm ? ` · brazo ${patient.arm}` : ''}${patient?.pgp ? ` · Pgp ${patient.pgp}` : ''}${patient?.necrosis_pct != null ? ` · necrosis ${patient.necrosis_pct} %` : ''}`)
  L.push(`- Catéter: ${patient?.catheter_type ?? '—'} · Límites de traumatología: ${patient?.load_limits ?? '—'}`)
  L.push('- Diagnósticos:')
  for (const d of diagnoses) L.push(`  - ${d.name} (${d.kind}, ${d.date}) — ${d.status}${d.watch_signs.length ? ` · vigilar: ${d.watch_signs.join(', ')}` : ''}${d.evolution.length ? `\n    - evolución: ${d.evolution.map((e) => `${e.date}: ${e.text}`).join(' | ')}` : ''}${(d.findings ?? []).length ? `\n    - hallazgos medibles: ${(d.findings ?? []).slice().sort((a, b) => a.date.localeCompare(b.date)).map((f) => `${f.date} ${f.name}${f.location ? ` (${f.location})` : ''}${f.size_mm != null ? ` ${f.size_mm} mm` : ''}${f.count != null ? ` ×${f.count}` : ''}${f.source ? ` [${f.source}]` : ''}${f.verdict ? ` · según informe: ${f.verdict}` : ''}${f.notes ? ` · nota: ${f.notes}` : ''}`).join(' | ')}` : ''}`)
  L.push('- Todo lo que toma (vigente a fecha del informe):')
  for (const b of ['hospital', 'alopatico', 'sup_ciclo', 'sup_fuera'] as const) {
    const list = products.filter((p) => p.block === b && (!p.end_date || p.end_date >= to))
    if (list.length) L.push(`  - ${BLOCK_LABELS[b]}: ${list.map((p) => `${p.name}${p.lab ? ` [${p.lab}]` : ''} (${p.dose ?? ''}${p.route ? ` · vía ${p.route}` : ''} · ${p.moments.join('/') || 'a demanda'}${p.weekdays?.length ? ` · días ${p.weekdays.join(',')} (0=dom)` : ''}${p.after_chemo_days ? ` · desde ${p.after_chemo_days} días tras la quimio` : ''}${p.condition ? ` · solo si ${p.condition}` : ''}${p.prescribed_by ? ` · ${p.prescribed_by}` : ''})`).join('; ')}`)
  }
  const prev = products.filter((p) => p.end_date && p.end_date < to)
  if (prev.length) L.push(`- Retirado anteriormente (y resultado): ${prev.map((p) => `${p.name}${p.lab ? ` [${p.lab}]` : ''} hasta ${p.end_date}${p.end_reason ? ` (${p.end_reason})` : ''}${p.outcome ? ` · ${{ funciono: 'funcionó', parcial: 'funcionó en parte', no_funciono: 'no funcionó / no lo toleró', no_se: 'no se sabe' }[p.outcome]}` : ''}${p.outcome_notes ? ` · ${p.outcome_notes}` : ''}`).join('; ')}`)
  const changes = products.filter((p) => (p.start_date && inRange(p.start_date)) || (p.end_date && inRange(p.end_date)))
  if (changes.length) {
    L.push('- Cambios de medicación/suplementación en el período:')
    for (const p of changes) L.push(`  - ${p.name}: ${p.start_date && inRange(p.start_date) ? `inicio ${p.start_date}` : ''}${p.end_date && inRange(p.end_date) ? ` retirada ${p.end_date}${p.end_reason ? ` (${p.end_reason})` : ''}` : ''}`)
  }
  L.push('')
  L.push('## 2. Tratamiento en el período')
  const cyc = cycles.filter((c) => inRange((c.start_at ?? c.planned_date).slice(0, 10)))
  if (!cyc.length) L.push('Sin ciclos iniciados en el período.')
  for (const c of cyc) {
    L.push(`- Ciclo ${c.number} · ${c.drugs.map((d) => DRUG_LABELS[d]).join(' + ')} · previsto ${c.planned_date}${c.start_at ? ` · inicio ${c.start_at.replace('T', ' ')}` : ''}${c.end_at ? ` · fin ${c.end_at.replace('T', ' ')}` : ''}${c.delay_days ? ` · retraso ${c.delay_days} d (${c.delay_reason ?? ''})` : ''}`)
    if (c.actual_dose) L.push(`  - dosis real: ${c.actual_dose}`)
    if (hasCorticoid(c)) L.push(`  - corticoide IV: ${corticoidText(c) || 'sí'}`)
    if (c.rescue?.substance) L.push(`  - rescate: ${c.rescue.substance} ${c.rescue.start ?? ''} → ${c.rescue.end ?? 'en curso'}; MTX 24/48/72 h: ${c.rescue.mtx24 ?? '—'} / ${c.rescue.mtx48 ?? '—'} / ${c.rescue.mtx72 ?? '—'}`)
    const medRow = (m: { name: string; mg?: string; posology?: string; reason?: string; route?: string }) => `${m.name}${m.route ? ` [${m.route}]` : ''}${m.mg ? ` ${m.mg} mg` : ''}${m.posology ? ` · ${m.posology}` : ''}${m.reason ? ` (${m.reason})` : ''}`
    if (c.other_meds?.infusion?.length) L.push(`  - durante la perfusión: ${c.other_meds.infusion.map(medRow).join('; ')}`)
    if (c.antiemetic?.items?.length) L.push(`  - antiemético: ${c.antiemetic.items.map((m) => `${medRow(m)}${m.nausea != null ? ` · náusea ${m.nausea}/3` : ''}${m.sufficient ? ` · suficiente: ${m.sufficient}` : ''}${m.corticoid ? ' · corticoide IV' : ''}`).join('; ')}`)
    else if (c.antiemetic?.drug) L.push(`  - antiemético: ${c.antiemetic.drug} ${c.antiemetic.scheme ?? ''} · suficiente: ${c.antiemetic.sufficient ?? '—'}`)
    { const rn = resumenDeCiclo(c, backend.all('daily_logs'), to < todayStr() ? to : todayStr()); if (rn) L.push(`  - náuseas según el registro diario: ${rn.texto}`) }
    if (c.other_meds?.between?.length) L.push(`  - entre quimio y quimio: ${c.other_meds.between.map(medRow).join('; ')}`)
    if (c.fasting_last_meal_at && c.start_at) L.push(`  - ayuno previo: desde ${c.fasting_last_meal_at.replace('T', ' ')}`)
    { const a = ayunoDeCiclo(c); if (a) L.push(`  - analítica de control: extracción ${c.lab_draw_at!.replace('T', ' ')}, última comida ${c.lab_last_meal_at!.replace('T', ' ')} → ${textoAyuno(a)}`) }
    if (c.notes) L.push(`  - notas: ${c.notes}`)
  }
  L.push('')
  L.push('## 3. Cronología día a día')
  const byDate = new Map(backend.all('daily_logs').map((l) => [l.date, l]))
  for (const l of logs) {
    const ctx = cycleContext(cycles, l.date)
    const defs = symptomsForToday(ctx, diagnoses)
    const prev = [1, 2, 3].map((n) => byDate.get(addDays(l.date, -n))).filter((x): x is NonNullable<typeof x> => !!x)
    const tr = dailyTraffic(l, prev, ctx, defs)
    L.push(`### ${fmtDate(l.date)} (${l.date}) — ${ctx.cycle ? `ciclo ${ctx.cycle.number} D${ctx.day}, ${ctx.inCycle ? 'en ciclo' : ctx.nadir ? 'valle' : 'fuera de ciclo'}` : 'sin ciclo'} · semáforo ${tr.level.toUpperCase()}${tr.reasons.length ? ` (${tr.reasons.join('; ')})` : ''} · ${l.location ?? ''}`)
    const c: string[] = []
    if (l.temp_max != null) c.push(`Tª máx ${l.temp_max} °C`)
    const vit = l.extra?.vitals
    if (vit) {
      const det = (['manana', 'tarde', 'noche'] as const)
        .map((k) => { const v = vit[k]; if (!v) return null
          const parts = [v.temp != null ? `${v.temp} °C` : null, v.sys != null || v.dia != null ? `TA ${v.sys ?? '—'}/${v.dia ?? '—'}` : null, v.pulse != null ? `${v.pulse} lpm` : null, v.spo2 != null ? `SatO2 ${v.spo2} %` : null].filter(Boolean)
          return parts.length ? `${k === 'manana' ? 'mañana' : k} ${parts.join(' ')}` : null })
        .filter(Boolean)
      if (det.length) c.push(`constantes: ${det.join(' · ')}`)
    }
    if (l.weight != null) c.push(`peso ${l.weight} kg`)
    for (const w of backend.all('weights').filter((w) => w.at.slice(0, 10) === l.date)) c.push(`peso ${w.kg} kg (${w.source}${w.height_cm ? `, ${w.height_cm} cm` : ''})`)
    if (l.urine_color) c.push(`orina color ${l.urine_color}/6${l.urine_amount ? ` ${l.urine_amount}` : ''}${l.urine_ph ? ` pH ${l.urine_ph}` : ''}${l.urine_ml ? ` ${l.urine_ml} ml` : ''}`)
    if (l.stools_n != null) c.push(`deposiciones ${l.stools_n}${tiposBristol(l).length && l.stools_n ? ` Bristol ${tiposBristol(l).join(', ')}` : ''}${l.stool_color && l.stool_color !== 'normal' ? ` ${STOOL_COLORS.find((x) => x.key === l.stool_color)?.label.toLowerCase() ?? l.stool_color}` : ''}`)
    { const rh = resumenHeces(l); if (rh.senales.length) c.push(`heces: ${rh.senales.join(', ')}`)
      const rt = resumenTripa(l)
      if (rt.nivel > 0 || rt.zonas.length) c.push(`tripa hinchada ${rt.nivel}/4${rt.desde ? ` desde ${rt.desde}` : ''}${rt.zonas.length ? ` · dolor: ${rt.zonas.join(', ')}` : ''}${rt.comidas.length || rt.alimento ? ` · relacionado con ${[...rt.comidas, rt.alimento].filter(Boolean).join(', ')}` : ''}`)
      if (rt.digestion.length) c.push(`digestión: ${rt.digestion.join(', ')}`)
      const rb = resumenBoca(l); if (rb.signos.length) c.push(`boca: ${rb.signos.join(', ')}`)
      const rp = resumenPiel(l); if (rp.signos.length) c.push(`piel: ${rp.signos.join(', ')}${rp.donde ? ` (${rp.donde})` : ''}`)
      const ru = resumenUnas(l); if (ru) c.push(`uñas: ${ru.length ? ru.join(', ') : 'sin cambios'}`)
      const hb = hambre(l); if (hb) c.push(`hambre: ${hb.txt}`)
      for (const x of motivosNoTermina(l)) c.push(`${x.toma.toLowerCase()} ${x.cuanto}${x.motivos.length ? ` (${x.motivos.join(', ')})` : ''}`) }
    const gs = GAS_KINDS.filter((k) => (l.extra?.gases?.[k.key] ?? 0) > 0).map((k) => `${k.label.toLowerCase()} ${l.extra!.gases![k.key]}`)
    if (gs.length) c.push(`gases: ${gs.join(', ')}`)
    if (l.pain_max != null) c.push(`dolor ${l.pain_max}/10${l.pain_location ? ` (${l.pain_location})` : ''}`)
    if (l.fatigue != null) c.push(`fatiga ${l.fatigue}/4`)
    if (l.mood_child) c.push(`ánimo ${l.mood_child}/5`)
    const nm = l.extra?.not_measured ?? {}
    const nmTxt = [nm.temp && 'temperatura', nm.urine && 'orina (no vista)', nm.urine_ml && 'ml de orina', nm.urine_ph && 'pH de orina'].filter(Boolean)
    if (nmTxt.length) c.push(`no se pudo medir: ${nmTxt.join(', ')}`)
    if (c.length) L.push(`- Constantes: ${c.join(' · ')}`)
    const vom = (l.extra?.vomits ?? []).map((e) => `${e.time}${e.kind ? ' ' + (VOMIT_KINDS.find((k) => k.value === e.kind)?.label.toLowerCase() ?? e.kind) : ''}`).join(', ')
    const s = Object.entries(l.symptoms).filter(([, v]) => v > 0).map(([k, v]) => `${sym(k)} ${SEVERITY_LABELS[v].toLowerCase()}${k === 'flemas' && l.extra?.phlegm_color ? ` (${l.extra.phlegm_color})` : ''}${k === 'fiebre' && l.extra?.fever_cause ? ` (motivo: ${l.extra.fever_cause === 'otro' ? (l.extra.fever_cause_other || 'otro') : FEVER_CAUSES.find((f) => f.value === l.extra!.fever_cause)?.label.toLowerCase()})` : ''}${k === 'vomitos' && vom ? ` (${vom}${l.extra?.vomit_no_liquids ? '; no retiene líquidos' : ''})` : ''}`)
    if (s.length) L.push(`- Síntomas: ${s.join(' · ')}`)
    const ot = otrosSintomas(l)
    if (ot.length) L.push(`- Otros síntomas (apuntados a mano): ${ot.map(otroSintomaTexto).join(' · ')}`)
    // Náuseas (0.25.0): escala 0-10 por momento, fase, impacto, arcadas, rescates y control del día.
    const nz = l.extra?.nausea
    if (nz && (nauseaMax(nz) != null || nz.arcadas || nz.rescates?.length || nz.anticipatoria)) {
      const sc = (['manana', 'tarde', 'noche'] as const).filter((k) => nz.score?.[k] != null).map((k) => `${k === 'manana' ? 'mañana' : k} ${nz.score![k]}/10`).join(', ')
      const fz = faseNausea(patient?.protocol_start, cycles, l.date)
      const ctl = controlDelDia(l)
      const partes = [sc, fz && fz.fase !== 'vispera' ? `fase ${fz.fase}` : '', nz.impide != null ? `le impide comer: ${['nada', 'algo', 'mucho'][nz.impide]}` : '', nz.anticipatoria ? 'anticipatoria' : '', nz.arcadas ? `${nz.arcadas} arcadas` : '', nz.desencadenantes?.length ? `desencadenante: ${nz.desencadenantes.join(', ').toLowerCase()}` : '', nz.rescates?.length ? `rescates: ${nz.rescates.map((r) => `${r.time} ${r.med || 'antiemético'}${r.efecto ? ` (${r.efecto === 'si' ? 'eficaz' : r.efecto === 'algo' ? 'parcial' : 'no eficaz'})` : ''}`).join('; ')}` : '', ctl ? `control ${ctl.nivel === 'verde' ? 'completo' : ctl.nivel === 'ambar' ? 'parcial' : 'insuficiente'}` : ''].filter(Boolean)
      L.push(`- Náuseas: ${partes.join(' · ')}`)
    }
    const meals = l.meals.filter((m) => m.fraction != null || m.carb || m.macros || m.note || m.amount || m.time || m.end)
    const mode = weekMode(l, ctx)
    const kc = kcalDia(l, menuDelDia(menuActivo(backend.all('menus'))?.data, l.date))
    const nut = dayNutrition(l, mode, { cisplatin: isCisplatinDay(ctx) })
    const fh = fastingHours(l, byDate.get(addDays(l.date, -1)))
    if (meals.length) L.push(`- Comidas (${MODE_LABELS[mode].toLowerCase()}${fh != null ? `, ayuno ${fh} h` : ''}): ${meals.map((m) => { const t = mealTraffic(m, { cisplatin: isCisplatinDay(ctx), date: l.date }); const mac = m.macros ? ` [verdura ${m.macros.veg ?? '—'}/2, proteína ${m.macros.prot ?? '—'}/2, almidón ${m.macros.starch ?? '—'}/3, grasa ${m.macros.fat ? 'sí' : 'no'}]` : ''; return `${m.slot}${m.time ? ` ${m.time}` : ''}${m.end ? `–${m.end}` : ''} ${m.fraction != null ? FRACTION_LABELS[String(m.fraction)] : ''}${mac}${t ? ` ${t.level}` : ''}${m.carb ? ` HC ${m.carb}` : ''}${m.texture ? ` ${m.texture}` : ''}${m.note ? ` (${m.note})` : ''}` }).join(' · ')} → ${kc.porToma.length ? `≈ ${kc.total} kcal estimadas${kc.previsto != null ? ` de ${kc.previsto} previstas en el menú` : ''}${kc.sinDato.length ? ` (sin contar: ${kc.sinDato.join(', ').toLowerCase()})` : ''}, ` : ''}ingesta media ${meanIntake(l.meals) != null ? Math.round(meanIntake(l.meals)! * 100) + ' %' : '—'}, perfil ${carbProfile(l.meals)}, semáforo del día ${nut.level}${nut.reasons.length ? ` (${nut.reasons.join('; ')})` : ''}`)
    const fl: string[] = []
    if (l.fluids_total_ml != null) fl.push(`total ${l.fluids_total_ml} ml`)
    if (l.water_ml != null) fl.push(`agua ${l.water_ml}`)
    if (l.seawater_ml != null) fl.push(`agua de mar ${l.seawater_ml}`)
    if (l.broth_cups) fl.push(`caldo ${l.broth_cups} medias tazas`)
    if (l.extra?.infusion_cups) fl.push(`infusiones ${l.extra.infusion_cups} medias tazas`)
    if (fl.length) L.push(`- Líquidos: ${fl.join(' · ')}`)
    const plabel = (k: string) => PREVENTIVE.find((p) => p.key === k)?.label ?? k
    const prevDone = Object.entries(l.preventive).filter(([, v]) => v === true).map(([k]) => plabel(k))
    const prevNo = Object.entries(l.preventive).filter(([, v]) => v === 'x').map(([k]) => plabel(k))
    const prevNp = Object.entries(l.preventive).filter(([, v]) => v === 'np').map(([k]) => plabel(k))
    if (prevDone.length) L.push(`- Preventivos hechos: ${prevDone.join('; ')}`)
    if (prevNo.length) L.push(`- Preventivos NO hechos: ${prevNo.join('; ')}`)
    if (prevNp.length) L.push(`- Preventivos que no precisaba: ${prevNp.join('; ')}`)
    const dayIntakes = intakes.filter((i) => i.date === l.date)
    const given = dayIntakes.filter((i) => i.taken || i.status === 'dada')
    const notGiven = dayIntakes.filter((i) => i.status === 'no_dada')
    const np = dayIntakes.filter((i) => i.status === 'no_precisa')
    if (given.length) L.push(`- Tomas dadas: ${given.map((i) => `${pname(i.product_id)} (${i.moment})`).join(', ')}`)
    if (notGiven.length) L.push(`- Tomas NO dadas: ${notGiven.map((i) => `${pname(i.product_id)} (${i.moment}${i.reason ? `: ${i.reason}` : ''})`).join(', ')}`)
    if (np.length) L.push(`- Tomas que no precisaba: ${np.map((i) => `${pname(i.product_id)} (${i.moment})`).join(', ')}`)
    const sl: string[] = []
    if (l.sleep_start && l.sleep_end) sl.push(`${l.sleep_start}–${l.sleep_end}`)
    if (l.wakeups != null) sl.push(`${l.wakeups} despertares${l.wakeup_cause ? ` (${l.wakeup_cause})` : ''}`)
    const sy = l.extra?.sync ?? {}
    const lt = (k: keyof typeof sy, label: string) => (l[k] ? `${label}${sy[k]?.time ? ` ${sy[k]!.time}` : ''}${sy[k]?.minutes ? ` ${sy[k]!.minutes} min` : ''}` : '')
    const light = [lt('ir_morning', 'IR mañana'), lt('ir_night', 'IR noche'), lt('glasses', 'gafas'), lt('daylight_morning', 'luz mañana'), lt('daylight_afternoon', 'luz tarde'), lt('sun_exposure', 'sol')].filter(Boolean)
    if (light.length) sl.push(light.join(', '))
    if (sl.length) L.push(`- Sueño y luz: ${sl.join(' · ')}`)
    const act = Object.entries(l.activity).filter(([, v]) => v).map(([k]) => k)
    const fu = l.extra?.functional
    const fuTxt = fu ? [fu.stairs ? 'sube escaleras' : fu.stairs === false && 'no sube escaleras', fu.stands_alone ? 'se levanta solo' : fu.stands_alone === false && 'no se levanta solo', fu.walk_min != null && `paseo más largo ${fu.walk_min} min`, fu.falls && `caídas o golpes: ${fu.falls}`].filter(Boolean).join(', ') : ''
    const mvA = l.extra?.move_after ?? {}
    const mvN = ['desayuno', 'comida', 'cena'].filter((k) => mvA[k as 'desayuno']).length
    const noTxt = Object.entries(l.extra?.ex_no ?? {}).filter(([, m]) => m).map(([k, m]) => `${k === 'fuerza' ? 'fuerza' : 'aeróbico'} no se hizo (${m})`).join(', ')
    if (act.length || l.activity_min || l.steps || fuTxt || mvN || noTxt) L.push(`- Actividad: ${act.join(', ')}${l.activity_min ? ` · ${l.activity_min} min` : ''}${l.steps ? ` · ${l.steps} pasos` : ''}${mvN ? ` · se movió después de ${mvN} de 3 comidas` : ''}${noTxt ? ` · ${noTxt}` : ''}${fuTxt ? ` · capacidad funcional: ${fuTxt}` : ''}`)
    const cir = pasosHechos(l.extra?.circuito) ? resumenCircuito(l.extra?.circuito) : ''
    const aEj = alertasEjercicio(l)
    const ejTxt = [cir, l.extra?.respiracion?.min ? `respiración ${l.extra.respiracion.min} min` : '', ...aEj.rojo, ...aEj.ambar].filter(Boolean).join(' · ')
    if (ejTxt) L.push(`- Plan de la entrenadora: ${ejTxt}`)
    const ev = events.filter((e) => e.start_at.slice(0, 10) === l.date)
    if (ev.length) L.push(`- Agenda: ${ev.map((e) => `${e.title} (${e.type}, ${e.status})`).join('; ')}`)
    const td = todos.filter((t) => t.done_at!.slice(0, 10) === l.date)
    if (td.length) L.push(`- Pendientes resueltos: ${td.map((t) => t.title).join('; ')}`)
    if (l.notes) L.push(`- Notas: ${l.notes}`)
    L.push('')
  }
  const missing = []
  for (let d = from; d <= to; d = addDays(d, 1)) if (!byDate.has(d)) missing.push(d)
  if (missing.length) L.push(`Días sin registro: ${missing.join(', ')}`)
  L.push('')
  L.push('## 4. Analíticas (evolución por parámetro)')
  if (!panels.length) L.push('Sin analíticas en el período.')
  else {
    L.push('| Parámetro | ' + panels.map((p) => p.date).join(' | ') + ' | Rango |')
    L.push('|---|' + panels.map(() => '---').join('|') + '|---|')
    const keys = Array.from(new Set(results.filter((r) => panels.some((p) => p.id === r.panel_id)).map((r) => r.analyte)))
    for (const k of keys) {
      const cells = panels.map((p) => { const r = results.find((x) => x.panel_id === p.id && x.analyte === k); if (!r) return '—'; const flag = r.ref_low != null && r.value < r.ref_low ? ' ↓' : r.ref_high != null && r.value > r.ref_high ? ' ↑' : ''; return `${r.value}${flag}` })
      const any = results.find((x) => x.analyte === k && panels.some((p) => p.id === x.panel_id))
      L.push(`| ${ANALYTES.find((a) => a.key === k)?.label ?? k} (${any?.unit ?? ''}) | ${cells.join(' | ')} | ${any?.ref_low ?? '—'}–${any?.ref_high ?? '—'} |`)
    }
  }
  if (organ.length) { L.push(''); L.push('Pruebas de órgano: ' + organ.map((o) => `${o.type} ${o.date}: ${o.result ?? ''}`).join('; ')) }
  if (micro.length) { L.push(''); L.push('Tests de microbiota: ' + micro.map((m) => `${m.date} (${m.lab_name ?? ''}): ${m.results.map((r) => `${r.name} ${r.value}${r.flag ? ` [${r.flag}]` : ''}`).join(', ')}`).join('; ')) }
  L.push('')
  L.push('## 5. Ejercicio, emocional y cuidadora')
  for (const s of sessions) L.push(`- ${s.date} ${s.kind === 'fuerza' ? 'fuerza' : 'aeróbico'}: ${s.exercises.map((e) => s.kind === 'fuerza' ? `${e.name} (${resumenEjercicio(e)})` : `${e.name}${e.hr ? ` · ${e.hr} pulsaciones` : ''}`).join(', ')}${s.minutes ? ` · ${s.minutes} min` : ''}${s.intensity ? ` · ${s.intensity === 'costo' ? 'le costó' : s.intensity}` : ''}`)
  for (const w of weeklyChild) L.push(`- Semana ${w.week_start} (niño): ánimo ${w.mood ?? '—'}/5 · emociones ${Object.entries(w.emotions).filter(([, v]) => v > 0).map(([k, v]) => `${k} ${v}`).join(', ')} · imagen corporal ${w.body_image ?? '—'} · psicóloga ${w.psych_session ? 'sí' : 'no'} · amigos ${w.friends_contact ?? '—'}${w.decided ? ` · decidió: ${w.decided}` : ''}`)
  for (const w of weeklyCg) L.push(`- Semana ${w.week_start} (cuidador/a): Zarit ${w.zarit.reduce((a, b) => a + (b ?? 0), 0)}/28 · relevo ${w.relief ? 'sí' : 'no'} · tiempo propio ${w.self_time ? 'sí' : 'no'}${w.hardest ? ` · lo más difícil: ${w.hardest}` : ''}`)
  L.push('')
  L.push('## 6. Resumen numérico del período')
  const n = logs.length
  const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null)
  L.push(`- Días registrados: ${n} de ${Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86400000) + 1}`)
  L.push(`- Días con Tª ≥ 38 °C: ${logs.filter((l) => (l.temp_max ?? 0) >= 38).length} · semáforo rojo: ${logs.filter((l) => { const c = cycleContext(cycles, l.date); return dailyTraffic(l, [], c, symptomsForToday(c, diagnoses)).level === 'rojo' }).length} días`)
  const wts = backend.all('weights').filter((w) => inRange(w.at.slice(0, 10))).sort((a, b) => a.at.localeCompare(b.at))
  L.push(`- Peso: ${[...logs.filter((l) => l.weight != null).map((l) => `${l.date.slice(5)} ${l.weight}`), ...wts.map((w) => `${w.at.slice(5, 10)} ${w.kg} (${w.source})`)].join(', ') || '—'}`)
  L.push(`- Ingesta media: ${avg(logs.map((l) => meanIntake(l.meals)).filter((x): x is number => x != null).map((x) => x * 100)) ?? '—'} % · líquidos medios: ${avg(logs.map((l) => l.fluids_total_ml).filter((x): x is number => x != null)) ?? '—'} ml`)
  L.push(`- Dolor medio: ${avg(logs.map((l) => l.pain_max).filter((x): x is number => x != null)) ?? '—'} · despertares medios: ${avg(logs.map((l) => l.wakeups).filter((x): x is number => x != null)) ?? '—'} · actividad media: ${avg(logs.map((l) => l.activity_min).filter((x): x is number => x != null)) ?? '—'} min`)
  const symCount: Record<string, number> = {}
  for (const l of logs) for (const [k, v] of Object.entries(l.symptoms)) if (v > 0) symCount[k] = (symCount[k] ?? 0) + 1
  L.push(`- Síntomas más frecuentes (días): ${Object.entries(symCount).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${sym(k)} ${v}`).join(', ') || '—'}`)
  const pend = questions.filter((q) => q.status === 'pendiente')
  if (pend.length) { L.push(''); L.push('## 7. Preguntas pendientes para el equipo'); for (const q of pend) L.push(`- [${q.professional}] ${q.question}`) }
  // 0.31.0 · Pautas vigentes del equipo (las apuntadas y las respuestas a preguntas), para que la IA no proponga lo contrario.
  const pautas = backend.all('guidelines').filter((g) => g.active !== false).sort((a, b) => a.date.localeCompare(b.date))
  const resp = questions.filter((q) => q.status === 'respondida')
  if (pautas.length || resp.length) {
    L.push(''); L.push('## 8. Pautas vigentes del equipo')
    for (const g of pautas) L.push(`- ${g.date} · [${g.professional}] (${g.source}) ${g.title}${g.detail ? ` — ${g.detail.replace(/\s+/g, ' ')}` : ''}`)
    for (const q of resp) L.push(`- ${q.answered_at ?? ''} · [${q.professional}] Respuesta a «${q.question}»: ${(q.answer ?? '').replace(/\s+/g, ' ')}`)
  }
  return L.join('\n')
}
export function exportAiReport(from: string, to: string) {
  download(`informe_ia_${from}_${to}.md`, buildAiReport(from, to), 'text/markdown')
  markExported()
}
