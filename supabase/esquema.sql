-- ============================================================
-- Esquema completo de la base (Supabase / Postgres)
-- ============================================================
--
-- Monta una base NUEVA desde cero: tablas, funciones, disparadores,
-- índices, seguridad y almacenamiento. Es el único SQL del producto.
--
-- CÓMO SE CORRE
--   Supabase → tu proyecto → SQL Editor → pega TODO → Run.
--   Se puede volver a correr: no borra datos ni duplica nada.
--
-- DESPUÉS (una vez por proyecto, ver README → "Montar Supabase"):
--   1. Guardar en Vault la dirección y el secreto del motor:
--        select vault.create_secret('https://<dominio-de-la-app>/api/motor/tick', 'motor_url');
--        select vault.create_secret('<el mismo MOTOR_SECRET del .env>', 'motor_secret');
--      Sin ellos el motor no se entera al instante de que terminó una
--      llamada, pero su pulso de cada minuto la recoge igual.
--   2. Desplegar la función supabase/functions/retell-webhook.
--   3. Configurar el inicio de sesión (Site URL, Redirect URLs, correos).
--
-- La app entra con la llave service_role (solo en el servidor). Las llaves
-- públicas (anon / authenticated) no tienen ningún permiso sobre estas
-- tablas: el navegador nunca habla con la base directamente.
-- ============================================================


-- --- 1. Extensiones ---------------------------------------------------

create extension if not exists pgcrypto with schema extensions;     -- gen_random_uuid
create extension if not exists pg_net with schema extensions;       -- aviso al motor (net.http_post)
create extension if not exists supabase_vault with schema vault;    -- secretos del motor


-- --- 2. Tablas --------------------------------------------------------

-- Base de contactos, por ID del CRM del cliente.
create table if not exists public.contactos (
  crm_id                text primary key,
  nombre_completo       text not null,
  telefono_principal    text,
  telefono_2            text,
  telefono_3            text,
  datos                 jsonb not null default '{}'::jsonb,   -- los campos de config/contactos.ts
  creado_en             timestamptz not null default now(),
  actualizado_en        timestamptz not null default now()
);

-- Una fila por campaña.
create table if not exists public.campanas (
  id              uuid primary key default gen_random_uuid(),
  nombre          text not null,
  descripcion     text default '',
  creada_por      text,
  estado          text not null default 'borrador'
                  check (estado in ('borrador', 'en_espera', 'en_progreso', 'pausada', 'completada', 'cancelada')),
  tipo            text not null default 'entrega',      -- el flujo (agente) de la campaña; texto libre para agregar más
  archivo_origen  text,
  columnas        jsonb not null default '[]'::jsonb,
  historial       jsonb not null default '[]'::jsonb,   -- lanzar, pausar, cancelar… con quién y cuándo
  creada_en       timestamptz not null default now(),
  lanzada_en      timestamptz                            -- lugar en la cola: la más antigua marca primero
);

-- Los contactos de cada campaña: la fila de pendientes del motor.
create table if not exists public.campana_contactos (
  id                    uuid primary key default gen_random_uuid(),
  campana_id            uuid not null references public.campanas(id) on delete cascade,
  crm_id                text not null,
  nombre                text not null,
  telefono_principal    text not null,
  telefono_2            text,
  telefono_3            text,
  variables             jsonb not null default '{}'::jsonb,   -- lo que se le pasa al agente
  fecha_limite          date,                                  -- si ya pasó, no se le llama (la columna sale de config/variables-retell.ts)
  -- estado del motor
  estado                text not null default 'pendiente'
                        check (estado in ('pendiente', 'marcando', 'en_curso', 'completada', 'sin_respuesta', 'fallida', 'cancelado')),
  intento_actual        int  not null default 0,
  proximo_intento_en    timestamptz,                           -- null = ya terminó
  telefono_proximo      text not null default 'principal',     -- principal | telefono_2 | telefono_3
  call_id               text,                                  -- la llamada en curso o la última
  ultimo_intento        timestamptz,
  requiere_reintento    boolean not null default false,
  -- resultado
  resultado_entrega     text not null default 'sin_definir',
  motivo_no_confirmada  text,
  palabra_clave         text,
  duracion_segundos     int,
  transcripcion         text,
  estado_seguimiento    text not null default 'sin_seguimiento',
  notas                 text,
  creado_en             timestamptz not null default now(),
  actualizado_en        timestamptz not null default now(),    -- el refresco por cambios lee esto
  unique (campana_id, crm_id)
);

-- Cada llamada que hizo el motor, con su resultado (el del contacto cambia después).
create table if not exists public.intentos_llamada (
  id                    uuid primary key default gen_random_uuid(),
  campana_contacto_id   uuid not null references public.campana_contactos(id) on delete cascade,
  campana_id            uuid not null references public.campanas(id) on delete cascade,
  crm_id                text,
  intento               int not null,
  numero                text not null,                         -- el teléfono marcado
  ejecutado_en          timestamptz not null default now(),
  call_id               text,
  estado                text,
  disconnection_reason  text,
  error                 text,
  resultado             text,
  motivo_no_confirmada  text,
  palabra_clave         text
);

-- Llamadas que registran a mano las agentes.
create table if not exists public.llamadas_manuales (
  id                    uuid primary key default gen_random_uuid(),
  crm_id                text,
  campana_id            uuid references public.campanas(id) on delete set null,
  agente                text,
  fecha                 timestamptz not null default now(),
  telefono              text,
  resultado             text,
  motivo_no_confirmada  text,
  palabra_clave         text,
  duracion_segundos     int,
  notas                 text
);

-- Bitácora de seguimiento. Solo se agregan notas: nada se borra desde la app.
create table if not exists public.notas_seguimiento (
  id                    uuid primary key default gen_random_uuid(),
  campana_contacto_id   uuid not null references public.campana_contactos(id) on delete cascade,
  autor                 text not null,
  texto                 text not null,
  automatica            boolean not null default false,
  creado_en             timestamptz not null default now()
);

-- Teléfonos que el agente detectó como equivocados (pantalla "Datos incorrectos").
create table if not exists public.telefonos_incorrectos (
  id            uuid primary key default gen_random_uuid(),
  crm_id        text not null,
  telefono      text not null,
  tipo          text not null check (tipo in ('numero_equivocado', 'no_reconoce')),
  frase         text,
  campana_id    uuid references public.campanas(id) on delete set null,
  call_id       text,
  detectado_en  timestamptz not null default now(),
  resuelto_en   timestamptz,
  resuelto_por  text,
  resolucion    text check (resolucion in ('corregido', 'es_correcto'))
);

-- Lo que manda Retell de cada llamada. La llena la función retell-webhook.
-- Solo tiene las columnas que la app lee; el aviso completo queda en
-- raw_payload.
create table if not exists public.retell_calls (
  id                           uuid primary key default gen_random_uuid(),
  call_id                      text not null unique,
  call_status                  text,
  disconnection_reason         text,
  start_timestamp              timestamptz,
  end_timestamp                timestamptz,
  duration_ms                  int,
  transcript                   text,
  recording_url                text,
  call_analysis                jsonb,
  custom_analysis_data         jsonb,
  collected_dynamic_variables  jsonb,                             -- lo que extrajo el agente durante la llamada
  raw_payload                  jsonb,
  created_at                   timestamptz not null default now(),
  contenido_borrado_en         timestamptz                       -- retención: cuándo se borró audio y transcripción
);


-- --- 3. Índices -------------------------------------------------------

create index if not exists idx_cc_campana     on public.campana_contactos (campana_id);
create index if not exists idx_cc_crm         on public.campana_contactos (crm_id);
create index if not exists idx_cc_call        on public.campana_contactos (call_id);
create index if not exists idx_cc_actualizado on public.campana_contactos (actualizado_en);
-- La cola: quién toca marcar.
create index if not exists idx_cc_pendientes  on public.campana_contactos (proximo_intento_en)
  where estado = 'pendiente';
-- Las llamadas activas: el tope de simultáneas y el cierre las consultan en cada pulso.
create index if not exists idx_cc_activos     on public.campana_contactos (estado)
  where estado in ('marcando', 'en_curso');

create index if not exists idx_il_contacto on public.intentos_llamada (campana_contacto_id);
create index if not exists idx_il_campana  on public.intentos_llamada (campana_id);
create index if not exists idx_il_crm      on public.intentos_llamada (crm_id);
create index if not exists idx_il_call     on public.intentos_llamada (call_id);
-- Dos servidores cerrando la misma llamada (durante un despliegue) no la registran dos veces.
create unique index if not exists ux_intentos_llamada_call_id on public.intentos_llamada (call_id)
  where call_id is not null;

create index if not exists idx_lm_crm on public.llamadas_manuales (crm_id);

create index if not exists idx_ns_contacto on public.notas_seguimiento (campana_contacto_id, creado_en);
create index if not exists idx_ns_creado   on public.notas_seguimiento (creado_en);

create index if not exists ix_telefonos_incorrectos_crm on public.telefonos_incorrectos (crm_id);
-- Un renglón abierto por contacto + teléfono + campaña.
create unique index if not exists ux_telefonos_incorrectos_abiertos
  on public.telefonos_incorrectos (crm_id, telefono, campana_id)
  where resuelto_en is null;

-- La retención busca las llamadas viejas por fecha.
create index if not exists idx_retell_calls_inicio on public.retell_calls (start_timestamp desc);


-- --- 4. Funciones -----------------------------------------------------

-- actualizado_en al día en cada cambio.
create or replace function public.tocar_actualizado_en()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.actualizado_en = now();
  return new;
end;
$$;

-- Retell manda los avisos desordenados: un aviso tardío sin análisis no debe
-- borrar el que ya estaba. (La función retell-webhook ya solo escribe lo que
-- trae valor; esto es la segunda red.)
create or replace function public.conservar_analisis()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.call_analysis               := coalesce(new.call_analysis,               old.call_analysis);
  new.custom_analysis_data        := coalesce(new.custom_analysis_data,        old.custom_analysis_data);
  new.collected_dynamic_variables := coalesce(new.collected_dynamic_variables, old.collected_dynamic_variables);
  return new;
end;
$$;

-- Despierta al motor en cuanto termina una llamada o llega su análisis.
-- La dirección y el secreto se leen de Vault (motor_url, motor_secret): el
-- mismo esquema sirve para cualquier cliente sin editar esta función.
create or replace function public.avisar_al_motor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url     text;
  v_secreto text;
begin
  select decrypted_secret into v_url     from vault.decrypted_secrets where name = 'motor_url';
  select decrypted_secret into v_secreto from vault.decrypted_secrets where name = 'motor_secret';
  if v_url is null or v_secreto is null then
    return new;   -- sin configurar: el pulso del motor la recoge al minuto
  end if;
  perform net.http_post(
    url     := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-motor-secret', v_secreto),
    body    := jsonb_build_object('motivo', 'llamada_terminada', 'call_id', new.call_id)
  );
  return new;
end;
$$;

-- Guarda en el contacto lo que trajo el archivo de una campaña (lo más
-- reciente): los teléfonos que vengan y los campos de `datos`, sin borrar
-- los campos que no vienen.
create or replace function public.fusionar_contacto(p_crm_id text, p_telefonos jsonb, p_datos jsonb)
returns void
language sql
set search_path = ''
as $$
  update public.contactos
     set telefono_principal = coalesce(p_telefonos->>'telefono_principal', telefono_principal),
         telefono_2         = coalesce(p_telefonos->>'telefono_2', telefono_2),
         telefono_3         = coalesce(p_telefonos->>'telefono_3', telefono_3),
         datos              = datos || coalesce(p_datos, '{}'::jsonb)
   where crm_id = p_crm_id;
$$;

-- Aparta a los siguientes contactos por marcar, en el orden de la cola:
-- reintentos primero, luego la campaña más antigua. SKIP LOCKED: dos
-- servidores a la vez nunca toman al mismo contacto.
-- `zona`: el "hoy" de la fecha límite.
create or replace function public.tomar_pendientes(limite int, zona text default 'America/Mexico_City')
returns setof public.campana_contactos
language plpgsql
set search_path = ''
as $$
begin
  return query
  with elegidos as (
    select cc.id
    from public.campana_contactos cc
    join public.campanas c on c.id = cc.campana_id
    where cc.estado = 'pendiente'
      and c.estado in ('en_progreso', 'en_espera')
      and cc.proximo_intento_en is not null
      and cc.proximo_intento_en <= now()
      and (cc.fecha_limite is null
           or cc.fecha_limite >= (now() at time zone zona)::date)
    order by (cc.intento_actual > 0) desc,
             c.lanzada_en asc nulls last,
             cc.proximo_intento_en asc
    limit limite
    for update of cc skip locked
  )
  update public.campana_contactos cc
     set estado = 'marcando'
    from elegidos e
   where cc.id = e.id
  returning cc.*;
end;
$$;

-- Igual, pero respetando el tope de llamadas simultáneas. Un solo
-- repartidor a la vez: el candado se suelta solo al terminar.
create or replace function public.tomar_pendientes_con_tope(tope int, zona text default 'America/Mexico_City')
returns setof public.campana_contactos
language plpgsql
set search_path = ''
as $$
declare
  libres int;
begin
  perform pg_advisory_xact_lock(hashtext('tomar_pendientes'));
  select tope - count(*) into libres
    from public.campana_contactos
   where estado in ('marcando', 'en_curso');
  if libres <= 0 then
    return;
  end if;
  return query select * from public.tomar_pendientes(libres, zona);
end;
$$;


-- --- 5. Disparadores --------------------------------------------------

drop trigger if exists trg_contactos_actualizado on public.contactos;
create trigger trg_contactos_actualizado before update on public.contactos
  for each row execute function public.tocar_actualizado_en();

drop trigger if exists trg_cc_actualizado on public.campana_contactos;
create trigger trg_cc_actualizado before update on public.campana_contactos
  for each row execute function public.tocar_actualizado_en();

drop trigger if exists trg_conservar_analisis on public.retell_calls;
create trigger trg_conservar_analisis before update on public.retell_calls
  for each row execute function public.conservar_analisis();

drop trigger if exists trg_avisar_motor_alta on public.retell_calls;
create trigger trg_avisar_motor_alta after insert on public.retell_calls
  for each row when (new.end_timestamp is not null)
  execute function public.avisar_al_motor();

drop trigger if exists trg_avisar_motor on public.retell_calls;
create trigger trg_avisar_motor after update on public.retell_calls
  for each row when (old.end_timestamp is null and new.end_timestamp is not null)
  execute function public.avisar_al_motor();

drop trigger if exists trg_avisar_motor_analisis on public.retell_calls;
create trigger trg_avisar_motor_analisis after update on public.retell_calls
  for each row when (old.call_analysis is null and new.call_analysis is not null)
  execute function public.avisar_al_motor();


-- --- 6. Seguridad -----------------------------------------------------
-- RLS activado y sin reglas, y además sin permisos para las llaves públicas:
-- dos barreras. Solo service_role (el servidor de la app y la función
-- retell-webhook) lee y escribe.

alter table public.contactos             enable row level security;
alter table public.campanas              enable row level security;
alter table public.campana_contactos     enable row level security;
alter table public.intentos_llamada      enable row level security;
alter table public.llamadas_manuales     enable row level security;
alter table public.notas_seguimiento     enable row level security;
alter table public.telefonos_incorrectos enable row level security;
alter table public.retell_calls          enable row level security;

revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on function public.tomar_pendientes(int, text)          to service_role;
grant execute on function public.tomar_pendientes_con_tope(int, text) to service_role;
grant execute on function public.fusionar_contacto(text, jsonb, jsonb)   to service_role;

-- Lo que se cree después en public tampoco queda abierto.
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;


-- --- 7. Almacenamiento ------------------------------------------------
-- grabaciones: privado; la app sirve cada audio con un enlace temporal.
-- marca: público; ahí va el logo del cliente (lo leen la app y los correos).

insert into storage.buckets (id, name, public)
values ('grabaciones', 'grabaciones', false),
       ('marca', 'marca', true)
on conflict (id) do nothing;
