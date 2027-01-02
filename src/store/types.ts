// Tipos de datos de la app. Reflejan 1:1 el esquema SQL de supabase/schema.sql.

export interface BaseRow {
  id: string
  patient_id: string
  created_at: string
  created_by: string
  updated_at: string
  updated_by: string
  deleted_at?: string | null
}

export interface Patient extends Omit<BaseRow, 'patient_id'> {
  name: string
  birth_year?: number | null
  hospital?: string
  phone_oncology?: string
  phone_emergency?: string
  catheter_type?: string
  catheter_since?: string
  catheter_last_dressing?: string | null
  catheter_dressing_days?: number | null
  bsa_m2?: number | null
  protocol?: string
  /** Día 1 del tratamiento (primera quimio). Sirve para calcular la semana del protocolo. */
  protocol_start?: string | null
  arm?: string
  pgp?: string
  necrosis_pct?: number | null
  /** Micciones habituales al día (para el informe: «menos de lo habitual»). */
  usual_voids?: number | null
  /** Ventana «Cirugía» del semáforo de suplementos (0.35.0): desde este día… */
  surgery_from?: string | null
  /** …hasta el alta (incluida). Vacío = sigue abierta hasta que se apunte el alta. */
  surgery_to?: string | null
  load_limits?: string
  notes?: string
}

export interface Profile {
  id: string
  name: string
  email?: string
  color?: string
}

/** Hallazgo medible tomado de un informe (nódulo, lesión, adenopatía…). */
export interface Finding {
  date: string // fecha del informe
  name: string // p. ej. "Nódulo pulmonar"
  location?: string // p. ej. "lóbulo superior derecho"
  size_mm?: number | null
  count?: number | null
  source?: string // informe del que sale (TAC, PET-TAC…)
  notes?: string
  /** 0.43.0 · Lo que dice el informe de esta lesión respecto al estudio anterior
   *  (tiene prioridad sobre la resta de milímetros en la tabla comparativa). */
  verdict?: FindingVerdict
}
export type FindingVerdict = 'disminuye' | 'igual' | 'aumenta' | 'nueva' | 'no_visto'

export type DiagnosisKind = 'principal' | 'metastasis' | 'complicacion' | 'infeccion' | 'otro'
export type DiagnosisStatus = 'activo' | 'resuelto'
export interface Diagnosis extends BaseRow {
  name: string
  kind: DiagnosisKind
  date: string
  confirmed_by?: string
  status: DiagnosisStatus
  status_date?: string
  watch_signs: string[]
  treatment_ref?: string
  evolution: { date: string; text: string; by: string }[]
  findings?: Finding[]
}

export type MedRoute = 'oral' | 'sc' | 'im' | 'iv'
export interface MedRow {
  name: string
  mg?: string
  posology?: string
  reason?: string
  route?: MedRoute
  nausea?: 0 | 1 | 2 | 3
  sufficient?: 'si' | 'parcial' | 'no'
  /** 0.41.1 · Fila del protocolo antiemético marcada como corticoide intravenoso (avisa en la portada). */
  corticoid?: boolean
}

export type Drug = 'MTX' | 'CDDP' | 'ADM' | 'HDIFO' | 'MTP' | 'OTRO'
export interface Cycle extends BaseRow {
  number: number
  protocol_week?: number | null
  drugs: Drug[]
  planned_date: string
  start_at?: string | null
  end_at?: string | null
  planned_dose?: string
  actual_dose?: string
  actual_dose_mg_m2?: Record<string, number>
  delay_days?: number | null
  delay_reason?: string
  admission_at?: string | null
  discharge_at?: string | null
  fasting_last_meal_at?: string | null
  /** 0.45.0 · Analítica de control del ciclo: hora de la extracción y última comida antes (¿glucemia en ayunas?). */
  lab_draw_at?: string | null
  lab_last_meal_at?: string | null
  infusion_meds?: string
  corticoid_iv: boolean
  corticoid_detail?: string
  rescue?: {
    substance?: string
    start?: string
    end?: string
    dose?: string
    posology?: string
    reason?: string
    mtx24?: number | null
    mtx48?: number | null
    mtx72?: number | null
  }
  /** Protocolo antiemético: filas Nombre · mg · Posología · Intensidad de náusea · ¿Fue suficiente? · ¿Corticoide IV? */
  antiemetic?: { items?: MedRow[]; drug?: string; scheme?: string; sufficient?: 'si' | 'parcial' | 'no' }
  /** Bolsa JSON de medicación: durante la perfusión y entre quimio y quimio. */
  other_meds?: { infusion?: MedRow[]; between?: MedRow[]; oral_alopatico?: string; oral_suplemento?: string; iv?: string }
  drug_watch?: Record<string, string> // observaciones específicas por fármaco
  mtp?: { given?: boolean; reaction?: string }
  procedure?: { type?: 'cirugia' | 'radioterapia' | 'otro'; date?: string; notes?: string }
  notes?: string
}

export type FeverCause = 'cateter' | 'respiratorio' | 'orina' | 'tripa' | 'perfusion' | 'sin_foco' | 'otro'
export type Fraction = 0 | 0.1 | 0.25 | 0.5 | 0.75 | 1
export type Carb = 'sin' | 'baja' | 'media' | 'alta'
export type Texture = 'normal' | 'blando' | 'triturado' | 'liquido'
export type MealSlot = 'desayuno' | 'media_manana' | 'comida' | 'merienda' | 'cena' | 'otra' | 'snack_grasa_1' | 'snack_grasa_2'
/** Estimación del plato según la pauta de la nutricionista (½ verdura · ⅓ proteína · ¼ almidón · grasas añadidas). */
export interface MealMacros {
  // Nivel de cada parte: 0 nada · 1 poca · 2 la parte que toca según la pauta del día · 3 (hidratos) más.
  // Pauta hasta el 17/10: verdura ½ · proteína ⅓ · hidratos ¼. Desde el 18/10: hidratos ½ · verdura ⅓ · proteína ⅙.
  veg?: 0 | 1 | 2
  prot?: 0 | 1 | 2
  starch?: 0 | 1 | 2 | 3
  fat?: boolean // grasa "invisible" añadida (AOVE, ghee, tahine, coco…). Se mantiene: = fat_n > 0
  /** Nº de grasas añadidas: 0 · 1 · 2 (= 2 o más). El plato cumple con 2 (decisión 27/09). */
  fat_n?: 0 | 1 | 2
  /** El almidón era resistente (cocido y enfriado: quinoa, patata, boniato, arroz). */
  resistant?: boolean
}
export interface Meal {
  slot: MealSlot
  time?: string // HH:MM · hora de empezar
  /** Hora de terminar (comidas principales, 0.33.0). */
  end?: string
  /** Lo que tocaba en el menú al marcarla (0.33.0), para que un cambio de menú no reescriba los días pasados. */
  dishes?: MenuDish[]
  /** Media mañana y media tarde: el batido de siempre (por defecto) o el snack del menú. */
  choice?: 'batido' | 'menu'
  /** Media mañana y media tarde: líquido tomado en ml (cuenta en Hidratación). Sin valor: media mañana con el
   *  batido cuenta 250 ml; media tarde, nada (0.34.3). */
  liquid_ml?: number | null
  /** Platos del menú después del primero: tomado (`si`) o no tomado (`no`). Sin marcar cuenta como tomado. */
  taken?: Record<string, 'si' | 'no' | null>
  /** Comida y cena: el postre que ha tomado, escrito por los cuidadores (cuenta sus kcal aparte). */
  dessert?: string
  /** Alimentos proteicos de la ingesta con su peso cocinado en g (la leche en ml), 0.47.0. Sin valor: en los batidos
   *  cuenta la proteína de guisante de siempre (30 g media mañana, 15 g media tarde); en las principales, nada. */
  prot?: { food: string; g: number }[]
  /** Batidos (0.48.0): lleva 1 cucharadita de aceite de coco o ghee (suma sus kcal). */
  fat_tsp?: boolean
  /** Batidos (0.48.0): lo que se añade a veces, un poco de calabaza o de boniato (suma sus kcal). */
  batido_extra?: ('calabaza' | 'boniato')[]
  fraction?: Fraction
  /** 0.51.0 · Por qué no la terminó (si no fue entera) y texto libre. */
  left_reasons?: string[]
  left_other?: string
  carb?: Carb
  texture?: Texture
  note?: string
  /** Cantidad comida (desde la 0.21.0, en lugar de la fracción del plato): número + unidad. */
  amount?: number | null
  unit?: string
  macros?: MealMacros
}
export type WeekMode = 'quimio' | 'nadir'
export interface SyncEntry { done?: boolean; time?: string; minutes?: number | null }
/** Capacidad funcional del día (antes era semanal). */
export interface FunctionalDaily {
  stairs?: boolean
  stands_alone?: boolean
  walk_min?: number | null
  falls?: string
  /** 0.37.0 · Por qué paró en el paseo más largo seguido. */
  walk_stop?: WalkStop | null
  /** 0.37.0 · Con qué ayuda camina. */
  walk_aid?: WalkAid | null
  /** 0.37.0 · Prueba de la semana: veces que se sienta y se levanta de una silla en 30 segundos. */
  sts30?: number | null
}
/** Síntoma escrito a mano (no está en el listado): 1 leve · 2 moderado · 3 intenso. */
export interface OtherSymptom { text: string; sev: 1 | 2 | 3 }
/** Gases («P2», 0.46.0): cuatro tipos según ruido y olor. */
export type GasKind = 'silencioso_sin_olor' | 'silencioso_olor' | 'ruidoso_sin_olor' | 'ruidoso_olor'
export type WalkStop = 'no_paro' | 'dolor' | 'cansancio' | 'mareo' | 'falta_aire' | 'otro'
export type WalkAid = 'sin_ayuda' | 'muletas' | 'andador' | 'silla'
/** Campos añadidos en la v0.4 (columna JSONB `extra`). */
export interface DailyExtra {
  mode?: WeekMode // modo manual de la semana (si no, se deduce del ciclo)
  fasting_h?: number | null // horas de ayuno tecleadas (si no, se calculan)
  infusion_cups?: number | null // infusiones manzanilla / jengibre (medias tazas)
  sync?: Partial<Record<'ir_morning' | 'ir_night' | 'glasses' | 'daylight_morning' | 'daylight_afternoon' | 'sun_exposure', SyncEntry>>
  functional?: FunctionalDaily // capacidad funcional del día
  /** 0.37.0 · Esfuerzo percibido del día (0–10, escala de caras): cuánto le ha costado lo más duro que ha hecho. */
  effort?: number | null
  symptoms_ok?: boolean // revisado: hoy no hay síntomas que marcar
  /** Color de las flemas del día (solo si se ha marcado el síntoma). */
  phlegm_color?: PhlegmColor | null
  /** Motivo de la fiebre (solo si se ha marcado el síntoma «Fiebre o escalofríos»). */
  fever_cause?: FeverCause | null
  /** Texto libre cuando el motivo es «otro». */
  fever_cause_other?: string | null
  /** 0.42.0 · Otros síntomas que no están en la lista, escritos por la familia, con su intensidad. Siempre salen como «a vigilar». */
  other_symptoms?: OtherSymptom[]
  /** Vómitos del día, uno por episodio, con hora y tipo. */
  vomits?: VomitEpisode[]
  /** No retiene ni líquidos (criterio de vómitos intensos). */
  vomit_no_liquids?: boolean
  /** 0.65.0 · Ingreso: sueros + perfusión de las últimas 24 h (ml), dato de la mañana. La orina va en `urine_ml`. */
  iv_ml?: number | null
  /** 0.65.0 · De dónde salen sueros y orina de 24 h. */
  liq_src?: 'enfermeria' | 'familia' | null
  /** Medidas que hoy no se han podido obtener (no es que falten por no apuntarlas). */
  not_measured?: Partial<Record<'temp' | 'urine' | 'urine_ml' | 'urine_ph', boolean>>
  /** Constantes por momento del día: temperatura y tensión arterial. */
  vitals?: Partial<Record<VitalSlot, VitalEntry>>
  /** Se ha movido después de cada comida («snacks de movimiento», pauta de IMOHE). */
  move_after?: Partial<Record<'desayuno' | 'comida' | 'cena', boolean>>
  /** Minutos de otras actividades (juego, fisio, en cama) (0.32.0). */
  other_min?: number | null
  /** «Hoy no se ha hecho» con el motivo, por tipo de sesión (0.32.0). */
  ex_no?: Partial<Record<'fuerza' | 'aerobico', string>>
  /** Ejercicios de la mano (dedos y luego bola): ✓ por ronda, clave = hora «09»…«20» (0.38.1). */
  mano?: Partial<Record<string, boolean>>
  /** Gases del día («P2», 0.46.0): cuántos de cada tipo. No es obligatorio: si no se apunta nada, no cuenta. */
  gases?: Partial<Record<GasKind, number | null>>
  /** 0.51.0 · Otros signos de las heces del día. */
  stool_signs?: Partial<Record<'mocos' | 'restos' | 'flotan' | 'urgencia' | 'explosiva' | 'fuerza', boolean>>
  /** 0.51.0 · Distensión abdominal: desde qué hora; zonas de dolor de tripa (derecha/izquierda del niño). */
  distension?: { level?: number | null; from?: string | null; zones?: ('sup_der' | 'sup_izq' | 'inf_der' | 'inf_izq' | 'difuso')[]; meals?: string[]; food?: string | null }
  /** 0.51.0 · Otros signos de la digestión. */
  digest?: Partial<Record<'eructos' | 'ardor' | 'ruidos' | 'retortijones' | 'hipo' | 'lleno_pronto', boolean>>
  /** 0.51.0 · Hambre del día: 0 sin hambre · 1 poca · 2 normal · 3 mucha. */
  hunger?: 0 | 1 | 2 | 3 | null
  /** 0.51.0 · Signos de la boca. */
  mouth?: Partial<Record<'sangrado' | 'boqueras' | 'herpes' | 'llagas' | 'lengua_pastosa' | 'boca_pastosa' | 'mal_aliento' | 'lengua_blanca' | 'dolor_tragar' | 'sabor' | 'mocos', boolean>>
  /** 0.51.0 · Signos de la piel y dónde. */
  skin?: Partial<Record<string, boolean>>
  skin_where?: string | null
  skin_other?: string | null
  /** 0.51.0 · Uñas: `sin_cambios` = no hay nada. */
  nails?: Partial<Record<'sin_cambios' | 'quebradizas' | 'manchas_blancas' | 'lineas_horizontales' | 'lineas_verticales', boolean>>
  /** Tipo de Bristol de cada deposición del día, en orden (0.28.0). */
  stools?: { bristol?: number | null }[]
  /** Registro de náuseas (0.25.0): escala de caras 0-10 por momento, impacto, arcadas y rescates. */
  nausea?: NauseaDia
  /** 0.55.0 · Circuito de la entrenadora hecho ese día. */
  circuito?: CircuitoDia
  /** 0.55.0 · Visto bueno (o bloqueo) de los saltos: vale el último apuntado. */
  saltos_ok?: SaltosOk
  /** 0.55.0 · Respiración 4·4·4 (o 4·2·4): minutos del día. */
  respiracion?: { min?: number; aguanta?: 2 | 4; momento?: 'luz_roja' | 'tras_ejercicio' | 'dormir' | null }
  /** 0.54.0 · Se usó «Igual que ayer» en Signos y síntomas: de qué día se copió y a qué hora. */
  igual_que_ayer?: { from: string; at: string } | null
}

/** 0.60.0 · Ejercicio al aire libre, escrito a mano. */
export interface EjercicioLibre {
  tipo: 'fuerza' | 'aerobico'
  nombre: string
  series?: number | null
  reps?: number | null
  kg?: number | null
  min?: number | null
  pulso?: number
  descanso?: number
  pulso_desc?: number
}
export interface CircuitoDia {
  tipo: 'sandwich' | 'aire'
  /** Pulso en reposo antes de empezar. */
  reposo?: number | null
  /** Cómo está antes (claves de ANTES en domain/circuito) o `nada`. */
  antes?: Record<string, boolean>
  /** Pasos hechos del sándwich: minutos en la bici, 'abd' = abdominales en su lugar, true = hecho. */
  pasos?: Record<number, number | true | 'abd'>
  /** Nombre de cada máquina, por paso. */
  nombres?: Record<number, string>
  /** En cuánto bajó de 120 tras cada bici: 0 <1 min · 1 1–1½ · 2 1½–2 · 3 no bajó. */
  recupera?: Record<number, number>
  /** Ejercicios del circuito al aire libre. */
  aire?: Record<string, boolean>
  /** 0.60.0 · Aire libre, escrito a mano (sustituye a `aire`, que queda para los días antiguos). */
  libre?: EjercicioLibre[]
  despues?: Record<string, boolean>
  /** 0.59.0 · Pulso (ppm) justo al acabar cada bloque del sándwich. */
  pulso?: Record<number, number>
  /** 0.59.0 · Descanso tras cada bloque, en segundos (0 = sin descanso). */
  descanso?: Record<number, number>
  /** 0.59.0 · Pulso (ppm) al acabar ese descanso. */
  pulso_desc?: Record<number, number>
  /** 0.59.0 · Aire libre: descanso entre ejercicios, en segundos. */
  descanso_aire?: number | null
  /** 0.59.0 · Cómo termina la sesión: pulso al terminar, pulso a los 2 min y fatiga 0-10. */
  pulso_fin?: number | null
  pulso_fin2?: number | null
  fatiga_fin?: number | null
  /** Hora a la que se guardó. */
  guardado?: string
}
export interface SaltosOk { quien: string; fecha: string; bloqueado?: boolean }

export type NauseaEfecto = 'si' | 'algo' | 'no'
/** Dosis extra de antiemético (a demanda) y si ha funcionado a la hora. */
export interface NauseaRescate { time: string; med: string; efecto?: NauseaEfecto | null }
export interface NauseaDia {
  /** Escala de caras 0-10 (la señala el niño) por momento del día. */
  score?: Partial<Record<VitalSlot, number | null>>
  /** ¿Le ha impedido comer o beber? 0 nada · 1 algo · 2 mucho. */
  impide?: 0 | 1 | 2 | null
  /** Empezó antes de la quimio o al llegar al hospital (náusea anticipatoria). */
  anticipatoria?: boolean
  /** Arcadas sin vómito (nº). */
  arcadas?: number | null
  desencadenantes?: string[]
  rescates?: NauseaRescate[]
}

export type PreventiveMark = boolean | 'x' | 'np'
export type PhlegmColor = 'transparente' | 'amarillo' | 'verde' | 'rojo'
export type VomitKind = 'alimentario' | 'acuoso' | 'bilioso' | 'sangre' | 'posos' | 'escopetazo' | 'fecaloideo' | 'espumoso'
export interface VomitEpisode { time: string; kind?: VomitKind | null; note?: string }

export type VitalSlot = 'manana' | 'tarde' | 'noche'
export interface VitalEntry {
  temp?: number | null
  sys?: number | null // tensión sistólica (la alta)
  dia?: number | null // tensión diastólica (la baja)
  pulse?: number | null
  spo2?: number | null // saturación de oxígeno (%)
}

export interface DailyLog extends BaseRow {
  date: string // YYYY-MM-DD
  location?: 'casa' | 'ingreso' | 'hospital_dia' | 'urgencias'
  temp_max?: number | null
  weight?: number | null
  height_cm?: number | null
  urine_color?: number | null // 1-6
  urine_amount?: 'menos' | 'normal' | 'mas' | null
  urine_count?: number | null
  urine_ml?: number | null
  urine_ph?: number | null
  stools_n?: number | null
  bristol?: number | null
  stool_color?: 'normal' | 'marron_claro' | 'amarillo' | 'oscuro' | 'sangre' | 'palido' | 'verdoso' | null
  pain_max?: number | null
  pain_location?: string
  fatigue?: number | null // 0-4
  symptoms: Record<string, number> // clave → 0..3
  mood_child?: number | null // 1-5
  /** true = hecho · 'x' = no hecho · 'np' = no precisa · ausente = sin marcar. */
  preventive: Record<string, PreventiveMark>
  meals: Meal[]
  fluids_total_ml?: number | null
  water_ml?: number | null
  seawater_ml?: number | null
  broth_cups?: number | null
  sleep_start?: string | null
  sleep_end?: string | null
  wakeups?: number | null
  wakeup_cause?: string
  nap_min?: number | null
  ir_morning?: boolean
  ir_night?: boolean
  glasses?: boolean
  daylight_morning?: boolean
  daylight_afternoon?: boolean
  sun_exposure?: boolean
  activity: Record<string, boolean>
  activity_min?: number | null
  steps?: number | null
  notes?: string
  extra?: DailyExtra
}

export type WeightSource = 'inbody' | 'hospital' | 'casa'
export interface WeightEntry extends BaseRow {
  at: string // fecha y hora (datetime-local)
  kg: number
  height_cm?: number | null
  source: WeightSource
  muscle_kg?: number | null
  fat_pct?: number | null
  water_pct?: number | null
  notes?: string
}

export type ProductBlock = 'hospital' | 'alopatico' | 'sup_ciclo' | 'sup_fuera'
export type Traffic = 'verde' | 'ambar' | 'rojo'
export type Moment = 'ayunas' | 'manana' | 'media_manana' | 'comida' | 'media_tarde' | 'cena' | 'dormir'
export interface Product extends BaseRow {
  name: string
  block: ProductBlock
  composition?: string
  dose?: string
  moments: Moment[]
  start_date?: string
  end_date?: string | null
  end_reason?: string
  prescribed_by?: string
  lab?: string // laboratorio / marca
  traffic: { mtx?: Traffic; cddp_adm?: Traffic; nadir?: Traffic; infusion?: Traffic; cirugia?: Traffic }
  traffic_reason?: string
  notes?: string
  /** Al retirarlo: ¿qué tal fue? (para el registro de anteriores) */
  outcome?: 'funciono' | 'parcial' | 'no_funciono' | 'no_se'
  outcome_notes?: string
  /** Vía de administración (medicación del hospital). */
  route?: MedRoute | null
  /** Solo algunos días de la semana (0 = domingo … 6 = sábado). Vacío/nulo = todos. */
  weekdays?: number[] | null
  /** Empezar N días después de la última quimio (p. ej. ginseng a los 5 días). */
  after_chemo_days?: number | null
  /** Solo si… (p. ej. «hay fatiga»). */
  condition?: string | null
}

/** Estado de una toma: dada · no dada (molestias, no quiso…) · no precisa. */
export type IntakeStatus = 'dada' | 'no_dada' | 'no_precisa'
export interface Intake extends BaseRow {
  product_id: string
  date: string
  moment: Moment
  /** true solo si está dada (se mantiene por compatibilidad; manda `status`). */
  taken: boolean
  status?: IntakeStatus | null
  /** Motivo cuando no se ha dado. */
  reason?: string | null
}

export interface LabPanel extends BaseRow {
  date: string
  context?: 'rutina' | 'pre_ciclo' | 'urgencia' | 'ingreso' | 'otro'
  lab_name?: string
  notes?: string
}
export interface LabResult extends BaseRow {
  panel_id: string
  analyte: string
  value: number
  unit?: string
  ref_low?: number | null
  ref_high?: number | null
}
export interface OrganTest extends BaseRow {
  type: 'fevi' | 'audiometria' | 'tubular' | 'otro'
  date: string
  result?: string
  next_date?: string | null
  notes?: string
}
export interface MicrobiomeTest extends BaseRow {
  date: string
  lab_name?: string
  test_type?: string
  results: { name: string; value: string; unit?: string; ref?: string; flag?: 'bajo' | 'normal' | 'alto' }[]
  notes?: string
}

export type EventType =
  | 'ingreso' | 'hospital_dia' | 'consulta' | 'prueba' | 'extraccion' | 'resultado'
  | 'mifamurtida' | 'cura_cateter' | 'cita_equipo' | 'fisio' | 'otro'
export type EventStatus = 'previsto' | 'realizado' | 'pospuesto' | 'cancelado'
export interface CalendarEvent extends BaseRow {
  type: EventType
  title: string
  start_at: string
  all_day: boolean
  place?: string
  companion?: string
  professional?: string
  notes?: string
  status: EventStatus
  expected_result_date?: string | null
  parent_id?: string | null
}

export type Priority = 'normal' | 'importante' | 'urgente'
export interface Todo extends BaseRow {
  title: string
  pillar?: string
  assignees: string[]
  /** Día en el que toca hacerla (lo que sale en «Hoy»). */
  do_date?: string | null
  due_date?: string | null
  priority: Priority
  origin: 'manual' | 'alerta' | 'calendario' | 'semaforo' | 'cuidadora'
  status: 'pendiente' | 'hecho'
  done_at?: string | null
  done_by?: string | null
  notes?: string
  /** 0.64.0 · A qué profesional se le consulta (opcional). Con profesional, la respuesta se ve también en «Pautas». */
  professional?: Professional | null
  /** 0.64.0 · Día en que se trasladó al profesional: mientras siga pendiente, está «esperando respuesta». */
  waiting_since?: string | null
  /** 0.64.0 · La respuesta o el resultado, quién lo dijo y cuándo. */
  answer?: string | null
  answered_by?: string | null
  answered_at?: string | null
  /** 0.64.0 · Pregunta de «Preguntas al equipo» de la que sale este pendiente («Pasar a pendiente»). */
  question_id?: string | null
}
/** Columnas de `todos` añadidas en la 0.64.0 (migracion-v064-pendientes.sql). */
export const TODO_NUEVAS = ['professional', 'waiting_since', 'answer', 'answered_by', 'answered_at', 'question_id'] as const

export const PROFESSIONALS = [
  'Oncología tradicional', 'Oncología integrativa', 'Nutricionista', 'Psicóloga',
  'Entrenador', 'Biohacker', 'Digestivo-Microbiota',
] as const
export type Professional = (typeof PROFESSIONALS)[number]
export interface Question extends BaseRow {
  professional: Professional
  question: string
  pillar?: string
  status: 'pendiente' | 'respondida'
  answer?: string
  answered_by?: string
  answered_at?: string | null
}

/** 0.31.0 · Pautas: lo que nos dicen los profesionales fuera de las preguntas
 *  (un email, una sesión privada, una consulta…). Las respuestas a las preguntas siguen en `questions`
 *  y se ven también en este apartado, sin apuntarlas dos veces. */
export const GUIDELINE_SOURCES = [
  { key: 'email', label: 'Email', ico: '✉️' },
  { key: 'sesion', label: 'Sesión privada', ico: '🧑‍⚕️' },
  { key: 'consulta', label: 'Consulta en el hospital', ico: '🏥' },
  { key: 'mensaje', label: 'Mensaje o llamada', ico: '📱' },
  { key: 'otro', label: 'Otro', ico: '📝' },
] as const
export type GuidelineSource = (typeof GUIDELINE_SOURCES)[number]['key']
export interface Guideline extends BaseRow {
  date: string // cuándo nos lo dijeron
  professional: Professional
  who?: string // nombre de la persona (p. ej. «Sofía»)
  source: GuidelineSource
  title: string // la pauta en una línea: qué hay que hacer
  detail?: string // el texto completo, o lo que se copió del email
  pillar?: string
  active: boolean // false = ya no se aplica (la sustituyó otra o terminó)
}

export interface WeeklyChild extends BaseRow {
  week_start: string
  mood?: number | null
  emotions: Record<string, number>
  body_image?: number | null
  psych_session?: boolean
  friends_contact?: 'no' | 'presencial' | 'video' | 'mensajes'
  decided?: string
  notes?: string
}
export interface WeeklyCaregiver extends BaseRow {
  week_start: string
  user_id: string
  zarit: number[] // 7 ítems 0-4
  relief?: boolean
  self_time?: boolean
  hardest?: string
}
export interface CaregiverDaily extends BaseRow {
  date: string
  user_id: string
  sleep_h?: number | null
  ate_ok?: boolean | null
  tired?: number | null // 1-5
}
export interface ExerciseSerie { reps?: number | null; kg?: number | null; done?: boolean }
export interface ExerciseItem {
  name: string
  /** Resumen (series hechas, repeticiones y carga de la primera): lo leen los informes antiguos. */
  sets?: number
  reps?: number
  load?: string
  series?: ExerciseSerie[]
  note?: string
  /** 0.55.0 · Lo puso el circuito de la entrenadora (no se escribió a mano). */
  circuito?: boolean
  /** Aeróbico: pulsaciones medias. */
  hr?: number | null
}
export interface ExerciseSession extends BaseRow {
  date: string
  kind: 'fuerza' | 'aerobico'
  /** Fuerza: un elemento por ejercicio, con sus series (0.32.0). Aeróbico: la actividad (bici, nadar…). */
  exercises: ExerciseItem[]
  minutes?: number | null
  /** Aeróbico: ligera / moderada / costo. Fuerza: facil / bien / costo. */
  intensity?: 'ligera' | 'moderada' | 'costo' | 'facil' | 'bien'
  notes?: string
}
export interface FunctionalWeekly extends BaseRow {
  week_start: string
  stairs?: boolean
  walk_min?: number | null
  stands_alone?: boolean
  falls?: string
}

export interface ExposuresWeekly extends BaseRow {
  week_start: string
  items: Record<string, boolean>
  notes?: string
}
export type Safety = 'verde' | 'ambar' | 'rojo'
export interface Practice extends BaseRow {
  name: string
  safety: Safety
  safety_reason?: string
  authorized_by?: string
  active: boolean
  notes?: string
}
export interface PracticeLog extends BaseRow {
  date: string
  practice_id: string
}

export interface Tables {
  patients: Patient
  profiles: Profile
  diagnoses: Diagnosis
  cycles: Cycle
  daily_logs: DailyLog
  products: Product
  intakes: Intake
  lab_panels: LabPanel
  lab_results: LabResult
  organ_tests: OrganTest
  microbiome_tests: MicrobiomeTest
  calendar_events: CalendarEvent
  todos: Todo
  questions: Question
  weekly_child: WeeklyChild
  weekly_caregiver: WeeklyCaregiver
  caregiver_daily: CaregiverDaily
  exercise_sessions: ExerciseSession
  functional_weekly: FunctionalWeekly
  exposures_weekly: ExposuresWeekly
  practices: Practice
  practice_log: PracticeLog
  weights: WeightEntry
  guidelines: Guideline
  menus: MenuRow
  push_subscriptions: PushSubscriptionRow
  avisos: AvisoRow
}
/** Menú de la nutricionista (0.33.0). Vive en la base de datos, nunca en el código (el repositorio es público). */
/** `g` (0.48.0): gramos de alimento proteico de una ración, en cocinado («proteína total»). */
export interface MenuDish { id: string; n: string; k?: number; p?: { veg?: number; prot?: number; hid?: number }; g?: number }
export interface MenuPlato {
  nombre: string
  /** Kilocalorías estimadas de una ración. */
  kcal?: number
  /** Parte de las kcal que es verdura, proteína e hidratos (0-1); el resto es grasa, salsas, lácteos… */
  partes?: { veg?: number; prot?: number; hid?: number }
  favorito?: boolean
  estimado?: boolean
  /** 0.48.0 · Proteína total de una ración: gramos de carne, pescado, marisco, huevo, leche, queso, yogur y jamón,
   *  en cocinado (sale de la receta). Sin valor: el plato no suma proteína. */
  prot_g?: number
}
/** Un plato del menú: su id o, si se turna por semanas, el id y la semana (1 o 2). */
export type MenuRef = string | { id: string; semana?: number }
export interface MenuData {
  huma_menu: 1
  nombre: string
  /** Lunes de la semana 1 (para los platos que se turnan). */
  desde: string
  tipo: 'semana'
  horas?: Partial<Record<MealSlot, string>>
  /** Siete días, de lunes a domingo. */
  dias: Partial<Record<MealSlot, MenuRef[]>>[]
  platos: Record<string, MenuPlato>
  nota?: string
}
export interface MenuRow extends BaseRow {
  name: string
  data: MenuData
  active: boolean
}

/** 0.34.0 · Móviles con los avisos activados (uno por móvil y usuario). */
export interface PushSubscriptionRow extends BaseRow {
  user_id: string
  endpoint: string
  p256dh: string
  auth: string
  /** «iPhone», «Android»… para reconocerlo en la lista. */
  device?: string | null
  /** 0.50.0 · «cuidador» (todos los avisos) o «parte» (solo el parte de la mañana). Sin valor = cuidador. */
  perfil?: 'cuidador' | 'parte' | null
  last_ok_at?: string | null
  last_error?: string | null
}
/** 0.34.0 · Controles y avisos del día (los escribe el servidor; la app solo los lee en Evaluaciones).
 *  `area` = agua · comidas · temperatura · peso · deposiciones · registro, o `envio` (el aviso mandado). */
export interface AvisoRow extends BaseRow {
  date: string
  momento: string // '12' | '16' | '19' | 'final' | '21' | '2130' | 'ayuno11' | 'ayuno12' | 'prueba'
  area: string
  valor?: number | null
  meta?: number | null
  ok?: boolean | null
  texto?: string | null
  titulo?: string | null
  modo?: string | null
  lugar?: string | null
  enviados?: number | null
  errores?: string | null
}

export type TableName = keyof Tables
export const TABLE_NAMES = [
  'patients', 'profiles', 'diagnoses', 'cycles', 'daily_logs', 'products', 'intakes',
  'lab_panels', 'lab_results', 'organ_tests', 'microbiome_tests', 'calendar_events',
  'todos', 'questions', 'weekly_child', 'weekly_caregiver', 'caregiver_daily',
  'exercise_sessions', 'functional_weekly', 'exposures_weekly', 'practices', 'practice_log', 'weights', 'guidelines', 'menus',
  'push_subscriptions', 'avisos',
] as const satisfies readonly TableName[]

/** Tablas nuevas que necesitan un paso en Supabase. Si aún no existen, la app sigue abriendo
 *  (se ven vacías) en vez de mostrar «No se han podido cargar los datos». */
export const OPTIONAL_TABLES: readonly TableName[] = ['guidelines', 'menus', 'push_subscriptions', 'avisos']
