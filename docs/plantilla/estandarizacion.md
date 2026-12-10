# Estandarización: inventario y estado

Qué pasa con cada pieza de JIVI al volverse producto. Es el plan de trabajo:
cuando una pieza avanza, se actualiza su estado en el mismo commit.

**Fase actual: fase 2, plantilla mínima.** El plan por etapas y los módulos
que vienen después están en [`fase-2.md`](fase-2.md); este inventario dice en
qué va cada pieza.

**Acciones**
- **Llevar**: sirve a cualquier cliente tal como está (puede requerir limpieza menor).
- **Parametrizar**: se queda, pero lo específico del cliente pasa a configuración.
- **Descartar**: es historia de JIVI; sale de la plantilla.
- **Crear**: no existe todavía y el producto lo necesita.

**Estados:** `pendiente` · `en curso` · `hecho`

Rutas de la app relativas a `app/src/`.

---

## 1. Núcleo: llevar

| Pieza | Archivos | Por qué se queda | Estado |
| --- | --- | --- | --- |
| Motor de llamadas | `lib/motor.ts`, `lib/motor-db.ts`, `lib/motor-horario.ts`, `app/api/motor/tick` | Horario, simultáneas, reintentos, prioridad, tope de llamadas y concurrencia durante despliegues. Es lo que más costó y no depende de Bayer. | pendiente |
| Integración con Retell | `lib/retell-server.ts`, `lib/retell-calls.ts`, `lib/flujos/`, `app/api/retell/estado` | Crear llamada, leer estado y recuperar el análisis cuando el webhook lo pierde. La clasificación ya va en tres capas: Retell extrae, `clasificar()` por flujo (`lib/flujos/`, con Entrega como ejemplo y `clasificarPorAnalisis` como punto de partida genérico), contrato `Clasificacion` hacia el núcleo. "Evento adverso" pasó a `requiere_humano` ("Requiere atención"). | hecho |
| Grabaciones y retención | `lib/grabaciones.ts`, `lib/retencion.ts`, `app/api/grabaciones` | Copia propia en Storage y retención configurable: argumento de venta por cumplimiento. Ya configurable en `config/almacenamiento.ts`: guardar grabación, transcripción, las dos o ninguna (lo apagado se usa para clasificar y se quita al cerrar la llamada, `lib/almacenamiento.ts`), y los años de retención y el borrado en Retell (antes variables de entorno). | hecho |
| Sesión y API protegida | `lib/auth.ts`, `lib/sesion.ts`, `lib/sesion-servidor.ts`, `lib/api.ts`, `lib/supabase-server.ts`, pantallas `login`, `recuperar`, `nueva-contrasena`, `cuenta` | Todo cliente necesita usuarios y rutas que exijan sesión. | pendiente |
| Excel de entrada y salida | `lib/xlsx-read.ts`, `lib/export-excel.ts`, `components/excel-dropzone.tsx`, `lib/validar-pacientes.ts` | Lector propio que sí funciona con Excel reales; subir y descargar listas es universal. | pendiente |
| UI base | `components/ui.tsx`, `app-shell.tsx`, `badges.tsx`, `vistas.tsx`, `metricas-campana.tsx` | Esqueleto visual: campañas, resultados, dashboard, bitácora. | pendiente |
| Docs de método | `docs/arquitectura.md`, `docs/pruebas.md`, `DEPLOY.md`, `docs/correos/` | La estructura sirve; el contenido se reescribe para la plantilla (etapa 6). `checklist-lanzamiento.md` y `plan-qa.md` eran de Bayer: borrados, resumidos en `pruebas.md`. | en curso |

## 2. Parametrizar

| Pieza | Dónde está hoy lo de Bayer | Cómo debe quedar | Estado |
| --- | --- | --- | --- |
| Tipos de campaña | `config/flujo.ts` | Calidad y Vida ya se quitaron. Los flujos, las etiquetas de los resultados, los motivos (con su color), los reintentos y qué pasa a seguimiento ya se definen en `config/flujo.ts`; `TipoCampana`, `MotivoNoConfirmada` y la variable de agente salen de ahí. | hecho |
| Variables hacia Retell | `config/variables-retell.ts`, `lib/retell-vars.ts` | Ya configurable: por flujo, cada variable del agente dice de qué columna sale, su formato (texto, fecha, horario, número en palabras), si es obligatoria (de ahí sale la validación del archivo) y si es la fecha límite. Siempre se mandan nombre, nombre hablado, teléfono, ID y las columnas crudas. `fecha_entrega` de la base pasó a `fecha_limite`. | hecho |
| Frascos en pantalla | `components/frascos-jivi.tsx` (dibujo de la pantalla de acceso) y la tarjeta de frascos de la ficha | Eran de Bayer. Borrados. | hecho |
| Marca | `public/bayer.png`, ~107 menciones a Bayer/JIVI en `src/`, plantillas de correo | Logo, colores, nombre del producto y remitente como parámetros. | pendiente |
| Variables de entorno | `RETELL_*`, `MOTOR_*`, `GRABACIONES_BORRADO_SIMULADO`, `NEXT_PUBLIC_SUPABASE_*`, `SUPABASE_SECRET_KEY`, `FFMPEG_PATH` | Documentadas completas en `.env.example` (con marcadores, sin la URL real de Supabase) y en el README §6. Supabase ya usa las llaves nuevas (publishable y secret) y una sola URL. | hecho |
| Base de contactos | "pacientes": `lib/pacientes-alta.ts`, `lib/nombres.ts`, `components/pacientes-*.tsx`, `paciente-modal.tsx` | "Contactos" con campos que define cada cliente. Los campos ya son configurables: `config/contactos.ts` define los extra (en la base, `contactos.datos` en JSON; se acabaron `hospital`, `domicilio`, `referencia` y `personas_autorizadas`). El alta, la carga masiva, la corrección, la plantilla de Excel, el cruce con la campaña y el desglose de métricas ("Por …") salen de ahí. Falta el lenguaje "paciente" → "contacto" (etapa 4). | en curso |
| Edge function `retell-webhook` | `supabase/functions/retell-webhook/index.ts` | Guarda solo lo común (estado, duración, transcripción, grabación, análisis completo y variables extraídas en JSON) y solo los campos que traen valor; los campos de cada flujo ya no tienen columna y los lee el flujo desde el JSON. | hecho |
| Agente de Retell (Entrega) | `retell/agente-base-v51.json` | Ver sección 4. | pendiente |

## 3. Descartar

| Pieza | Por qué | Estado |
| --- | --- | --- |
| `docs/reporte-*.md`, `docs/prueba-sesion-50.md`, `docs/plan-qa.md`, `docs/pendientes.md`, `docs/checklist-lanzamiento.md` | Historia de pruebas y pendientes de Bayer. Resumidos en `docs/pruebas.md` (qué se probó, cómo, y cómo probar un cliente nuevo) y borrados. | hecho |
| `docs/plantillas/*.csv`, `generar-sesion-50.mjs` | Datos de prueba de JIVI. Borrados; un CSV de ejemplo con datos ficticios llega en la etapa 6. (`lib/mock-data.ts` y `lib/grabacion-demo.ts` no se usaban y ya se borraron.) | hecho |
| `docs/retell-guion-frascos.md` | Guion de Bayer. Borrado; la guía para conectar un flujo (`docs/conectar-retell.md`) lo sustituye en la etapa 5. | hecho |
| Los 16 SQL de `docs/` y `supabase-esquema.md` | Migraciones incrementales de JIVI. Reemplazados por un solo `supabase/esquema.sql` (ver sección 5). Borrados. | hecho |
| Dominio, proyecto de Supabase, número de Twilio, IDs de agentes | Identificadores reales de Bayer. Ya no están en ningún archivo: el `MOTOR_SECRET`, el proyecto de Supabase, el dominio, el proyecto de Railway, el número de salida, el número de prueba y los IDs de agente y de flujo de Retell se cambiaron por marcadores (`<proyecto>`, `<dominio-de-la-app>`, `<proyecto-railway>`, `+52XXXXXXXXXX`). Las llaves de Retell nunca estuvieron escritas: todo viene de `.env` (ver `app/.env.example`). Solo el `MOTOR_SECRET` se limpió del historial de git; lo demás sigue ahí. | en curso |
| `public/next.svg`, `vercel.svg`, `file.svg`, `globe.svg`, `window.svg` | Restos de create-next-app sin uso. Borrados. | hecho |
| `read-excel-file` en `package.json` | Instalada y sin uso (devolvía 0 filas). Desinstalada. | hecho |
| Código sin uso | `resumirGlobal`, `resumirLlamadas`, `paraSeguimiento` (`lib/stats.ts`), `actualizarPacientePorCallId`, `actualizarEstadoCampana` (`lib/motor-db.ts`), `PALABRAS_CLAVE_EVENTO_ADVERSO`, `MapeoColumnas` (`lib/types.ts`), `VARIABLES_RETELL` (`lib/retell-vars.ts`), `components/stat-card.tsx`. Borrado. | hecho |
| Errores de la revisión a fondo | Sin `RETELL_AGENT_ID` el motor fingía las llamadas y las cerraba como "confirmada" aunque Calidad o Vida tuvieran agente: ahora la config solo pide llave y número, y sin ellos no se marca a nadie (`lib/retell-server.ts`, `lib/motor.ts`). El Excel de campaña muestra "Seguimiento" con su etiqueta (`lib/export-excel.ts`). `e164` quita el `1` de los celulares `521…`. (El doble conteo de Calidad ya venía arreglado de JIVI `cae3972`.) | hecho |
| Rutas que no comprobaban la campaña | "Volver a llamar", corregir estatus, seguimiento en lote y notas recibían la campaña en la dirección y los pacientes en el cuerpo sin cruzarlos: se podía reactivar a un paciente de una campaña cancelada. Ahora responden `404` si algún paciente no es de esa campaña (`sonDeLaCampana` en `lib/motor-db.ts`). | hecho |
| Avisos del lint | `use-mounted.ts` usa `useSyncExternalStore` (sin el segundo dibujado). Se dejan a propósito `app-shell.tsx:114` (el token del enlace de correo: funciona y tocarlo arriesga el acceso) y el `<img>` del logo (se resuelve al pasar la marca a configuración). | hecho |
| Separador de CSV | Se decidía con la primera línea: un archivo con título arriba y separado por `;` se leía mal. Ahora cuenta en las primeras 10 líneas, sin lo que va entre comillas (`components/excel-dropzone.tsx`). | hecho |
| Código sin uso (segunda revisión, con el compilador) | `claveSinOrden`, `EstadoSeguimientoBadge`, `GET /api/campanas`, la grabación de demo en la ficha, `soon` del menú, `--color-bayer-verde-osc`; y campos que nadie leía: 9 de `ResumenCampana`, `Indicadores.conResultado`, `Paciente.grabacionUrl`, `PacienteMaestro.creadoEn`/`actualizadoEn` y otros sueltos. Borrado. Se dejan a propósito `DatoRequerido.variables`/`origen` (describen lo que se va a parametrizar) y `Campana.modo` (quitarlo toca la base). | hecho |

## 4. Agente de Retell: qué cambiar en el flujo

Sobre `retell/agente-base-v51.json` (flujo de Entrega).

| Cambio | Detalle | Estado |
| --- | --- | --- |
| Textos del cliente a variables | "Bayer", "Yivi", el 800 del aviso de privacidad, la lista de documentos (vigencia de derechohabiente, INE, registro de infusiones), los 15 min de espera, los frascos → `{{empresa}}`, `{{producto}}`, `{{telefono_privacidad}}`, bloques por cliente. | pendiente |
| `webhook_url` | Quedó como `https://<proyecto>.supabase.co/functions/v1/retell-webhook` (y `conversation_flow_id` vacío, como `agent_id`); se llena al dar de alta cada cliente. | pendiente |
| Componentes vacíos | L1, L2 y L3 no se usan. | pendiente |
| Nombres de nodos | "Conversation (Copy) (Copy)…" → nombres por lo que hace cada nodo. | pendiente |
| Valor de `motivo` | El agente usa `horario`; el comentario del webhook dice `horarios`. Fijar uno. | pendiente |
| Nodos que la app reconoce por frase | Deben ser `static_text`, no `prompt` (ver `lecciones.md`). Revisar el nodo del aviso de privacidad, que es `prompt`. | pendiente |
| EXTEMP | Dice "le notifico a un representante" y cuelga; definir si el producto transfiere o no. | pendiente |
| La v51 no coincide con los docs | El saludo usa `{{nombre_paciente}}`, pero `arquitectura.md` y `retell-guion-frascos.md` dicen que Entrega dice `nombre_hablado`. El nodo de frascos es `static_text`; la guía dice que es `prompt`. Confirmar en Retell cuál es la versión más reciente (la que suena en las llamadas) y, si la v51 está atrasada, volver a exportarla. | pendiente (falta revisar Retell) |
| Se queda como base | Detección de salud en cualquier momento (nodo global EXTEMP), análisis post-llamada (número equivocado, no reconoce, reprogramación), voz, silencio, buzón. | — |

## 5. Crear

| Pieza | Por qué | Estado |
| --- | --- | --- |
| Agentes de Vida y Calidad exportados | Solo está el de Entrega; sin ellos no hay plantilla de esos flujos. | pendiente (falta exportarlos de Retell) |
| Esquema inicial de base de datos | `supabase/esquema.sql`: monta una base nueva completa (tablas, funciones, disparadores, índices, permisos, buckets) y se puede volver a correr. Hecho a partir de la base real de JIVI (exportada con `supabase/exportar-esquema.sql`) y probado en PGlite. Cambios respecto a JIVI: `pacientes` → `contactos` y `campana_pacientes` → `campana_contactos` (solo en la base; tipos y pantallas siguen diciendo "paciente"); `retell_calls` creada en el esquema (en JIVI se hizo a mano) y solo con las columnas que la app lee; sin columnas que nadie leía (`grabacion_url`, `modo`, `telefono_usado`, `programado_para`, fechas duplicadas, `frascos_*` calculadas…) ni funciones repetidas; índice de llamadas activas; sin índices de sobra; secreto y URL del motor en Vault; permisos retirados a las llaves públicas; `search_path` fijo; zona horaria como parámetro de la cola; `llamadas_manuales.campana_id` con llave foránea; buckets `grabaciones` y `marca`. La app ya no tiene rutas de compatibilidad para SQL sin correr. Después, en la fase 2: `fecha_entrega` pasó a `fecha_limite`, los campos del contacto a `contactos.datos` (JSON) con la función `fusionar_contacto`, y `retell_calls` quedó sin columnas del flujo. | hecho |
| Archivo de configuración por cliente | Dónde vive todo lo parametrizado: `app/src/config/` con `flujo.ts`, `variables-retell.ts`, `contactos.ts` y `almacenamiento.ts`. Falta `marca.ts` (etapa 4). | en curso |
| Script de alta de cliente | Crear proyecto de Supabase, correr esquema, desplegar la función, cargar configuración, asignar número. | pendiente |
| README de la plantilla | Escrito para la plantilla: tecnologías, infraestructura recomendada según volumen y retención, instalación, cómo montar un cliente nuevo, variables, estructura de carpetas y optimizaciones. Sin datos del cliente. | hecho |
