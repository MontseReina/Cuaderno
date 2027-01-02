-- Huma v0.64.0 · Pendientes con profesional, «esperando respuesta» y respuesta
-- Supabase → SQL Editor → New query → pegar → Run (una vez; se puede repetir sin problema).
-- Solo añade columnas vacías a la tabla de pendientes: no toca ningún dato que ya exista.
alter table todos add column if not exists professional text;
alter table todos add column if not exists waiting_since date;
alter table todos add column if not exists answer text;
alter table todos add column if not exists answered_by text;
alter table todos add column if not exists answered_at date;
alter table todos add column if not exists question_id uuid;
notify pgrst, 'reload schema';
select 'migración v0.64 (pendientes) aplicada' as resultado;
