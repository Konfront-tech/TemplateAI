# Arquitectura de JIVI

> Documento vivo: se actualiza con cada cambio de fondo.
> Última revisión completa: **14 de octubre de 2026** (código al commit `b66e8c2`).
>
> **Para quién es:** una persona técnica que tenga que entender el sistema
> a fondo y modificar su diseño. Describe, con nombres de archivo, función,
> tabla y columna, **todo el recorrido**: desde que alguien arrastra un
> Excel hasta que el resultado de la llamada queda guardado y visible.
> Para probar, ver [`pruebas.md`](pruebas.md).
>
> **En transición (fase 2, `plantilla/fase-2.md`).** La plantilla ya no tiene
> los flujos de Calidad y Vida ni lo de frascos: solo el flujo de Entrega. Las
> secciones 2.4, 3.7.1, 3.9 y 6.4 ya lo reflejan; otras menciones sueltas a
> Calidad, Vida o frascos describen cómo era JIVI y se quitan al reescribir
> este documento para la plantilla (etapa 6).

## Cómo leer este documento

| Parte | Qué responde |
| --- | --- |
| **1. Panorama** | Qué piezas hay, dónde corre cada una y quién escribe qué |
| **2. Modelo de datos** | Las tablas, los estados y su significado |
| **3. El recorrido, etapa por etapa** | Del Excel al resultado, con el código de cada paso (etapas 0 a 10) |
| **4. Operaciones manuales y concurrencia** | Pausar, cancelar, corregir, registrar llamadas; qué protege a cada una |
| **5. Seguridad y sesión** | Quién puede qué y cómo se verifica |
| **6. Configuración y despliegue** | Variables, SQL en orden, Railway |
| **7. Modos de falla** | Qué se rompe, qué lo atrapa y cómo se nota |
| **8. Cómo modificar el diseño** | Recetas para los cambios más probables |
| **9. Decisiones, límites y deuda** | Lo que se decidió a propósito y lo que falta |
| **10. Mapa de archivos** | Dónde vive cada cosa |

Convenciones: las rutas de archivo son relativas a `app/src/`. "El
motor" es el trabajador de `lib/motor.ts`. "Pulso" o "tick" es una
ejecución del motor. Los estados de base de datos se escriben en
`monoespaciado`; los que ve el usuario, entre comillas.

---

# PARTE 1 · Panorama

## 1.1 Las piezas y dónde viven

```
 ┌───────────────┐   HTTPS + JWT    ┌────────────────────────────────┐
 │  Navegador    │ ───────────────► │  App Next.js 16 (Railway)      │
 │  React 19 +   │ ◄─────────────── │  · Pantallas (App Router)      │
 │  zustand      │   JSON           │  · Rutas /api/*  (Node)        │
 └───────┬───────┘                  │  · EL MOTOR (setInterval 60 s) │
         │ login (anon key)         └───┬──────────┬─────────┬───────┘
         ▼                              │          │         │ POST /v2/create-phone-call
 ┌───────────────┐   service_role key   │          │         ▼
 │ Supabase Auth │ ◄────────────────────┘          │   ┌──────────┐  troncal SIP   ┌────────┐
 └───────────────┘                                 │   │  Retell  │ ─────────────► │ Twilio │ ─► 📞
                                                   │   │ (agente  │ ◄───────────── │ (línea)│
 ┌─────────────────────────────────────────────┐   │   │  de voz) │   audio        └────────┘
 │ Supabase                                     │◄──┘   └────┬─────┘
 │  · Postgres  (tablas, funciones SQL)         │            │ webhook HTTPS
 │  · Storage   (bucket privado `grabaciones`)  │            ▼
 │  · Edge fn   `retell-webhook`  ◄─────────────┼────────────┘   (call_ended / call_analyzed)
 │  · pg_net    (avisa a la app cuando cuelga)  │
 └─────────────────────────────────────────────┘
```

| Pieza | Qué hace | Dónde corre | Código en este repo |
| --- | --- | --- | --- |
| **App Next.js** | La interfaz, la API y el motor de llamadas, en **un solo proceso** de Node | Railway, proyecto <proyecto-railway>, dominio `https://<dominio-de-la-app>` | `app/` |
| **Supabase** | Postgres (todo el estado), Auth (usuarios), Storage (grabaciones), función `retell-webhook` y `pg_net` | `<proyecto>.supabase.co` | `supabase/esquema.sql` (toda la base) y `supabase/functions/retell-webhook/` |
| **Retell** | Conversa con el paciente, transcribe, graba y analiza | retellai.com | no (se configura en su panel) |
| **Twilio** | Línea: número `+52 55 8897 3926` y troncal SIP | twilio.com | no |

**Un solo proceso** hace pantallas, API y motor. Consecuencias que importan al
diseñar: (1) el motor corre mientras el servidor esté vivo, no hay un
*worker* aparte; (2) durante un despliegue hay **dos procesos** unos minutos
(ver 4.5); (3) el estado nunca vive en memoria salvo cachés explícitas
(`porGuardar`, `fallos`, `copiadas`, `revisados`), todas recuperables.

**Stack:** Next.js 16.3.3 (App Router), React 19.2.8,
TypeScript 5, Tailwind 4, zustand 5, `@supabase/supabase-js` 2.112.4,
Node ≥ 20. Sin librerías de Excel (`read-excel-file` se descartó porque
devolvía 0 filas con Excel reales y ya se desinstaló; la lectura y la
escritura de `.xlsx` son propias: `lib/xlsx-read.ts`, `lib/export-excel.ts`).

**Tiempo real:** no hay WebSockets. La interfaz consulta (*polling*): cada
3 s la campaña abierta si alguien está al teléfono, cada 8 s si solo quedan
reintentos, cada 8 s la lista de campañas (4.1 y 3.10). Cada consulta pide
**solo lo que cambió** (`GET /api/cambios`), no todo (3.10.4).

## 1.2 Quién escribe cada tabla

| Tabla | La escribe | La lee |
| --- | --- | --- |
| `contactos` | La app (rutas `/api/pacientes`, `/api/campanas`) | La app |
| `campanas`, `campana_contactos`, `intentos_llamada`, `notas_seguimiento`, `llamadas_manuales` | La app (rutas y motor) | La app |
| `retell_calls` | **Solo la función `retell-webhook`** (la app nunca escribe aquí, salvo la retención) | El motor y la API de datos |
| `telefonos_incorrectos` | El motor y la pantalla "Datos incorrectos" | La app |
| Bucket `grabaciones` (privado) | La app (`lib/grabaciones.ts`) | La app, con enlaces firmados |
| Bucket `marca` (público) | Quien monta al cliente (el logo) | La app y los correos |
| `auth.*` | Supabase Auth | Supabase Auth |

La app entra a Postgres **solo desde el servidor** con la llave
`service_role` (`lib/supabase-server.ts`), que se salta las reglas de acceso
por fila. Las llaves públicas (`anon`, `authenticated`) no tienen **ningún
permiso** sobre las tablas ni las funciones de `public` (RLS activado sin
reglas y, además, permisos retirados). El navegador **nunca** habla con la base: solo con la API de la app
y, para iniciar sesión, con Supabase Auth usando la llave pública.

## 1.3 El recorrido en una línea y en tiempos

```
 Excel ─► leer ─► mapear columnas ─► cruzar con pacientes ─► validar por flujo ─► LANZAR
  3.1       3.1          3.2                  3.3                   3.4              3.5
                                                                                      │
   ┌──────────────────────────────────────────────────────────────────────────────────┘
   ▼
 cola en Postgres ─► MOTOR elige a quién ─► crea la llamada en Retell ─► conversa ─► webhook ─► retell_calls
       3.6                  3.6                      3.7                    3.8         3.8        3.8
                                                                                                     │
   ┌─────────────────────────────────────────────────────────────────────────────────────────────────┘
   ▼
 aviso pg_net ─► MOTOR lee y CLASIFICA ─► cierra al paciente / agenda reintento ─► la pantalla se actualiza
      3.8              3.9                              3.10                              3.10
```

Tiempos típicos medidos (producción, 14 de octubre de 2026):

| Tramo | Tiempo |
| --- | --- |
| Lanzar campaña → primera llamada sonando | segundos (el POST dispara un pulso) |
| Colgar → fila en `retell_calls` con análisis | ~2 s |
| Colgar → paciente cerrado en la app | ~3 s |
| Colgar → grabación copiada al bucket | ~4 s |
| Colgar → visible en la ficha | ~6 s (3 s sistema + hasta 3 s de polling) |
| Reintento agendado "10 min" | sale entre 9 y 10 min después de colgar |

---

# PARTE 2 · Modelo de datos

La base completa (tablas, funciones, disparadores, índices, permisos y
almacenamiento) está en un solo archivo, [`supabase/esquema.sql`](../supabase/esquema.sql),
comentado. Aquí, lo necesario para entender el flujo.

## 2.1 Entidades

```
 contactos (crm_id PK)                      campanas (id PK)
   nombre_completo,                           tipo, estado, creada_por,
   telefono_principal/2/3,                    lanzada_en, columnas[], historial[]
   datos{} (campos de config/contactos.ts)       │ 1
        ▲                                        │ N
        │ (sin FK; se liga por crm_id)    campana_contactos (id PK, UNIQUE(campana_id, crm_id))
        └────────────────────────────────  estado, intento_actual, proximo_intento_en,
                                           telefono_proximo, call_id, resultado_entrega,
                                           motivo_no_confirmada, estado_seguimiento,
                                           variables{}, fecha_limite
                                                 │ 1                    │ 1
                                                 │ N                    │ N
                                          intentos_llamada       notas_seguimiento
                                          (UNIQUE(call_id) si ≠ null)

 retell_calls (call_id UNIQUE)  ← la llena el webhook; se enlaza por call_id con
                                  campana_contactos.call_id e intentos_llamada.call_id
 llamadas_manuales              ← las que registra una persona (por crm_id + campana_id;
                                  borrar la campaña la deja con campana_id = null)
 telefonos_incorrectos          ← los números que el agente detectó como equivocados
```

`campana_contactos` es **una fila por paciente por campaña**: copia el
nombre, los teléfonos y todas las columnas del archivo (`variables`) **en el
momento de lanzar**. Cambiar después al paciente en la base **no** altera lo
que el motor usa en campañas ya lanzadas. Es deliberado: una campaña es una
foto del archivo.

## 2.2 Estados del paciente en una campaña (`campana_contactos.estado`)

CHECK de la base: `pendiente · marcando · en_curso · completada ·
sin_respuesta · fallida · cancelado`. La interfaz trata `marcando` como
`en_curso` (`aPaciente()` en `lib/motor-db.ts`).

```
                          ┌──────────────────────────────┐
   (se guarda la fila) ──►│          pendiente           │◄────────────────────────┐
                          │ proximo_intento_en = cuándo  │                         │ no se habló con quien
                          └──────────────┬───────────────┘                         │ debía y le quedan
                                         │ tomar_pendientes_con_tope()             │ intentos (cerrarUna)
                                         ▼                                         │
                          ┌──────────────────────────────┐   crear llamada falla    │
                          │          marcando            │── 503 / ocupado ────────►│ (vuelve a la fila
                          │   (apartado por la base)     │   (sin gastar intento)   │  +60 s, mismo intento)
                          └──────────────┬───────────────┘                         │
                                         │ create-phone-call OK                    │
                                         ▼                                         │
                          ┌──────────────────────────────┐                         │
                          │           en_curso           │─────────────────────────┘
                          │   call_id guardado           │
                          └──┬───────────┬───────────┬───┘
            hubo conversación│           │ 9 intentos│ no se pudo crear
            y se cierra      ▼           ▼           ▼ la llamada (error ≠ capacidad)
                       completada   sin_respuesta  fallida
                              (y "cancelado" desde pendiente o desde en_curso si la campaña se canceló)
```

| Estado | Significado | ¿Terminal? |
| --- | --- | --- |
| `pendiente` | Espera su turno o su reintento | no |
| `marcando` | La base lo apartó; la llamada aún no existe (segundos) | no |
| `en_curso` | Llamada creada en Retell, sin resultado todavía | no |
| `completada` | Se habló con la persona correcta. El **resultado** va aparte (`resultado_entrega`) | sí* |
| `sin_respuesta` | Se agotaron los 9 intentos | sí* |
| `fallida` | No se pudo crear la llamada (o fecha de entrega vencida) | sí* |
| `cancelado` | La campaña se canceló antes de terminar su gestión | sí |

\* Una persona puede devolverlo a `pendiente` con "Volver a llamar"
(`reencolarPacientes`), que reinicia los 9 intentos.

**Otros ejes independientes** (no confundirlos con el estado):

| Columna | Valores | Quién la fija |
| --- | --- | --- |
| `resultado_entrega` | `sin_definir · confirmada · no_confirmada · requiere_humano` | `cerrarUna` o una persona |
| `motivo_no_confirmada` | `no_disponible · horario · documentacion · no_quiso_confirmar · colgo · numero_equivocado · no_reconoce · otro` | `clasificarLlamada()` |
| `estado_seguimiento` | `sin_seguimiento · en_seguimiento · resuelto · no_aplica` | `cerrarUna` (a `en_seguimiento`) o una persona |
| `requiere_reintento` | boolean, marca manual | una persona |

## 2.3 Estados de la campaña (`campanas.estado`)

`borrador · en_espera · en_progreso · pausada · completada · cancelada`.

| Estado | Lo pone | Qué significa para el motor |
| --- | --- | --- |
| `borrador` | `crearCampana` al inicio | **Invisible** para el motor (no se toma de ella) |
| `en_espera` | `crearCampana` al final; `Reanudar`; `actualizarCampanas` | Se toma de ella |
| `en_progreso` | `actualizarCampanas` si hay llamadas activas | Se toma de ella |
| `pausada` | persona | **No** se toma; lo en curso termina |
| `completada` | `actualizarCampanas` si no queda `pendiente/marcando/en_curso` | No se toma |
| `cancelada` | persona, solo desde `pausada` | No se toma; lo pendiente pasa a `cancelado` |

`tomar_pendientes` solo toma de campañas `en_espera` o `en_progreso`: **ese es
el interruptor** de pausar/cancelar a nivel de base.

## 2.4 Tipos de campaña

La plantilla trae un solo tipo (flujo). `campanas.tipo` es texto libre, así
que agregar otro flujo no toca la base: su tipo en `TipoCampana`
(`lib/types.ts`), su variable de agente en `VARIABLE_AGENTE`
(`lib/retell-server.ts`) y su clasificación (etapa 2 de la fase 2).

| Tipo | Variable de entorno del agente | Qué hace | Cómo se lee el resultado |
| --- | --- | --- | --- |
| `entrega` | `RETELL_AGENT_ID` | Confirma una entrega (fecha, horario, documentos) | Leyendo la **transcripción** (`PASOS_ENTREGA`) + evento adverso del análisis |

Todos salen por **el mismo número** (`RETELL_FROM_NUMBER`); la app escoge el
agente por llamada con `override_agent_id`. Sin la variable del agente, el tipo
aparece "sin agente" en la pantalla de nueva campaña y no se puede lanzar
(`/api/retell/estado` → `tiposConfigurados()`). Sin `RETELL_API_KEY` o
`RETELL_FROM_NUMBER` ningún tipo aparece listo. Ningún agente es obligatorio:
`leerConfig()` solo pide la llave y el número.

El tipo decide además, desde `config/`: qué variables recibe el agente, cuáles
exige el archivo y cuál es la fecha límite (`config/variables-retell.ts`), y el
nombre automático de la campaña (`FLUJOS` en `config/flujo.ts`).


---

# PARTE 3 · El recorrido, etapa por etapa

Cada etapa dice **qué entra, qué sale, qué archivo y función la hacen, qué
reglas aplica y qué pasa si falla**. Las etapas 1 a 4 corren **en el
navegador**; la 5 repite las validaciones **en el servidor**; de la 6 en
adelante todo corre en el servidor.

## 3.0 Etapa 0 · La base de pacientes (antes de cualquier campaña)

**Regla de diseño:** un paciente tiene que estar dado de alta **antes** de
entrar a una campaña. Una campaña no crea pacientes; solo los referencia por
`crm_id` (decidido el 2 de octubre de 2026 para evitar duplicados y llamadas
con datos incompletos).

**Entrada:** alta de uno en uno (`FormularioPaciente`) o carga masiva
(`CargaMasiva`, en `components/pacientes-base.tsx`). **Salida:** filas en
`contactos`.

**Carga masiva.** El archivo pasa por el mismo `ExcelDropzone` (3.1).

**Plantillas vacías.** Dos botones **Descargar plantilla** bajan un Excel con solo el encabezado (sin filas de datos): en *Pacientes* (junto a *Carga masiva* y dentro de su ventana) el layout de contactos (`ID`, `Nombre completo` y la etiqueta de cada campo de `config/contactos.ts`), y en *Nueva campaña* el layout del archivo de programación **según el tipo de campaña elegido** (`descargarPlantillaProgramacion(tipo)`). Cada tipo trae solo lo que su guion dice en voz alta, más los teléfonos: **Vida** (`ENCABEZADO_PLANTILLA_VIDA`, el layout que manda el cliente): `FECHA DE ENTREGA`, `HORARIO ESTIMADO DE ENTREGA` (son la fecha y el horario de la cita), `HOSPITAL`, `MEDICO TRATANTE`, `ID PACIENTE`, `NOMBRE DEL PACIENTE` y `Contacto del paciente` 1, 2 y 3. Sin hospital o sin médico tratante no se marca; el hospital **no** se completa con el de la base. **Calidad** (`ENCABEZADO_PLANTILLA_CALIDAD`, también del cliente): `ID PACIENTE`, `NOMBRE DEL PACIENTE`, `MEDICO TRATANTE`, y `Contacto del paciente` 1, 2 y 3; solo el nombre y el teléfono 1 son obligatorios (la encuesta solo saluda por el nombre; el médico viaja pero no se dice). El ID no se toma del archivo: sale de la base de pacientes. Al leer un archivo, las columnas **sin título y sin datos** (un CSV exportado de Excel trae decenas al final) se descartan (`matrizAResultado` en `components/excel-dropzone.tsx`). El de **Entrega** es el de abajo (23 columnas: fecha, horario, ruta, orden, unidad, ID y nombre del paciente, dosificación, total UI y frascos de 500/1000/2000/3000, observaciones, coordenadas, dirección, referencia, **Teléfono 1, 2 y 3**, personas autorizadas, hospital y doctor). Salen de `ENCABEZADO_PLANTILLA_PACIENTES` `ENCABEZADO_PLANTILLA_PROGRAMACION` en `lib/export-excel.ts`; la app los lee de vuelta con las mismas columnas y las reconoce todas.
`detectarColumnas()` busca por encabezado, sin acentos ni mayúsculas:

| Dato | Regla de detección |
| --- | --- |
| ID | encabezado exactamente `id`, o que contenga la palabra `id` |
| Nombre | contiene `nombre` y no `doctor`/`medico` ni es la columna de un campo; si no, contiene `paciente`/`contacto` y no `id` |
| Teléfono | contiene `tel`, `cel` o `contact` (opcional; **solo lee uno**) |
| Campos del contacto | alguna palabra del encabezado empieza con una de las `columnas` del campo en `config/contactos.ts` (`coincideColumna`, `lib/columnas.ts`); opcionales |

Cada fila se convierte en `AltaPaciente` y se revisa con `revisarAltas()`
(`lib/pacientes-alta.ts`), contra la base **y contra las filas anteriores del
mismo archivo**:

| Orden | Condición | Estado | ¿Se crea? |
| --- | --- | --- | --- |
| 1 | Falta ID o nombre; o caracteres raros (`�`, controles) en ID/nombre; o un teléfono escrito que no es válido | `incompleto` | no |
| 2 | El ID ya existe (comparado con `limpiarId`: sin espacios, mayúsculas) y el nombre es `igual` | `ya_existe` | no |
| 3 | El ID ya existe con **otro** nombre | `id_repetido` | no |
| 4 | Otro paciente tiene el nombre `igual` con otro ID | `mismo_nombre` | no |
| 5 | Otro paciente tiene el mismo nombre en otro **orden** o **casi** igual | `pregunta` | solo si quien carga confirma `distinto = true` (`seCrea()`) |
| 6 | Ninguna | `nuevo` | sí |

El navegador muestra el resultado antes de guardar; al guardar,
`POST /api/pacientes` **repite `revisarAltas()` con la base recién leída** (la
pantalla puede estar desactualizada) y solo crea lo que `seCrea()` aprueba.
`datosOpcionales()` limpia lo que se guarda (`camposParaGuardar`,
`lib/contactos.ts`): un campo con "NA" o caracteres raros **no se guarda** (se
avisa; en los campos con `vacioEsValido` un "N/A" queda vacío sin avisar); un
teléfono válido sí. Los campos van a `contactos.datos` (JSON, por `clave`). Después
`crearPacientesMaestro()` hace **un solo `INSERT`** de todos.

Detalles que importan:

- **La unicidad del nombre no está en la base**: solo la imponen estas reglas
  de la app. La llave primaria de `contactos` es `crm_id`. Dos altas
  simultáneas con el mismo nombre y distinto ID podrían entrar las dos (4.5).
- `PATCH /api/pacientes` corrige un paciente (el ID no cambia); si cambia el
  nombre pasa por `revisarAltas()` y responde **409** ante `mismo_nombre` o
  `pregunta` sin `distinto`.
- Borrar un paciente de la base **no** borra su historial en campañas (no hay
  llave foránea).

## 3.1 Etapa 1 · Recibir y leer el archivo

**Entrada:** un archivo `.xlsx`, `.csv`, `.txt` (o datos pegados). **Salida:**
`ArchivoParseado { nombreArchivo, columnas: string[], filas: FilaExcel[] }`,
donde `FilaExcel = Record<columna, string>`. **El archivo nunca se sube al
servidor**: se lee entero en el navegador y solo se envían las filas ya
revisadas (3.5).

Código: `components/excel-dropzone.tsx` (`procesar`, `parseDelimitado`,
`matrizAResultado`) y `lib/xlsx-read.ts` (`leerXlsx`).

| Formato | Cómo se lee |
| --- | --- |
| `.xlsx` | `leerXlsx()`: lector propio (sin dependencias). Ver abajo |
| `.csv` / `.txt` / `text/csv` | `leerTexto()` → `parseDelimitado()` |
| `.xls` (Excel antiguo) | **Se rechaza** con instrucciones para guardarlo como `.xlsx` o `.csv` |
| Datos pegados | `parseDelimitado()` sobre el texto (Excel copia con tabuladores) |

**Codificación del CSV.** Excel en Windows guarda "CSV delimitado por comas"
en **Windows-1252**, no en UTF-8: leído como UTF-8, "NUÑEZ" llega como
"NU�EZ" y el agente diría mal el nombre. `leerTexto()` intenta UTF-8 **estricto**
(`fatal: true`) y, si lanza error, decodifica como Windows-1252. Los
caracteres `�` que aun así se cuelen los detiene `tieneCaracteresRaros()` en
las validaciones (3.4).

**Delimitador y comillas.** `detectarDelimitador()` cuenta tabuladores, `;`
y `,` en las **primeras 10 líneas con texto** (así un título arriba no lo
confunde), sin contar lo que va entre comillas: tabulador si es el que más
aparece; si no, `;` cuando hay más `;` que `,`; si no, `,`. `parseDelimitado()` es un autómata con comillas (`""` es una comilla
escapada) y normaliza `\r\n`/`\r` a `\n`.

**Lector `.xlsx` (`leerXlsx`).** Un `.xlsx` es un ZIP de XML:

1. `unzip()` localiza el *End of Central Directory* (firma `PK\5\6`, buscando
   hacia atrás hasta 64 KB), recorre el directorio central y extrae cada
   entrada. Método `0` (almacenado) se usa tal cual; método `8` (deflate) se
   descomprime con `DecompressionStream("deflate-raw")`. **Requiere un
   navegador con esa API** (si falta, el mensaje sugiere CSV o pegar datos).
2. `DOMParser` lee `xl/workbook.xml`, `xl/_rels/workbook.xml.rels`,
   `xl/sharedStrings.xml` y `xl/styles.xml`.
3. `readSheet()` convierte cada celda: `t="s"` (cadena compartida),
   `inlineStr`, `str`, `b` (booleano) o número. **Fechas:** `readDateXfs()`
   detecta qué estilos son de fecha (formatos incorporados 14–22 y 45–47, y
   formatos personalizados con `d`/`m`/`y` y sin `#` ni `0`); a esas celdas
   se les aplica `serialADdMmYyyy()` (época de Excel `25569` días antes de
   1970) y quedan como texto **`DD/MM/AAAA`**.
4. Se leen **todas las hojas** y se usa **la que tenga más filas con
   datos**; el mensaje de error y la consola dicen cuáles había.

**Del arreglo de celdas a filas** (`matrizAResultado`):

- La fila de **encabezados** es **la primera con al menos 2 celdas no
  vacías**: se saltan títulos o filas en blanco arriba de la tabla.
- Un encabezado vacío se llama `Columna N`.
- Cada celda pasa por `celda()`: `null → ""`, `Date → AAAA-MM-DD`,
  cualquier otra cosa `String(v).trim()`.
- Se descartan las filas con todas las celdas vacías. Si no queda ninguna,
  error: *"No se encontraron filas de pacientes…"*.

**Limitaciones conocidas:** encabezados **duplicados** se pisan (la fila es un
objeto: gana la última columna con ese nombre); no hay tope de filas ni de
tamaño (todo vive en memoria del navegador); una fórmula se lee por su valor
guardado, no se recalcula.

## 3.2 Etapa 2 · Mapear columnas

**Entrada:** `columnas` del archivo. **Salida:** qué columna es el nombre y
cuáles los teléfonos; el resto se detecta por patrón al validar.

Código: `handleParsed()` en `app/campanas/nueva/page.tsx` y los detectores de
`lib/validar-pacientes.ts`. Todos normalizan igual (`norm`: minúsculas, sin
acentos, espacios colapsados).

| Columna | Detector | Dónde se elige |
| --- | --- | --- |
| Nombre del paciente | `esColumnaNombre`: contiene `nombre`/`name`, no `doctor`/`medico` y no es la columna de un campo del contacto | Lista desplegable (se puede cambiar) |
| Teléfono principal | entre las que cumplen `esColumnaTelefono` (`tel`, `cel`, `whats`, `contact`): la que diga `principal`, si no la primera sin 2 ni 3 | Lista desplegable |
| Teléfono 2 / 3 | entre las de teléfono: la que contenga `2` / `3` | Lista desplegable (opcionales) |
| Variables del flujo (fecha, horario…) | `esColumnaDe(col, variable)`: alguna palabra del encabezado empieza con una de las `columnas` de la variable en `config/variables-retell.ts` | automático |
| Campos del contacto | `coincideColumna(col, campo.columnas)` con los de `config/contactos.ts` | automático |


El ID **no se toma del archivo**: sale del contacto de la base al que se
cruza cada fila (3.3).

## 3.3 Etapa 3 · Cruzar cada fila con la base de pacientes

**Entrada:** nombre de la fila + `pacientesMaestro`. **Salida:** para cada fila
un `Cruce`:

```ts
type Cruce =
  | { estado: "ok"; paciente: PacienteBase; como: "igual" | "orden" | "elegido" }
  | { estado: "sugerencia"; candidatos: PacienteBase[] }   // casi igual: confirmar
  | { estado: "varios";     candidatos: PacienteBase[] }   // empata con más de uno: elegir
  | { estado: "no_creado" }                                // no existe: dar de alta
  | { estado: "sin_nombre" };
```

Código: el `useMemo` `revisadas` de `app/campanas/nueva/page.tsx` y
`lib/nombres.ts`. Se recalcula con cada edición de celda.

**Comparación de nombres** (`compararNombres(a, b)`):

1. `limpiarNombre`: mayúsculas, sin acentos, sin signos, un espacio entre
   palabras. **La Ñ se conserva** ("PEÑA" ≠ "PENA").
2. `igual`: las palabras, en el mismo orden, son idénticas.
3. `orden`: las mismas palabras ordenadas alfabéticamente son idénticas.
4. `casi`:
   - mismo número de palabras: cada palabra de A se empareja con la **más
     parecida** de B (distancia de Levenshtein) y se suman las letras distintas;
     si la suma pasa de `MAX_LETRAS = 2` es `distinto` (corta en cuanto se pasa);
   - o un nombre es el otro **más una palabra** (`largo − corto = 1`), el
     corto tiene **al menos 3 palabras** y todas están en el largo (con menos,
     coincidirían hermanos).
5. `distinto`: todo lo demás.

**Índice.** `IndiceNombres` indexa por palabra: `buscar(nombre)` solo compara
contra pacientes que comparten **al menos una palabra exacta** (un nombre con
error en *todas* sus palabras no se encuentra, y está bien: ya no es "casi
igual"). Regresa las coincidencias ordenadas: `igual`, `orden`, `casi`.

**Decisión del cruce** (en orden):

| Situación | Resultado |
| --- | --- |
| La fila no tiene nombre | `sin_nombre` |
| La persona ya eligió paciente para esa fila **y el nombre de la fila no cambió** (`elegidos[id]`) | `ok · elegido` |
| Hay **exactamente una** coincidencia `igual`/`orden` | `ok` automático |
| Hay **más de una** `igual`/`orden` | `varios` (hay que elegir) |
| Solo hay `casi` | `sugerencia` (hasta 3 candidatos; un clic confirma) |
| Ninguna | `no_creado` (se puede dar de alta ahí mismo con `FormularioPaciente`) |

**Qué entra a la campaña:** el nombre **como está en la base**
(`nombreCompleto`), no como vino en el archivo: es el que dirá el agente.

**Campos que completa la campaña** (`completaCampana` en
`config/contactos.ts`; `completarCampos`, `lib/contactos.ts`). Se **quita** la
columna del archivo que le corresponde; el valor efectivo es el de la fila
**si `textoValido`**, y si no, el del contacto de la base; queda en las
variables **bajo la etiqueta del campo** (`Sucursal` en el ejemplo). La celda
vacía muestra de sugerencia el valor del contacto.

## 3.4 Etapa 4 · Validar cada fila según el flujo

**Entrada:** fila + `Cruce` + tipo de campaña. **Salida:** una lista de
`Problema { dato, mensaje }` por fila. **Una fila con al menos un problema es
un *conflicto* y bloquea el lanzamiento.**

Código: `problemasDe()` y `datosDe()` en `lib/validar-pacientes.ts`;
reglas de validez en `lib/datos-validos.ts`. **La misma función corre en el
navegador (para avisar) y en el servidor (para garantizar)**, así nunca
pueden contradecirse.

**Qué exige cada flujo** — la regla es: *cada flujo exige las variables que
su guion de Retell dice en voz alta*; si una faltara, Retell deja el
`{{marcador}}` sin resolver y el agente lo lee tal cual o se inventa el dato.

`datosDe(tipo)`: el nombre (dado de alta) y el teléfono siempre, más las
variables marcadas `obligatoria` en `config/variables-retell.ts` (en Entrega,
la fecha y el horario).

**Reglas de cada dato** (`problemasDe`):

| Dato | Se revisa | Mensaje si falla |
| --- | --- | --- |
| `paciente` | nombre no vacío → sin caracteres raros → cruce `ok` (hay `crmId`) | "falta el nombre" · "tiene caracteres no válidos" · "no está dado de alta como paciente" |
| `telefono` | solo el **Teléfono 1** es obligatorio y debe pasar `telefonoValido`. El 2 y el 3 son opcionales: vacíos, "NA" o inválidos **no bloquean** la campaña; el motor los salta y reparte los intentos entre los teléfonos válidos (1 solo: siempre ese; 2: alterna; 3: uno distinto por intento) | "no tiene teléfono" · `teléfono inválido ("…")` |
| una variable obligatoria | `valorDe` (la primera columna que le corresponde con un valor válido) y `valorValido` según su formato: `fecha` → `fechaISO`; `horario` → `leerRango`; `numero_en_palabras` → trae dígitos; `texto` → `textoValido` | "falta la fecha (DD/MM/AAAA)" · `no se reconoce el horario ("…") (09:00-12:00)` |

**Definiciones exactas de validez** (`lib/datos-validos.ts`):

- `hayDato(v)`: falso si, tras quitar comillas y espacios sueltos y pasar a
  minúsculas, es uno de: *vacío, na, n/a, n.a., n, nd, n/d, #n/d, #n/a, 0, -,
  --, —, ., null, none, sin dato, sin datos, ninguno, ninguna, no aplica*.
- `tieneCaracteresRaros(v)`: contiene `�` o un carácter de control
  (`\u0000-\u0008`, `\u000B`, `\u000C`, `\u000E-\u001F`, `\u007F`).
- `textoValido(v)`: `hayDato`, sin caracteres raros y **al menos 2 letras o
  números** (`\p{L}`/`\p{N}`).
- `telefonoValido(v)`: sin letras ni caracteres raros; tras quitar todo lo que
  no sea dígito, **10 dígitos**, o **12 que empiezan en `52`**, o **13 que
  empiezan en `521`**. Se ignoran espacios, guiones, puntos y paréntesis.
- Los teléfonos válidos del paciente se normalizan a E.164 al marcar (`e164()`,
  3.7). Los de 13 dígitos con `521` se marcan sin el `1`.

**Fecha** (`fechaISO`, `lib/format.ts`): un valor `AAAA-M-D` o `D/M/AAAA`
(**día primero**) → `AAAA-MM-DD`. **El día tiene que existir en el calendario** (`fechaReal()`): `10/13/2026` (mes
primero), `31/02/2026` o `29/02/2027` no se reconocen y la fila queda en
conflicto aquí, con su fila, en lugar de que la base la rechace después al
guardar. Es **la misma regla**
que usa el servidor para guardar `fecha_limite` (`fechaLimiteISO`, la variable
marcada `fechaLimite` en `config/variables-retell.ts`).

**Horario** (`leerRango`, `lib/retell-vars.ts`): quita un `am`/`pm`/`p. m.` final
**y lo ignora** (en los archivos de logística viene escrito a mano y a veces
mal: `09:00-12:00 pm` es de mañana); las horas se toman en 24 h. Acepta
`9:00-12:00`, `13-18`, `13 a 18 hrs`, separadores `-`, `–` o `a`; rechaza horas
> 23 o minutos > 59.

**Además de los conflictos por fila:**

| Revisión | Efecto |
| --- | --- |
| El mismo paciente en dos filas | Conflicto en la segunda: "es el mismo paciente que la fila N" (un paciente por campaña; lo respalda `UNIQUE(campana_id, crm_id)`) |
| Fecha **vencida** (`< hoyCDMX()`; no aplica a Calidad) | **Aviso, no conflicto**: se puede lanzar, pero a esos no se les llamará (`marcarEntregasVencidas`, 3.6) |
| Campos del contacto **no válidos** | **Aviso, no conflicto**: no se guardan en el contacto (`datosParaPaciente().rechazados`) |
| Falta la columna de nombre o de teléfono principal | No se puede lanzar (la pantalla lo dice) |
| El tipo no tiene agente configurado | No se puede lanzar |

**Resolución de conflictos en pantalla:** todas las celdas se editan
(`editarCelda`); se puede elegir/confirmar paciente (`elegir`), darlo de alta
en el momento, quitar filas sueltas, seleccionar varias y quitarlas, o
"Eliminar filas con errores". `puedeLanzar` exige: archivo cargado, columnas
de nombre y teléfono, nombre de campaña, responsable, ≥ 1 fila, **0
conflictos** y tipo con agente.

## 3.5 Etapa 5 · Lanzar: el servidor revalida y guarda

**Entrada:** `POST /api/campanas` con el cuerpo que arma `lanzar()`:

```json
{ "nombre": "Confirmación de entrega — 14 de octubre", "tipo": "entrega",
  "descripcion": "", "creadaPor": "Sabrina", "archivoOrigen": "logistica.csv",
  "columnas": ["NOMBRE DEL PACIENTE", "…"], "lanzar": true,
  "pacientes": [ { "crmId": "B-000036553", "nombre": "…",
                   "telefonoPrincipal": "55…", "telefono2": "", "telefono3": "",
                   "variables": { "Fecha": "17/10/2026", "Sucursal": "…", "…": "…" } } ] }
```

Código: `app/api/campanas/route.ts` (`POST`) y `crearCampana()` en
`lib/motor-db.ts`. **El servidor no confía en la pantalla:**

1. `sinSesion(req)` → 401 sin sesión válida (5).
2. Exige nombre, ≥ 1 paciente y `creadaPor` (400). `tipo` fuera de
   `TIPO_CAMPANA_OPCIONES` se vuelve `entrega`.
3. Lee la base completa (`listarPacientesMaestro`, de 1,000 en 1,000 filas
   por el tope de PostgREST) y, **por cada fila, vuelve a buscar el paciente
   por `crmId`** (`limpiarId`); si no existe, deja `crmId = ""`. Reemplaza el
   nombre por el de la base y completa los campos `completaCampana` igual que
   la pantalla (`completarCampos`).
4. Corre `problemasDe(fila, tipo)` **otra vez**. Si hay conflictos responde
   **400** con el conteo y hasta 5 detalles (`nombre: motivos`).
5. Rechaza `crmId` repetidos en el mismo envío (400).
6. Arma `columnas` (`columnasConCampos`): las del archivo sin las de campos
   completados, más la etiqueta de cada uno si alguna fila lo trae.
7. `crearCampana()` (abajo).
8. `actualizarDatosMaestro()`: para cada paciente, `datosParaPaciente()` decide
   qué datos **válidos** del archivo (teléfonos y campos de
   `config/contactos.ts`) se guardan **de vuelta en el contacto**; un "NA" o
   una celda vacía **nunca pisa** lo que ya tenía. Los campos se **suman** a
   los que tenía con la función `fusionar_contacto` (`datos || nuevos`), en una
   sola llamada por contacto. Un fallo aquí se
   registra y **no tumba la campaña**.
9. `void tick()`: despierta al motor **sin esperarlo**, para que la primera
   llamada no espere hasta un minuto al reloj.
10. Responde `{ campana, pacientesActualizados }`; la pantalla navega a
    `/campanas/{id}`.

**`crearCampana()` — tres pasos, a propósito:**

1. `INSERT` en `campanas` con `estado = 'borrador'` (el motor ignora los
   borradores).
2. `INSERT` en `campana_contactos` de **todas** las filas en una sola
   instrucción: `crm_id`, `nombre`, `telefono_principal`, `telefono_2/3`
   (`null` si vacíos), `variables` (jsonb con todas las columnas),
   `fecha_limite` (`fechaLimiteISO`; `null` si el flujo no tiene fecha límite),
   `proximo_intento_en = ahora` (listos para el primer intento). Si falla, se
   **borra la campaña** para no dejar basura.
3. `UPDATE campanas SET estado = 'en_espera', lanzada_en = now()` (condicionado a
   `estado = 'borrador'`); si falla, se borra la campaña.

Si la campaña naciera `en_espera` y los pacientes se guardaran después, un
pulso del motor entre los dos pasos la vería **vacía** y la marcaría
`completada`; los pacientes se guardarían luego y nadie les llamaría (medido:
21 de 40 campañas de 700 pacientes con el motor despertando cada 150 ms). Por
eso la campaña se activa **al final**.

`lanzada_en` es **el lugar en la cola** (3.6): se fija al activar, no al crear.


## 3.6 Etapa 6 · La cola y el motor: a quién le toca y cuándo

**La cola es una tabla.** No hay broker ni cola externa: `campana_contactos`
**es** la cola. Un paciente "está en la fila" si `estado = 'pendiente'` y su
campaña está `en_espera`/`en_progreso`; "le toca" cuando
`proximo_intento_en <= now()`.

### 3.6.1 El trabajador y los despertadores

El motor son **dos cosas separadas**:

```
   DESPERTADORES  (deciden CUÁNDO)              EL TRABAJADOR  (hace el TRABAJO)

   1. se lanzó una campaña   ── void tick() ─┐
   2. colgó una llamada      ── pg_net POST ─┼──►  tick(): revisa el estado del mundo
   3. llegó el análisis      ── pg_net POST ─┤      y actúa. No recibe instrucciones
   4. reloj de 60 s          ── setInterval ─┘      ni sabe quién lo despertó.
   5. "esperando análisis"   ── setTimeout 6 s ──►   (si 3 lo despiertan a la vez, corre UNA vez)
```

| Despertador | Dónde está | Notas |
| --- | --- | --- |
| Reloj | `instrumentation.ts` → `register()` | `setInterval(correr, intervaloSeg()*1000)` más una ejecución inmediata. **Solo** si `NEXT_RUNTIME === "nodejs"` y `MOTOR_ACTIVO === "1"` (apagado por omisión: que un `npm run dev` ajeno llame a pacientes sería el peor accidente del proyecto) |
| Campaña lanzada | `POST /api/campanas` | `void tick()` sin esperar |
| Llamada colgada | disparador `trg_avisar_motor` (`avisar_al_motor()`, que lee la URL y el secreto de **Vault**: `motor_url`, `motor_secret`) | `net.http_post` a `/api/motor/tick` con `x-motor-secret`, cuando `end_timestamp` pasa de nulo a valor (UPDATE) o llega ya terminada (INSERT) |
| Análisis listo | disparador `trg_avisar_motor_analisis` | Mismo aviso cuando llega el análisis |
| Espera de análisis | `cerrarTerminadas()` | `setTimeout(() => tick(), 6000)` si alguna llamada colgó pero su análisis no está |

**Los avisos de la base son aceleradores, no eslabones**: si uno se pierde, el
reloj recoge el trabajo en el siguiente pulso. El reloj no puede quitarse
porque hay trabajo que **no genera evento**: que *llegó la hora* de un
reintento agendado.

`tick()` es **de un solo vuelo por proceso**: la variable de módulo `corriendo`
hace que un segundo pulso simultáneo regrese `"Ya hay un tick en curso."`. La
exclusión **entre procesos** no es de la app: la da la base (3.6.3 y 4.5).

`POST /api/motor/tick` valida `x-motor-secret` contra `MOTOR_SECRET` (si la
variable no existe, **acepta a cualquiera**; en producción es obligatoria).
`GET /api/motor/tick` solo informa la configuración (`activo`, `simulado`,
`maxSimultaneas`, `horario`, `dentroDeHorario`, `seRetomaEn`) y **no dispara
nada**.

### 3.6.2 Lo que hace cada pulso, en orden

`tick()` en `lib/motor.ts` (el orden importa: **primero libera lugares y luego
los ocupa**):

| # | Función | Qué hace |
| --- | --- | --- |
| 1 | `guardarPendientes()` | Reintenta guardar el "en curso" de llamadas que ya salieron pero cuya escritura falló (mapa en memoria `porGuardar`) |
| 2 | `cerrarTerminadas()` | Lee el resultado de cada paciente `en_curso`, lo clasifica y lo cierra o agenda su reintento (3.9 y 3.10). **Corre aunque sea fuera de horario**: si una llamada terminó a las 20:01, su resultado se guarda |
| — | `copiarEnSegundoPlano()` | Manda copiar las grabaciones que falten (3.10.5), sin esperar |
| 3 | `rescatarAtorados()` | Regresa a la fila a quien lleva > 15 min `marcando`/`en_curso` (`actualizado_en < now()−15 min`): un aviso que nunca llegó, un reinicio a media llamada. Sin esto ocupa un lugar de los simultáneos para siempre. Si la campaña se canceló, queda `cancelado` |
| 4 | `barrerCanceladas()` | Todo `pendiente` de una campaña `cancelada` pasa a `cancelado` (cubre una cancelación a medias) |
| 5 | `marcarEntregasVencidas()` | `pendiente` con `fecha_limite < hoy` (hora de México) pasa a `fallida` con nota "No se llamó: la fecha de entrega … ya pasó" y `requiere_reintento = true` |
| 6 | `marcarPendientes()` | **Solo si `dentroDeHorario(ahora)`**: pide turnos y crea las llamadas (3.6.3 y 3.7) |
| 7 | `actualizarCampanas()` | Completa campañas sin trabajo pendiente y alterna `en_espera`/`en_progreso` |

Devuelve un `ResultadoTick { corrio, cerradas, marcadas, activas, simulado, logs }`.
El reloj solo imprime el registro cuando hubo `cerradas` o `marcadas`
(salvo avisos explícitos con `console.warn`).

**Horario** (`lib/motor-horario.ts`): `MOTOR_HORARIO="HH:MM-HH:MM/d,d,…"`
(días 0=domingo … 6=sábado, **hora de Ciudad de México**, vía `Intl`, sin
depender de la zona del servidor). **Sin la variable no hay restricción.** Un
formato mal escrito se ignora (no detiene las llamadas en silencio).
`siguienteHoraPermitida()` recorre hasta 7 días y devuelve el inicio de la
siguiente ventana: así un reintento que cae fuera de horario **se recorre**, no
se pierde ni adelanta el siguiente. Las fechas de "hoy" siempre son de México
(`hoyEnMexico()`): la fecha UTC cambia a las 18:00 de aquí y una entrega de
hoy se daba por vencida a media tarde.

### 3.6.3 A quién le toca: SQL

`marcarPendientes()` ya **no** cuenta ni elige: llama a **una función de la
base**, `tomar_pendientes_con_tope(tope)`, que usa `tomar_pendientes(limite)`
(las dos en `supabase/esquema.sql`; aquí resumidas, sin `public.` ni
`search_path`). `zona` es la zona horaria del "hoy" de la salvaguarda de fecha;
por omisión `America/Mexico_City`.

```sql
create or replace function tomar_pendientes_con_tope(tope int, zona text default 'America/Mexico_City')
returns setof campana_contactos language plpgsql as $$
declare libres int;
begin
  perform pg_advisory_xact_lock(hashtext('tomar_pendientes'));   -- un repartidor a la vez
  select tope - count(*) into libres
    from campana_contactos where estado in ('marcando', 'en_curso');   -- índice idx_cc_activos
  if libres <= 0 then return; end if;
  return query select * from tomar_pendientes(libres, zona);
end; $$;

create or replace function tomar_pendientes(limite int, zona text default 'America/Mexico_City')
returns setof campana_contactos language plpgsql as $$
begin
  return query
  with elegidos as (
    select cp.id
    from campana_contactos cp
    join campanas c on c.id = cp.campana_id
    where cp.estado = 'pendiente'
      and c.estado in ('en_progreso', 'en_espera')
      and cp.proximo_intento_en is not null
      and cp.proximo_intento_en <= now()
      and (cp.fecha_limite is null
           or cp.fecha_limite >= (now() at time zone zona)::date)
    order by (cp.intento_actual > 0) desc,      -- reintentos primero
             c.lanzada_en asc nulls last,       -- campaña más antigua
             cp.proximo_intento_en asc          -- el más atrasado
    limit limite
    for update of cp skip locked                -- dos pulsos nunca toman al mismo
  )
  update campana_contactos cp set estado = 'marcando'
    from elegidos e where cp.id = e.id
  returning cp.*;
end; $$;
```

**Por qué es así:**

- **`FOR UPDATE … SKIP LOCKED` + `UPDATE … RETURNING`**: elegir y apartar es
  atómico. Dos pulsos simultáneos nunca reciben al mismo paciente (probado con
  20 conexiones: 1,800 turnos, 0 duplicados). El apartado deja al paciente en
  `marcando`, un estado de segundos que existe solo para esto.
- **El candado `pg_advisory_xact_lock`** serializa el *conteo* de activas y el
  apartado: con dos servidores vivos, el segundo espera milisegundos y ve las
  llamadas del primero. Antes la app contaba y luego pedía (dos pasos) y dos
  servidores sumaban el doble del tope (9 con tope 5 en la app; 15 con tres en
  la base sola). Se suelta solo al terminar la transacción.
- **El tope es global**: `MOTOR_MAX_SIMULTANEAS` es la capacidad de la línea,
  no por campaña. Tres campañas se reparten los lugares.
- **Orden:** reintentos vencidos primero (salen a su hora: 10 min, 10 min,
  1 h), luego la campaña lanzada primero, luego el más atrasado. Si la
  campaña más antigua no tiene a nadie listo, el hueco lo toma la siguiente.
- **La fecha de entrega** se compara contra el día en la zona `zona` dentro de
  la propia función.
- **Índices de la cola:** `idx_cc_pendientes` (parcial, `estado = 'pendiente'`)
  para elegir e `idx_cc_activos` (parcial, `marcando`/`en_curso`) para contar
  las activas y para el cierre (`cerrarTerminadas`), que corren en cada pulso.

### 3.6.4 Estado de la campaña

`actualizarCampanas()`: para cada campaña `en_espera`/`en_progreso`, cuenta
pacientes `pendiente/marcando/en_curso`; **0 → `completada`**. Si no, cuenta
`marcando/en_curso`: **> 0 → `en_progreso`**, si no `en_espera`. Una campaña con
todos sus pacientes esperando un reintento queda `en_espera` y **cede el
turno** a la siguiente.

## 3.7 Etapa 7 · Crear la llamada en Retell

`marcarPendientes()` recibe los pacientes ya apartados (`marcando`) y los
procesa **uno por uno** (`marcarUno`); un error con uno no detiene a los demás.

**Antes del bucle:**

- `tipos`: `campana_id → tipo` (consulta a `campanas`), para elegir agente.
- `ocupados`: los números de los pacientes `en_curso` (con su
  `telefono_proximo`/rotación). **Dos pacientes pueden compartir teléfono**
  (hermanos, misma casa): si se marcaran juntos, el segundo daría ocupado y
  gastaría un intento. Si su número ya está en llamada, el paciente **vuelve a
  la fila +60 s sin gastar el intento**. Esta protección es **por servidor**
  (con dos servidores y un teléfono compartido podrían coincidir; en las
  pruebas no ocurrió, pero no está garantizado por la base).

**`marcarUno(p, i)`:**

| Paso | Detalle |
| --- | --- |
| Intento y teléfono | `intento = intento_actual + 1`; `cual = telefono_proximo \|\| telefonoDeIntento(intento, p)`; `numero = e164(numeroDe(p, cual))` |
| Sin config de Retell | Si falta `RETELL_API_KEY` o `RETELL_FROM_NUMBER` (y no es simulado), `marcarPendientes` no aparta a nadie: los pacientes siguen en la fila, el pulso lo anota y la consola lo avisa una vez |
| Modo simulado | Solo con `MOTOR_SIMULADO=1`: pone `en_curso` con `call_id = "sim_…"` y regresa. El pulso siguiente lo cierra como `confirmada` (`cerrarTerminadas`). **No pasa por la recomprobación de campaña** |
| Agente | `agenteDe(tipo)`; sin él: `fallida` con nota "El flujo … todavía no tiene un agente" |
| Separación | `if (i > 0) await dormir(1100)`: **Twilio acepta 1 llamada nueva por segundo** (CPS) |
| **Recomprobación** | Vuelve a leer `campanas.estado`. Entre apartar y marcar pasan segundos (1.1 s por llamada previa del lote); si pausaron, el paciente vuelve a `pendiente` sin gastar el intento; si cancelaron, queda `cancelado` |
| Crear la llamada | `crearLlamada()` (abajo) |
| Guardar `en_curso` | `estado=en_curso`, `intento_actual=intento`, `call_id`, `ultimo_intento=now`. Si falla, **se reintenta una vez**; si falla otra vez se guarda en `porGuardar` y se reintenta al inicio de cada pulso. **Nunca** se marca `fallida` una llamada que ya salió |

**La petición a Retell** (`lib/retell-server.ts`, `crearLlamada`):

```
POST https://api.retellai.com/v2/create-phone-call
Authorization: Bearer RETELL_API_KEY
{
  "from_number": "<RETELL_FROM_NUMBER>",            // +52XXXXXXXXXX
  "to_number": "+52XXXXXXXXXX",                     // e164()
  "override_agent_id": "<agente del tipo>",
  "retell_llm_dynamic_variables": { …3.7.1… },
  "metadata": { "tipo", "campana_id", "contacto_id", "crm_id", "nombre", "intento" }
}
→ 201 { "call_id": "call_…", "agent_id": "agent_…" }
```

`e164(tel)`: 13 dígitos que empiezan con `521` → `+52` y los 10 últimos (el
`1` de celular ya no se marca); si empieza con `+`, conserva los dígitos; 10 dígitos → `+52…`; 12
que empiezan con `52` → `+…`; si no, `+` y los dígitos. `metadata` **viaja a
`retell_calls.raw_payload`**: ahí queda con qué campaña y contacto se hizo cada
llamada, aunque la app no lo lee (la liga por `call_id`).

**Errores de la creación** (`catch` de `marcarUno`):

| Error | Qué se hace |
| --- | --- |
| Texto que cumple `/10004\|concurrency\|503\|cps\|rate limit\|too many/i` (**falta de capacidad**) | El paciente regresa a `pendiente` +60 s **sin gastar el intento**; **el resto del lote regresa a la fila de inmediato** (si no, quedarían `marcando` 15 min hasta el vigilante) |
| Cualquier otro (número inválido, llave, red) | `estado = fallida`, `intento_actual = intento`, `proximo_intento_en = null`, nota con el error; y un renglón en `intentos_llamada` con `error` |

### 3.7.1 Variables que recibe el guion

`construirVariablesRetell(nombre, telefono, variables, crmId, tipo)` en
`lib/retell-vars.ts`: las fijas (abajo), las del flujo según
`config/variables-retell.ts` (columna, formato) y todas las columnas crudas. **Retell no declara variables**: cualquier clave que
llegue queda disponible como `{{clave}}` en el guion. **Si una no llega,
Retell deja el `{{marcador}}` sin resolver** y el agente lo lee tal cual o
lo inventa (pasó dos veces en JIVI).
Por eso las de la tabla se mandan **siempre**, aunque vayan vacías.

Orden de armado: (1) todas las columnas del archivo, crudas, con su
encabezado como clave; (2) las columnas reconocidas, mapeadas y formateadas;
(3) las que siempre van.

| Variable | Valor | Cómo se calcula | La usa |
| --- | --- | --- | --- |
| `nombre_paciente`, `nombre` | Nombre completo **como está en la base** | Pasado tal cual (el archivo no separa nombre de apellidos y el orden cambia) | todos |
| `nombre_hablado` | Ese mismo nombre con cada palabra en minúsculas y la primera letra en mayúscula (`Juan Pérez López`) | Palabra por palabra, sin separar nombre de apellidos. **Es lo que el agente dice en voz alta**: las voces deletrean los apellidos en MAYÚSCULAS que no reconocen. `nombre_paciente` no se toca porque la app lo usa para reconocer frases como "no conozco a Ana" | todos |
| `crm_id` | ID del paciente | No se dice; queda registrado | — |
| `fecha_entrega` | `lunes 5 de octubre` | `formatearFechaLarga`: `AAAA-M-D` o `D/M/AAAA` → día de la semana y mes **en español**. Si no se puede interpretar, **se manda el texto original**; `""` si no hay columna | Entrega |
| `hora_entrega` | `9 AM a 12 PM`, `una a 6 PM` | `formatearHora`: rango en 24 h → 12 h; la hora 1 se escribe **"una"** (la voz leería "uno a seis"); ignora el `am/pm` del archivo; **sin "de" inicial** (el guion ya dice "en un horario de …"); `""` si no hay columna | Entrega |
| `telefono` | `+52XXXXXXXXXX` | El número marcado | — |

**Datos que se dicen en voz alta, mejor como frase ya redactada:** en JIVI,
cuando solo se mandaban cantidades sueltas, el modelo las inventaba y la voz
leía "1" como "uno" ("uno frasco"). La solución fue armar la frase en la app
(`cantidadEnPalabras` en `lib/retell-vars.ts` sigue disponible como
formateador) y que el guion solo la repita.

**Por qué el horario va sin "de":** los primeros transcripts decían "en un
horario **de de** 9:00…". El guion ya trae el "de".

## 3.8 Etapa 8 · La conversación y el webhook

Esto ocurre **fuera de este repositorio** (Retell y Supabase), pero la app
depende de sus detalles.

**El agente.** Cada tipo tiene su agente en Retell (flujo conversacional por
nodos). Las llamadas usan **la versión más reciente del agente, aunque no
esté publicada** (comprobado el 2 de octubre de 2026): un cambio guardado en
Retell llega a los pacientes de inmediato. Parámetros relevantes (consultados
el 13 de octubre): duración máxima 10 min en Entrega y Vida, 14.4 en Calidad;
corte por silencio ~61 s; cuelga al detectar buzón de voz; sensibilidad a
interrupciones 0.9.

**Nodos y frases.** Algunos nodos son **texto fijo** (se dicen tal cual) y
otros **prompt** (el agente los redacta en cada llamada). La app reconoce
pasos por frases (3.9): las frases reconocidas deberían ser de texto fijo. El
nodo global **EXTEMP** salta cuando el paciente menciona cualquier problema de
salud, síntoma, lesión o accidente. Está en los **tres** agentes (Entrega,
Vida y Calidad) con el mismo texto y la misma condición.

**El webhook.** Cada agente tiene como *Webhook URL*
`https://<proyecto>.supabase.co/functions/v1/retell-webhook` (**no
apunta a la app**). Un agente sin esa dirección no sirve: su llamada nunca
llega a la base y el vigilante la rescata a los 15 min y **vuelve a marcarle al
paciente**. Retell manda, al colgar, dos avisos casi juntos: `call_ended`
(termina, con transcripción y grabación) y, ~2 s después, `call_analyzed`
(análisis). La función **escribe cada aviso sobre la fila de `retell_calls`**
(clave `call_id`).

**Lo que la app lee de `retell_calls`:** `call_id`, `call_status`
(`ongoing · ended · not_connected · error`), `disconnection_reason`
(`user_hangup`, `agent_hangup`, `dial_no_answer`, `dial_busy`,
`user_declined`, `voicemail_reached`, `inactivity`…), `start_timestamp`,
`end_timestamp`, `duration_ms`, `transcript`, `recording_url`,
`call_analysis` y `custom_analysis_data` (jsonb) y `collected_dynamic_variables`
(jsonb). La tabla **solo tiene esas columnas**: los campos propios de cada
flujo (lo que define el análisis post-llamada del agente) viajan dentro de
`custom_analysis_data` y `collected_dynamic_variables`, y los lee el flujo
(3.9). Todo lo demás que manda Retell queda en `raw_payload`.

**Los dos problemas del análisis y sus remedios:**

| Problema | Remedio |
| --- | --- |
| El motor despierta con `call_ended` y lee la fila **antes** de que llegue el análisis | `completarAnalisis()` (3.9): si una llamada conectada no trae análisis, lo pide a Retell (`GET /v2/get-call/{id}`); si Retell aún no lo tiene, **no cierra** y reintenta a los 6 s; pasados **3 min** cierra con lo que haya |
| La función guardaba cada aviso sobre la fila completa: si `call_ended` se procesaba al último, **borraba el análisis** (pasó en ~1 de cada 4 llamadas largas en JIVI) | La función ya solo escribe los campos que traen valor (`supabase/functions/retell-webhook/index.ts`). El disparador `trg_conservar_analisis` sigue como segunda red: `BEFORE UPDATE` que conserva el análisis anterior si el nuevo viene vacío (`coalesce(new, old)`) |

**Disparadores en `retell_calls`:** `trg_avisar_motor` (UPDATE de
`end_timestamp`), `trg_avisar_motor_alta` (INSERT ya terminada),
`trg_avisar_motor_analisis` (llega el análisis) y `trg_conservar_analisis`.
`avisar_al_motor()` lee la URL de la app y el `MOTOR_SECRET` de **Vault**
(`motor_url`, `motor_secret`): si la app cambia de dominio o de secreto, se
actualiza el secreto en Vault (`vault.update_secret`), sin tocar el esquema.
Sin esos secretos la función no avisa; no se rompe nada, el reloj sigue, pero
la reacción pasa de ~3 s a hasta 60 s.

**Las horas de Retell no sirven para medir retrasos:** en una llamada que
nadie contestó, su "inicio" es cuando se rindió de timbrar y dura 0 ms. La
hora de marcado la anota el motor (`ultimo_intento` → `ejecutado_en`).

## 3.9 Etapa 9 · Leer y clasificar el resultado

`cerrarTerminadas()` busca los pacientes `estado = 'en_curso'` con `call_id`:

1. Los `sim_…` (modo simulado) se cierran solos como `confirmada`.
2. Para los reales, arma `tipo` y `cancelada` por campaña y llama a
   `leerResultados(callIds, tipos, esperando)`: lee de `retell_calls` solo las
   columnas que usa la clasificación (sin `raw_payload`); a cada fila le pasa
   `completarAnalisis(r)` y, si está lista, `clasificarLlamada(r, tipo)`.
3. Cada paciente se cierra **por separado** con `cerrarUna` dentro de un
   `try/catch`: si la base falla con uno, se anota y ese paciente se reintenta en
   el siguiente pulso. Antes, un solo error abortaba todo el pulso y, repetido,
   dejaba trabado el motor de todas las campañas.

**`completarAnalisis(r)`** devuelve `true` si ya se puede clasificar: la
llamada no está conectada (no terminó, `not_connected`, o `duration_ms = 0`), o
ya tiene `custom_analysis_data`; sin config de Retell también `true`. Si no, pide
la llamada a Retell y, si trae análisis, lo pone en la fila; si no trae y
colgó hace menos de 3 min, `false`.

### 3.9.1 Tres capas: Retell extrae, el flujo decide, el núcleo recibe un contrato

1. **Retell extrae** el análisis post-llamada con los campos que define el
   agente de cada flujo (`custom_analysis_data`) y las variables que extrajo
   durante la llamada (`collected_dynamic_variables`).
2. **El flujo decide** con su función `clasificar(llamada)`
   (`lib/flujos/`). Recibe `{ transcript, analisis, variables,
   duracionSegundos, fila }` y devuelve una `Clasificacion`. Hay dos formas:
   - `clasificarPorAnalisis` (`lib/flujos/por-analisis.ts`): lee el contrato
     directo del análisis (`resultado`, `motivo`, `reintentar`,
     `numero_equivocado`/`_frase`, `requiere_humano`/`_motivo`,
     `fecha_reprogramada`). Es el punto de partida de un flujo nuevo: sin
     código, solo configurando el análisis en Retell. Sin `resultado`, la
     llamada cuenta como sin contacto y se reintenta.
   - Reglas propias, como **Entrega** (`lib/flujos/entrega.ts`, el ejemplo de
     JIVI): además del análisis lee la transcripción paso a paso (tabla de
     abajo). Las ayudas para leer la transcripción (`leerTurnos`, `recorrer`,
     `dijoNumeroEquivocado`…) están en `lib/flujos/transcripcion.ts`.
   El registro de flujos es `lib/flujos/index.ts` (tipo de campaña → flujo).
3. **El contrato** (`Clasificacion`, `lib/flujos/tipos.ts`): `resultado`
   (`confirmada · no_confirmada · requiere_humano · sin_contacto`), `motivo`,
   `reintentar`, `datoIncorrecto`, `porque`, `fechaReprogramada`, `detalle`,
   `seguimiento`. `aResultado` (`lib/retell-calls.ts`) lo convierte en el
   `ResultadoLlamada` que guarda el motor, con los valores por omisión:
   reintenta solo en `sin_contacto`; un motivo desconocido cuenta como
   `otro`; con `datoIncorrecto` el motivo es `numero_equivocado`/`no_reconoce`
   y ese teléfono se descarta. **`reintentar` va aparte del resultado a
   propósito:** "no disponible" es una no confirmada **y** merece otro
   intento, porque no se habló con quien debía contestar.

Antes de llamar al flujo, el núcleo resuelve lo que es igual en cualquier
llamada (pasos 0 a 2). El resto de la tabla es el flujo de Entrega.
Evalúa **en este orden** y se queda con lo primero que aplique:

| # | Condición | Resultado | ¿Reintenta? |
| --- | --- | --- | --- |
| 0 | Sin `end_timestamp` y `call_status` no terminal | `terminada = false`, `en_curso` | — |
| 1 | `call_status = not_connected` o `disconnection_reason` en `NO_CONTESTO` (`dial_busy`, `dial_no_answer`, `dial_failed`, `voicemail_reached`, `machine_detected`, `no_answer`, `user_declined`, `registered_call_timeout`) | `sin_respuesta` (o `fallida` si `esFallaTecnica`: `error*`, `dial_failed`, `user_declined`, permiso/pago) con la explicación en español | **sí** |
| 2 | La transcripción coincide con `BUZON` (`buzón de voz`, `graba tu mensaje`, `deja tu mensaje`, `después del tono`, `no está disponible en este momento`, `voicemail`) | `sin_respuesta` "Entró al buzón de voz" | **sí** |
| 3 | **Nadie habló** (Entrega): ningún turno de la persona de más de 2 caracteres | `sin_respuesta` "Contestaron pero no hubo conversación" | **sí** |
| 4 | **Requiere a una persona** (Entrega): en el análisis, `situacion_extemporanea` verdadero o `keyword_detectada` no vacía (un tema de salud) | `completada · requiere_humano`; el porqué en `palabra_clave` | no |
| 5 | La transcripción contiene la frase de cierre (`CIERRE_CONFIRMACION`) | `completada · confirmada` | no |
| 6 | Hubo conversación, sin cierre: ver abajo | `completada · no_confirmada` | según el paso |

**Paso 6, dónde se quedó la llamada** (`recorrer` sobre la transcripción):

| Situación | Motivo | ¿Reintenta? |
| --- | --- | --- |
| Hay paso y el agente cerró con "asesor se volverá a comunicar" (el guion solo lo dice **después de un no**) | el del paso (`alDecirNo.motivo`) | el del paso |
| No hay paso reconocido, o el paciente no respondió sí/no a la última pregunta | `colgo` ("se cortó antes de terminar") | **sí** |
| Dijo **sí** al último paso y la llamada no siguió | `colgo` | **sí** |
| Dijo **no** al último paso | el del paso | el del paso |

**Entrega** (`PASOS_ENTREGA`, orden del guion):

| Paso | Frase que lo reconoce (regex, sin distinguir mayúsculas) | Si dice no |
| --- | --- | --- |
| `autorizada_disponible` | `alguna de estas personas` · `también lo puede recibir` | `horario` (no reintenta) |
| `autorizada` | `persona autorizada` | `no_disponible` · **reintenta** |
| `disponibilidad` | `estar[aá] disponible el` · `en un horario de` | `horario` |
| `documentacion` | `documentaci[oó]n completa` · `vigencia de derechohabiente` · `registro de infusiones` | `documentacion` |
| `confirmacion` | `desea confirmar la entrega` · `tiempo l[ií]mite de espera` | `no_quiso_confirmar` ("sin motivo declarado") |

`autorizada_disponible` va **antes** que `autorizada` a propósito: el agente, tras un "no" a la disponibilidad, ofrece a las personas autorizadas ("el medicamento también lo puede recibir una persona autorizada. ¿Alguna de estas personas estará disponible…?"); esa frase también contiene "persona autorizada". Un **"no" claro** ahí significa que **nadie podrá recibirlo**: queda **No confirmada · Horario**, sin reintento. En cambio, el "no" a "¿es usted persona autorizada para recibirlo?" (quien contesta dijo que no es el paciente) sigue siendo `no_disponible` con reintento.

**Sí/no claro (`estricto`).** En `autorizada_disponible` solo cuenta como "no" (o "sí") una respuesta **corta (máx. 6 palabras) que empieza por el no/sí**, juntando todos los turnos del paciente desde la pregunta (la transcripción parte las frases). "No", "No, no hay nadie", "Nadie" → no. "No sé", "No te preocupes, no pedí nada", "Mal número" → **ambiguo**: no se interpreta; si la llamada se corta ahí queda `colgo` con **reintento**. Así, quien cuelga de la nada o contesta algo fuera del guion no queda mal clasificado como "no hay nadie".

**Datos incorrectos (`detectarDatoIncorrecto()`, `lib/retell-calls.ts`).** Dos motivos nuevos, ambos **No confirmada**, que significan "ese teléfono no sirve":

| Motivo | Cuándo se marca | Señal |
| --- | --- | --- |
| **Número equivocado** (`numero_equivocado`) | La persona dice que el número está mal, que no conoce al paciente, que ya no vive ahí o que cambió de número. **Una sola frase explícita basta** | 1) `custom_analysis_data.numero_equivocado` de Retell, **solo si la llamada no avanzó** (el modelo de Retell se equivoca a veces: en pruebas marcó "no conozco al doctor"); 2) frases sobre lo que dijo la **persona** (nunca el agente), valen aunque el análisis no llegue. **Fuertes** (valen siempre): "número equivocado/mal/incorrecto", "se equivocó", "marcó mal", "no conozco a esa persona/a <nombre>", "cambié de número", "ya no es mi número", "este número es nuevo", "no es su número", "otro número", "ese nombre no me suena", "no sé de quién me habla", "se confundió", "está equivocado". **Débiles** ("aquí no hay/no vive/no es", "ya no vive/trabaja aquí", "no hay ninguna Ana aquí", "nadie se llama así"): valen **solo si la misma frase no habla de un momento** (ahorita, en casa, salió, más tarde, horario) **ni de una relación con el paciente** ("pero soy su hija"). No se marcan: "no hay nadie ahorita", "no está en casa", "aquí no vive el doctor, pero Ana es mi hija", "falleció" (caso aparte que requiere una persona) |
| **No reconoce la entrega** (`no_reconoce`) | **Dos o más** fragmentos de confusión ("¿de qué medicamento me habla?", "no pedí nada", "no entiendo") **y** la llamada no pasó de las primeras preguntas (identidad, disponibilidad, personas autorizadas) | `custom_analysis_data.no_reconoce_entrega` (con al menos 1 fragmento) o ≥ 2 fragmentos por frases |

Retell: **no se agregó ningún nodo global** al guion de voz para cerrar la llamada en estos casos — en pruebas por texto los nodos también cerraban llamadas de pacientes reales ("no conozco al doctor", "no sé de qué documentos me habla"). En cambio **sí se agregaron (19 oct 2026) tres campos al análisis al colgar** del agente de voz (`numero_equivocado`, `numero_equivocado_frase`, `no_reconoce_entrega`; no cambian lo que dice el agente). Probados por texto con el mismo modelo de análisis (gpt-4.1): 16 de 17 conversaciones bien marcadas; la que falló (confusión después de aceptar la entrega) la ignora la app porque la llamada ya avanzó.

Nunca se marca si la llamada terminó **confirmada** o con **evento adverso**. No son número equivocado: "no está", "no puede contestar", "no soy Ana, soy su hermana". Una sola duda aislada ("¿qué medicamento, perdón?") tampoco es "no reconoce". Va después de confirmada/evento adverso y **antes** de leer en qué paso se quedó (por eso "está mal el número" + un "no" ya no es "no estaré").

**Qué hace el motor con un teléfono incorrecto (`cerrarUna` y `marcarUno`, `lib/motor.ts`):**
1. Anota el teléfono en `telefonos_incorrectos` (`lib/datos-incorrectos.ts`).
2. Si el paciente tiene **otro teléfono distinto que no esté descartado**, agenda el siguiente intento con él (la misma espera de siempre). El orden es el del archivo (principal, 2, 3), tomando el que sigue al usado y dando la vuelta. Sin descartes la rotación es la de siempre.
3. Si no queda ninguno (o era el único), el paciente termina **No confirmada · Número equivocado / No reconoce la entrega**, en seguimiento, con la nota.
4. El descarte vale **solo para esa campaña** (esa gestión): `telefonosDescartados()` lo calcula con los intentos de la misma `campana_contactos` que terminaron en número equivocado / no reconoce, y `marcarUno` salta esos números (los reintentos siguen con los otros teléfonos; si no queda otro, termina al paciente). **Una campaña nueva sí vuelve a llamar** al mismo paciente y número. El renglón de *Datos incorrectos* es solo el aviso para corregir el dato; no bloquea llamadas. El renglón abierto es único por contacto + teléfono + campaña (`ux_telefonos_incorrectos_abiertos`), así que cada campaña deja el suyo.

**Dónde se ve:** pantalla **Datos incorrectos** (menú; `app/datos-incorrectos`, API `/api/datos-incorrectos`: paciente, teléfono marcado, tipo, lo que dijo, campaña, enlace a la llamada; acciones "Corregir teléfono" y "El teléfono sí es correcto") y el filtro **Datos incorrectos** dentro de cada campaña (por el motivo del paciente).

**Pide otro horario.** Si el paciente dice que no al final (`confirmacion`, que sería "sin motivo declarado") pero Retell extrajo una `fecha_reprog` ("viernes dieciséis de una a seis"), se guarda como **No confirmada · Horario**, sin reintento, con la fecha pedida en la nota. `fecha_reprog` sale del análisis de la llamada (`custom_analysis_data`).

**Cierres:** `CIERRE_CONFIRMACION = /(queda|quedo|quedó)\s+confirmada|confirmada\s+para\s+el\s+d[ií]a/i`
y `CIERRE_ASESOR = /asesor se volver[aá] a comunicar/i`.

**Cómo se lee la transcripción:**

- `leerTurnos`: una línea `Agent:`/`Assistant:`/`User:` abre un turno; **las
  líneas sin prefijo continúan el turno anterior** (el guion puede traer saltos
  de línea dentro de un mensaje; descartarlos perdía el "¿Podrá asistir?" de
  Vida).
- `recorrer(turnos, pasos)`: cada vez que un turno del **agente** coincide con
  un paso, se anota como el último paso y se espera respuesta; la siguiente
  respuesta del **paciente** que sea sí o no (un "mmm" no cuenta) es la que
  vale.
- `respuesta(texto)`: primero busca **negación** (`NIEGA`: no, nop, ninguno,
  todavía no, aún no, me falta*, falta*, no tengo, no cuento, negativo, no
  soy, no está, se equivoc…); si no hay, busca **afirmación** (`AFIRMA`: sí,
  claro, correcto, así es, por supuesto, ajá, exacto, ya los tengo, adelante,
  de acuerdo, está bien…); si no, `?`. **Si hay negación, gana**: "sí, pero no
  los tengo" es un no.
- **La confirmación exige la frase de cierre**, no el análisis de Retell: el 15
  de septiembre el análisis marcó confirmada una llamada que terminó en "no
  tengo los frascos". Confirmar algo que el paciente no confirmó es el error
  más caro del flujo. Efecto de que cambie la redacción del cierre: **nada se
  marca confirmado** (el lado seguro del error).
- **Si se cambia la redacción de una pregunta en Retell, hay que actualizar su
  patrón**; si no, un "no" ahí se lee como llamada cortada y se reintenta.

**Por qué "sin motivo declarado" y no "horario":** el 23 de septiembre una
paciente dijo sí a horario, documentos y frascos y al final "ay, no, no voy a
poder"; el análisis lo etiquetó "horario". Registrar un motivo que no se sabe
manda al monitor a resolver el problema equivocado.

### 3.9.2 Requiere a una persona (en JIVI, "evento adverso")

`requiere_humano` es el resultado genérico para escalar a una persona. En
Entrega se detecta en Retell, en dos lugares: (1) **durante la llamada**, el
nodo global EXTEMP, que dice su mensaje; (2) **al colgar**,
`situacion_extemporanea` y `keyword_detectada` del análisis, que es lo que lee
el flujo (paso 4, antes de leer la confirmación). El resultado es
`completada · requiere_humano` con el porqué en `palabra_clave`, pasa a
seguimiento y no se reintenta. En un flujo nuevo basta con
`requiere_humano` y `requiere_humano_motivo` en el análisis. En Calidad los tres nodos (y en Entrega el del saludo "¿Cómo se encuentra?") que antes avanzaban con una transición "siempre" ahora avanzan por condición ("el usuario respondió o comentó algo"); con "siempre" el nodo global EXTEMP no se evalúa a media encuesta. La condición de EXTEMP y el análisis excluyen negar el síntoma ("no me duele nada") y los problemas de un objeto ("el empaque llegó golpeado"). Pruebas: resumen en `pruebas.md`. En Calidad el evento adverso tiene su tarjeta en el reporte y se ve
como estatus del paciente aunque la encuesta haya quedado incompleta.
Pendiente: EXTEMP dice "le voy a comunicar con un
representante, no cuelgue" y después termina la llamada; no hay transferencia.

### 3.9.2b Datos incorrectos: la misma regla en los tres flujos

"Número equivocado" y "no reconoce" se detectan igual en Entrega, Vida y
Calidad (`detectarDatoIncorrecto` en `lib/retell-calls.ts`): por el análisis de
Retell (`numero_equivocado`, `numero_equivocado_frase`, `no_reconoce_entrega`,
presentes en los **tres** agentes) y, de respaldo, por frases de la persona.
Resultado: `completada · no_confirmada` con motivo `numero_equivocado` o
`no_reconoce`, sin reintento a ese teléfono (el motor lo descarta y prueba con
otro, si hay). Decir solo "no soy yo" o "no se encuentra" **no** es dato
incorrecto: es un reintento (`no_disponible`). "No soy yo, no sé de quién habla"
sí lo es. En Calidad se revisa antes de leer la encuesta, y "ya contestó una
pregunta" cuenta como "avanzó" (un "no entiendo la pregunta" a media encuesta no
es dato incorrecto). El reporte de Calidad tiene la tarjeta "Datos incorrectos",
el estatus "No confirmada" y el filtro "Datos incorrectos".

### 3.9.3 Ejemplo: cómo se clasificaba Calidad (ya no está en el código)

Se conserva como ejemplo de reglas propias de un flujo (se moverá a la guía de
Retell en la etapa 5). Las respuestas las extraía Retell (Post-Call Analysis del agente de calidad):
por pregunta `pN_respuesta` (texto) y `pN_sentimiento`
(`positivo|negativo|neutral|sin_respuesta`), más `desea_contacto` y
`motivo_contacto`. Las preguntas están en `PREGUNTAS_CALIDAD`
(`lib/types.ts`): **cambiar, agregar o quitar una exige cambiarla en tres
lugares**: el guion, los campos de análisis de Retell y esa lista.

`mapearCalidad`:

- **Calificación** = respuestas positivas ÷ contestadas, **solo de P1–P3**
  (`califica: true`), por 10, con un decimal; una neutral cuenta como
  contestada, no como positiva (2 de 3 positivas = 6.7). P4 (sugerencias) y P5
  (materiales) son informativas y **no llevan sentimiento**.
- `deseaContacto` = `desea_contacto` de Retell **o** `esSugerenciaReal(p4)`:
  respalda a Retell quitando palabras de relleno (`no, gracias, todo bien, así
  está bien, ninguna…`) de la respuesta 4; si quedan **≥ 2 palabras con
  contenido**, es una queja/sugerencia/petición. `descontento` = alguna
  respuesta negativa (P1–P3) o `deseaContacto`.
- Sin respuestas: si la persona dijo **no** a "¿me comunico con…?"
  (`PASOS_VIDA[0]`) → `no_disponible`, **reintenta**; si el agente cerró con
  "asesor…" → no tuvo tiempo, **no** reintenta; si no, colgó antes de empezar →
  `colgo`, **reintenta**.
- Con al menos una respuesta: **encuesta parcial**, se guarda y **no** se
  reintenta; `seguimiento = false` (Calidad no tiene seguimiento manual).

## 3.10 Etapa 10 · Cerrar, reintentar y mostrar

### 3.10.1 `cerrarUna(paciente, resultado)`: tres ramas

1. **No hay que reintentar** (`!r.reintentar`): `completada` con
   `resultado_entrega`, `motivo_no_confirmada`, `palabra_clave`,
   `duracion_segundos`, `transcripcion`, `ultimo_intento`,
   `proximo_intento_en = null`, `notas = detalle`. **Pasa a `en_seguimiento`**
   así: si la clasificación trae `seguimiento` definido, manda ese valor; si no,
   solo cuando es `no_confirmada` o `requiere_humano`.
2. **Hay que reintentar pero la campaña está cancelada**: queda `cancelado`
   (guarda lo que pasó, sin nuevo intento).
3. **Hay que reintentar**: `siguiente = intento_actual + 1`.
   - `siguiente > 9` → `sin_respuesta`, `en_seguimiento` (salvo Calidad), nota
     "Sin respuesta tras 9 intentos en los tres teléfonos".
   - si no → `pendiente`, `ultimo_intento = now`,
     `proximo_intento_en = siguienteHoraPermitida(now + espera − intervalo)`,
     `telefono_proximo = telefonoDeIntento(siguiente, p)`, `call_id = null`, y
     se conserva `motivo_no_confirmada` (explica el cierre si se acaban los
     intentos).

**Siempre** deja un renglón en `intentos_llamada` (`registrarIntento`)
**después** de guardar al paciente (para que repetir el cierre no lo duplique):
`intento`, `numero` (el teléfono marcado), `ejecutado_en` (la hora real de
marcado), `call_id`, `estado`, `disconnection_reason` (la explicación) y el
`resultado`, `motivo_no_confirmada` y `palabra_clave` **de esa llamada**. Un
`23505` (la llamada ya estaba anotada) se ignora (4.5).

### 3.10.2 Reintentos

`ESPERA_MIN` en `lib/motor.ts`: tras el intento 1, 2, 4, 5, 7, 8 → **10 min**;
tras el 3 y el 6 → **60 min**; el 9 no tiene (queda `sin_respuesta`). **Hasta 9
intentos en 3 rondas de 3.** La espera se cuenta **desde que colgó**.

**Se agenda un pulso antes** de la hora exacta (`− intervaloSeg()`): el reloj
revisa una vez por minuto, así que con la hora exacta el reintento salía hasta
un minuto **tarde**; así sale hasta un minuto **antes**, nunca tarde (los 10
minutos quedan entre 9 y 10). **Nadie vigila al paciente agendado:** cuando un
pulso futuro pregunte "¿a quién le toca?", su hora ya habrá pasado.

**Teléfonos** (`telefonosDe`, `telefonoDeIntento`): los 9 intentos se reparten
entre los teléfonos **válidos** del paciente (`telefonoValido`, sin vacíos,
inválidos ni repetidos tras `e164`), en orden y dando la vuelta; el índice es
`(intento − 1) % válidos`:

| Teléfonos válidos | Ronda 1 | Ronda 2 | Ronda 3 |
| --- | --- | --- | --- |
| 3 | 1·2·3 | 1·2·3 | 1·2·3 |
| 2 | 1·2·1 | 2·1·2 | 1·2·1 |
| 1 | 1·1·1 | 1·1·1 | 1·1·1 |

**Regla de oro:** *se reintenta cuando no se logró hablar con quien tenía que
contestar.* Si se habló con la persona correcta y no confirmó, el trabajo pasa a
una persona: insistir por teléfono no cambia lo que ya dijo. Contestar no es
contactar (el buzón no cuenta), pero **ser otra persona tampoco basta**: si
quien contesta dice que sí es persona autorizada, la llamada sigue y puede
confirmar; solo un **no** a ese paso cuenta como "no hubo contacto".

**Costo de un reintento:** un intento en que nadie contesta (ni buzón) **no
cuesta nada** en Retell ni en Twilio (`precios.md`).

### 3.10.3 Cómo se ve el resultado

**Un solo estatus por paciente** (`estatusDe`, `components/badges.tsx`), en
este orden de prioridad:

| `estadoLlamada` | Estatus mostrado |
| --- | --- |
| `pendiente` | "Pendiente" (0 intentos) / "Reintento pendiente" (con intentos) |
| `en_curso` | "En llamada" |
| `fallida` | "Fallida" |
| `sin_respuesta` | "Sin respuesta" |
| `cancelado` | "Cancelado" |
| `completada` (Entrega/Vida) | "Confirmada" · "No confirmada" · "Evento adverso" · "Datos incorrectos" (no confirmada con motivo número equivocado o no reconoce) |
| `completada` (Calidad) | "Evento adverso" · "Datos incorrectos" · "Pidió seguimiento" si `encuesta.deseaContacto`; si no, **sin estatus** (se ve su calificación). "Datos incorrectos" es el mismo estatus en los tres flujos (`estatusDe` en `components/badges.tsx`) |

"Completada" y "Resuelto" no son estatus. El motivo de una no confirmación
va aparte, como texto. Los cancelados **no cuentan en ninguna métrica**
(`cuentaEnMetricas` en `lib/stats.ts`).

**Porcentajes del reporte de una campaña.** Todos van sobre el **total de
pacientes de la campaña** (sin cancelados), no sobre los contactados:
Confirmados, No confirmados, Evento adverso, Sin respuesta, "Contestaron" y
"Pidieron seguimiento" (Calidad), y el porcentaje de la tabla por hospital. El
número "Contacto %" (contactados ÷ total) no cambia. Los conteos salen de
`resumirCampana` (`lib/stats.ts`) y el porcentaje se calcula en cada pantalla
(`components/metricas-campana.tsx` y la lista de campañas).

**Quien contestó y colgó** queda con estado de llamada "sin respuesta" (se
agotaron los intentos) pero con resultado "no confirmada, colgó". Para las
métricas cuenta como **contactado y no confirmado**, y **no** como sin
respuesta, de modo que cada paciente va en una sola categoría y los porcentajes
suman 100 % (`sinRespuestaReal` y `hablo` en `lib/stats.ts`). Los filtros "Sin
respuesta" de Pacientes y de la campaña usan la misma regla. El estado que se
guarda en la base no cambia.

**El dashboard general sigue la misma regla** (`lib/stats-dashboard.ts` y
`app/dashboard/page.tsx`): tasa de contacto = contestaron ÷ pacientes cargados;
tasa de confirmación = confirmados ÷ pacientes de campañas de Entrega y Vida
(`pacientesConfirman`); "pidieron seguimiento" de Calidad ÷ pacientes de
campañas de Calidad (`pacientesEncuesta`). Antes se dividía entre los llamados
o entre los que contestaron. Aplica a los KPI, el embudo, la tabla de campañas,
la de hospitales y la gráfica por día.

### 3.10.4 La interfaz

- **Estado en el cliente:** `lib/store.ts` (zustand) es **solo una copia** del
  servidor; **no guarda nada en el navegador**. `cargar()` pide `GET /api/datos`
  **una sola vez** al abrir la app: campañas con todos sus pacientes (sin la
  transcripción, `COLUMNAS_PACIENTE`) y notas, base de pacientes, llamadas
  manuales y una **marca** (`{pacientes, notas}`: el `actualizado_en` más
  reciente de los pacientes y el `creado_en` más reciente de las notas, con el
  reloj de la base).
- **Refresco ligero:** `sincronizar()` pide
  `GET /api/cambios?pacientes=<marca>&notas=<marca>` → `cambiosDesde()`: todas
  las campañas **sin pacientes** (para estados, nuevas y borradas) más **solo
  los pacientes con `actualizado_en` posterior a la marca** o con una nota
  nueva, con sus notas; relee 10 s antes de la marca porque una escritura puede
  confirmarse un instante después de tomar su hora. El store los junta con lo
  que ya tenía (`aplicarCambios`). Sin cambios pesa ~1.6 KB; nunca se vuelve a
  pedir `/api/datos` completo para refrescar. Depende del
  disparador `tocar_actualizado_en` de `campana_contactos`; los índices
  `idx_cc_actualizado` e `idx_ns_creado` la mantienen rápida.
- **Historial de la ficha:** la ficha pide el de su paciente al abrirse,
  `GET /api/historial?pacienteId=` (en una campaña) o `?crmId=` (vista global)
  → `historialDePaciente()`: **todas** sus llamadas automáticas y manuales, sin
  tope. La carga inicial no trae historial de llamadas. Se vuelve a pedir
  cuando cambia la llamada del paciente o tras registrar una a mano.
- **Excel de campaña:** la transcripción no viaja en las listas; el botón pide
  `GET /api/campanas/{id}?transcripcion=1` al descargar.
- El detalle de `retell_calls` se pide a Supabase **en tandas de 100 `call_id`**
  (`filasPorLotes` en `lib/motor-db.ts`): la lista viaja en la dirección de la
  petición, y una lista larga (~1,000 llamadas, ~32,000 caracteres) hace que
  Supabase conteste 400. Cualquier consulta `.in(...)` con una lista que crece
  con el número de llamadas o pacientes va por tandas.
  Supabase **no entrega más de 1,000 filas por petición** aunque se pida
  `limit(2000)`, y no avisa: toda lista que puede crecer se lee con
  `todasLasFilas()` (páginas de 1,000, orden único, truena si una página falla).
  Del detalle de `retell_calls` se piden **solo las columnas que usan el
  historial y `clasificarLlamada()`** (`COLUMNAS_HISTORIAL`): `raw_payload` (~17 KB por
  fila) no viaja en listas; pedir `*` de
  `retell_calls` repetido por el polling satura Supabase. Tras cada cambio se vuelve a pedir **solo la campaña afectada**
  (`recargarCampana`, `GET /api/campanas/{id}`). Todas las peticiones pasan por
  `fetchApi()` (agrega `Authorization: Bearer <JWT>`).
- **Polling:** la pantalla de una campaña llama `sincronizar()` cada **3 s** si
  hay un paciente `en_curso` y cada **8 s** si solo quedan reintentos (también
  pausada, para ver terminar lo que estaba en curso); la lista de campañas, cada
  8 s. Ningún refresco se encima (`cargar()` y `sincronizar()` no arrancan si hay
  uno en curso) y con la pestaña oculta (`document.hidden`) no se refresca nada.
- **Errores visibles:** las lecturas del servidor truenan en lugar de devolver
  vacío (un error de la base nunca se muestra como "no hay campañas"); las
  consultas a Supabase tienen tope de 20 s (`supabase-server.ts`, solo
  `/rest/v1/`; el corte se presenta como cancelación porque `supabase-js`
  reintenta 3 veces los errores de red) y las peticiones del navegador de
  25 s (`pedir()` en `store.ts`). Si la carga o el refresco fallan, `AvisoConexion`
  (`app-shell.tsx`) muestra arriba de todas las pantallas qué pasó, reintenta
  solo cada 15 s y tiene botón "Reintentar"; la pantalla se queda con lo último
  que tenía en lugar de quedarse en gris.
- **Cálculos:** `lib/stats.ts` (resumen de campaña, calidad, hospital,
  motivos) y `lib/stats-dashboard.ts` (indicadores, embudo, por campaña, por
  día). Definiciones del dashboard: *llamado* = se le marcó al menos una vez;
  *contestó* = `completada`; *tasa de contacto* = contestaron ÷ llamados; *tasa
  de confirmación* = confirmados ÷ contestaron (Entrega y Vida); *por atender* =
  seguimiento abierto (Calidad: pidió seguimiento); *por día* = día de creación
  de la campaña.
- **Excel:** `lib/export-excel.ts` escribe `.xlsx` propio (ZIP "store" sin
  compresión, CRC-32) con las columnas originales + estatus, motivo, intentos,
  transcripción y, en Calidad, respuestas.

### 3.10.5 Las grabaciones: copia propia

Retell guarda el audio en **su** almacenamiento y solo da un enlace
(`retell_calls.recording_url`). Si lo borra o cambia de plan, la grabación se
pierde. Por eso cada una se **copia al bucket privado `grabaciones`** de
Supabase Storage (`lib/grabaciones.ts`).

- **Ruta:** `AAAA/MM/<call_id>.mp3` (año/mes UTC del inicio de la llamada).
  Una grabación que no se pueda convertir se guarda en `AAAA/MM/<call_id>.wav`; todo lo que lee
  el almacén (`enlaceGrabacion`, `leerCarpeta`, la retención con `rutasDe`)
  acepta los dos. El nombre sale de la
  llamada: **no hay columna "ya copiado"**; basta ver si el archivo existe. Las carpetas por mes permiten borrar por antigüedad borrando
  carpetas.
- **Cuándo:** `copiarEnSegundoPlano(hayLlamadasNuevas)` en cada pulso, sin
  esperar. Trabaja si cerró alguna llamada, si quedó trabajo de la vuelta
  anterior o si pasaron 10 min. `copiarGrabacionesPendientes(10)`: cada 10 min
  (y al arrancar) lee **todas** las llamadas con `recording_url` de los últimos
  90 días, por páginas; entre esas revisiones, solo las últimas 200. Consulta qué
  hay en las carpetas del bucket (cachea en `copiadas`) y copia hasta 10 por
  vuelta, **de la más vieja a la más nueva**; si queda rezago, la siguiente
  vuelta vuelve a ser completa, así que una copia fallida no se queda atrás
  aunque lleguen muchas llamadas nuevas. Una copia que falla descansa 5 min y se reintenta hasta 12 veces
  por arranque.
- **MP3 (`lib/audio-mp3.ts`):** Retell entrega WAV (1 canal,
  24,000 Hz, 16 bits). `copiarGrabacion` lo convierte a **MP3 de 48 kbps** con
  `ffmpeg` (paquete `ffmpeg-static`, en `serverExternalPackages` de
  `next.config.ts`) como **proceso aparte**, para no congelar el panel ni el
  motor, y **verifica** el resultado: misma duración que el original (±1.5 s o
  2 %) y no mudo si el original tiene sonido. Si la conversión o la verificación
  fallan, sube el WAV y lo anota en el log (`no se convirtió a MP3`): nunca se
  pierde una grabación por la conversión. Pesa ~8 veces menos. **No usar 32 kbps
  ni `lamejs`:** lamejs a 32 kbps baja la frecuencia a 22,050 Hz y entrega un
  archivo mudo sin error.
  `GET /api/motor/tick` dice si el servidor tiene ffmpeg (`mp3: true`).
- **Cómo se descarga:** el botón "Grabación" pide `GET /api/grabaciones/{call_id}`
  (con sesión): `enlaceGrabacion()` regresa un **enlace firmado de 5 minutos**
  con el nombre `grabacion_<paciente>_<fecha>.mp3` (o `.wav` si esa copia es
  WAV). Si la copia aún no existe,
  la hace en ese momento; solo si falla entrega el enlace de Retell.
- **Peso:** ~2.9 MB por minuto en WAV, ~0.36 MB por minuto en MP3. El plan gratuito de Supabase no acepta
  archivos de más de 50 MB ni más de 1 GB en total: **producción necesita Pro**.
- **El bucket `grabaciones`** lo crea `supabase/esquema.sql` (privado); si falta, la app lo crea sola (`asegurarAlmacen`).
- **Si no se guardan** (`grabacion: false` en `config/almacenamiento.ts`, ver
  3.10.7): no se copia nada, el botón no aparece y `enlaceGrabacion()`
  responde que no hay grabación.
- **Retención a N años, `lib/retencion.ts`:** a los N años de la llamada se borra su **contenido**:
  el audio (archivo del bucket) y la **transcripción** (`retell_calls.transcript`, el enlace
  del audio, lo que viaja dentro de `raw_payload` y la copia en
  `campana_contactos.transcripcion`). Se conserva lo que no es contenido (resultado,
  motivo, duración, resumen y análisis). Marca `retell_calls.contenido_borrado_en`.
  - **Apagada por omisión.** En `config/almacenamiento.ts`: `retencionAnios: 10` la enciende;
    `borrarEnRetell: true` además borra la copia de Retell (`DELETE /v2/delete-call`; probar antes qué
    elimina). La variable `GRABACIONES_BORRADO_SIMULADO=1` solo lista lo que borraría.
  - **Regla:** esto y la limpieza de 3.10.7 son lo ÚNICO que borra audio o transcripción. Eliminar una
    campaña, un paciente o una llamada en el panel **no** las borra. Corre en el pulso del motor, a lo más
    una vez por hora, 100 llamadas por vuelta.

### 3.10.7 Qué se guarda de cada llamada

Cada cliente elige en `config/almacenamiento.ts` si se guarda la **grabación**,
la **transcripción**, las dos o ninguna (`grabacion`, `transcripcion`).

| | Grabación apagada | Transcripción apagada |
| --- | --- | --- |
| Clasificación | igual | **igual**: la transcripción se usa para clasificar y después se quita |
| Ficha, historial | sin botón "Grabación" | sin "Ver transcripción"; `campana_contactos.transcripcion` queda vacía (`clasificarLlamada`) |
| Excel | — | sin la columna "Transcripción" |
| Almacén propio | no se copia (`copiarEnSegundoPlano`, `enlaceGrabacion`) | — |
| `retell_calls` | se quitan `recording_url` y los enlaces dentro de `raw_payload` | se quitan `transcript` y la transcripción y bitácora dentro de `raw_payload` |

La función `retell-webhook` guarda todo lo que llega (no lee la configuración
de la app). **`limpiezaEnSegundoPlano()`** (`lib/almacenamiento.ts`) corre en
el pulso del motor, a lo más cada 10 minutos, y quita lo que no se guarda de
las llamadas que **colgaron hace más de 30 minutos** (da tiempo al análisis y
al cierre del intento) y **menos de 2 días**, y que ya no estén `marcando` ni
`en_curso` en una campaña. Apagar una opción **no borra el historial** de más
de 2 días; para eso está la retención. Se conserva el análisis (incluido el
resumen de la llamada que genera Retell).

**Lo que guarda Retell es aparte.** Cada agente tiene su opción de
almacenamiento (`data_storage_setting`): `everything` (transcripción,
grabación y bitácora), `everything_except_pii` (las guarda con los datos
personales borrados según `pii_config`) o `basic_attributes_only` (solo
metadatos). Si el cliente no quiere que la conversación exista en ningún
lado, se configura también en Retell. **Por confirmar en una prueba:** que con
`basic_attributes_only` el webhook siga trayendo la transcripción (sin ella,
las reglas de transcripción de un flujo no funcionan y solo queda el análisis)
y el análisis.

### 3.10.6 Qué muestra cada pantalla

**Campaña** (`app/campanas/[id]/page.tsx`, `components/metricas-campana.tsx`,
`vistas.tsx`):

- **Vistas con conteo y descarga:** Todos, Confirmados, No confirmados, Evento
  adverso, Sin respuesta, Cancelados (y, en Calidad, "Pidió seguimiento", "No
  hicieron la encuesta", "No contestó la 4", "No contestó la 5"). "Descargar
  esta lista" baja solo lo que se ve; "Excel" (arriba) baja la campaña completa.
- **Buscador** (campaña y *Seguimiento de campañas*): por nombre sin importar
  acentos, o por teléfono (cualquiera de los tres) con 4 dígitos o más. El
  teléfono solo se compara si hay dígitos suficientes: `x.includes("")` es
  verdadero para cualquier teléfono y dejaría pasar a todos.
- **Gráficas que se muestran u ocultan.** Ocultas (mientras llama) se ve una
  línea de avance y la tabla; se abren solas cuando la campaña termina.
  "Imprimir reporte" aparece con las gráficas visibles y sale en **una hoja**
  (`.reporte` y `@page` en `globals.css`).
- **Motivos con un color cada uno** (`MOTIVO_COLOR`), igual en gráfica y
  tabla; verde confirmado, rojo no confirmado, gris sin respuesta, naranja con
  ícono para evento adverso (no se usa para nada más).
- **Desglose por grupo** ("Por sucursal" en el ejemplo): el campo con
  `agrupaMetricas` de `config/contactos.ts`, leído de las variables de cada
  contacto en la campaña (`grupoDe`, `resumirPorGrupo`). Sin ese campo la
  tabla no aparece; lo mismo en el dashboard (`porGrupo`).
- **Calidad:** cuatro tarjetas que **suman el total** de pacientes, con su
  barra: Contestaron la encuesta, No hicieron la encuesta (contestaron el
  teléfono pero no estaban disponibles o colgaron al empezar:
  `contestoSinEncuesta`), Datos incorrectos (solo número equivocado o no
  reconoce **y** resultado "no confirmada": `datoIncorrecto`, el mismo criterio
  que la vista y la etiqueta de estatus; el motivo solo no basta, porque el
  motor lo guarda al pasar al siguiente teléfono y ese paciente puede terminar
  en "sin respuesta" o seguir en proceso) y Sin respuesta;
  lo que falta para el total está en proceso o falló al marcar. Después:
  calificación promedio, pidieron seguimiento y evento adverso; resultados por
  pregunta y el recuadro **Llamadas** (contactados, llamadas realizadas,
  duración promedio y total), igual que en Entrega y Vida. Toda cifra del
  reporte cuadra con el total o dice sobre qué universo está calculada. Los pacientes se ordenan de la **peor a la mejor**
  calificación; P4 y P5 sin sentimiento. "Resultados por pregunta" dice que es
  sobre "N de M pacientes que contestaron la encuesta" y en cada pregunta
  (también 1 a 3) muestra cuántos no la contestaron, así que cada pregunta suma
  N. En "Por hospital" de Calidad las columnas son los mismos cuatro grupos
  (suman los pacientes del hospital), más calificación y descontento.
- `?paciente=<id>` abre directo la ficha (lo usa el dashboard). Un aviso
  muestra quién pausó o canceló y cuándo (`campanas.historial`).

**Pacientes** (`app/pacientes/page.tsx`): dos pestañas. *Base de pacientes*
(alta, carga masiva, corrección, orden por ID/nombre, filtro por el campo
agrupador incluido "Sin …"; el formulario muestra un recuadro por cada campo de
`config/contactos.ts`) y *Seguimiento de campañas* (En seguimiento,
Confirmados, No confirmados, Evento adverso, Pidió seguimiento, Sin respuesta;
una fila por paciente, tomando su campaña más reciente).

**Dashboard** (`app/dashboard/page.tsx`, `lib/stats-dashboard.ts`), en tres
bloques: (1) *¿Qué necesita atención hoy?*: eventos adversos abiertos (con
enlace a la ficha), pacientes en seguimiento y de Calidad que pidieron
seguimiento; vacío = "Todo al día". (2) *¿Cómo vamos?*: cuatro indicadores que
cambian con el filtro de tipo, comparados con el periodo anterior del mismo
largo, y el **embudo** (cargados → llamados → contestaron → confirmados o
encuesta contestada). (3) *¿Dónde está el problema?*: peores opiniones
(Calidad), tabla de campañas con "Por atender", desglose por hospital y por día.

| Filtro | Los cuatro indicadores |
| --- | --- |
| General | tasa de contacto · tasa de confirmación (Entrega y Vida) · calificación promedio · por atender |
| Entrega | tasa de confirmación · tasa de contacto · eventos adversos abiertos · por atender |
| Vida | tasa de confirmación · tasa de contacto · sin respuesta · por atender |
| Calidad | calificación promedio · tasa de respuesta · pidieron seguimiento · con descontento |

No hay "tiempo de resolución de pendientes": la app no guarda cuándo se
resolvió cada seguimiento.


---

# PARTE 4 · Operaciones manuales y concurrencia

Lo que una persona puede hacer mientras el motor trabaja, y qué impide que
se pisen. **Regla transversal:** una condición que decide si un cambio
aplica va **dentro de la misma instrucción SQL** que lo hace (`UPDATE … WHERE
estado …`), nunca como "primero leo, luego escribo".

## 4.1 Pausar, reanudar y cancelar una campaña

```
   en espera / en progreso ──Pausar──▶ pausada ──Cancelar──▶ cancelada
              ▲                          │
              └────────Reanudar──────────┘
```

`PATCH /api/campanas/{id}` con `{ accion, quien }` → `cambiarEstadoCampana()`
(`lib/motor-db.ts`). Responde 200 si aplicó y **409** con el motivo si no.

| Acción | Desde | Qué pasa |
| --- | --- | --- |
| **Pausar** | `en_espera`, `en_progreso` | `tomar_pendientes` ya no toma de ella. Lo en curso **termina normal** y se guarda; un reintento se agenda pero no sale |
| **Reanudar** | `pausada` | Vuelve a `en_espera`; los reintentos vencidos salen en el siguiente pulso respetando tope, horario y fecha |
| **Cancelar** | **solo `pausada`** | Los `pendiente` pasan a `cancelado` sin reintento (nota con quién y cuándo). Lo terminado no se toca. Irreversible |

- El cambio es `UPDATE … WHERE id AND estado IN (orígenes)`: dos personas
  que pulsan a la vez → **solo una gana**, la otra recibe 409.
- La bitácora (`campanas.historial`: `{accion, quien, fecha}`) se agrega
  después.
- **Protecciones del motor** que hacen que pausar/cancelar sea efectivo:
  recomprobación de la campaña **justo antes de cada llamada** (3.7);
  `cerrarUna` deja `cancelado` en vez de reagendar si la campaña ya se
  canceló; `rescatarAtorados` y `barrerCanceladas` completan cancelaciones
  a medias; `reencolarPacientes` se rechaza en campañas canceladas.
- Eliminar una campaña (`DELETE /api/campanas/{id}`) **borra en cascada**
  sus pacientes, intentos y notas; no toca `retell_calls`, el bucket ni
  `contactos`.

## 4.2 Corregir el estatus de un paciente

`PATCH /api/campanas/{id}/pacientes` con `accion: "cambios"` (estado,
resultado, motivo, palabra clave, seguimiento, notas) →
`actualizarPacientesSiLibres()`.

- **No se puede corregir a quien tiene una llamada en curso** (`marcando` o
  `en_curso`): el `UPDATE` lleva `AND estado NOT IN ('marcando','en_curso')`;
  si no actualiza ninguna fila, la ruta responde **409** *"Tiene una llamada
  en curso…"*. La ficha además muestra el aviso y desactiva el formulario
  (`<fieldset disabled>`).
- **Por qué:** `cerrarTerminadas` solo procesa pacientes `en_curso`. Si una
  corrección los pasa a `completada` mientras la llamada suena, **el
  resultado real de esa llamada se pierde** (ni el estatus ni el renglón del
  historial).
- `accion: "seguimiento"` (cambiar en lote a "en seguimiento"/"resuelto")
  **no** está bloqueada: no toca la llamada.
- Cada cambio deja una nota automática en la bitácora (`notas_seguimiento`,
  `automatica = true`) con el resumen "Llamada: A → B · Resultado: C → D".

## 4.3 Registrar una llamada de agente (humano)

`POST /api/llamadas-manuales` → `registrarLlamadaManual()`. **Todo en el
servidor, en una sola operación** (antes eran dos peticiones del navegador y
se podían pisar):

1. Busca al paciente de esa campaña (`campana_id + crm_id`, único). **Si está
   `marcando`/`en_curso` → 409 antes de guardar nada.**
2. `INSERT` en `llamadas_manuales`; la **fecha la pone la base** (una sola hora
   para todos).
3. Actualiza al paciente (`completada`, resultado, motivo, `ultimo_intento =
   fecha de la llamada`, `proximo_intento_en = null`, notas) **solo si** esta
   llamada es más reciente que su `ultimo_intento`: primero con
   `… AND ultimo_intento IS NULL` y, si no aplicó, con
   `… AND ultimo_intento <= fecha`; ambas con `AND estado NOT IN
   ('marcando','en_curso')`.
4. Si aplicó, agrega la nota automática "Llamada registrada por el agente".
5. Responde `{ ok, aplicado }`; si `aplicado = false` la ficha avisa que la
   llamada quedó en el historial pero **el estatus no cambió** porque ya hay
   una más reciente.

Así, dos agentes que registran a la vez dejan **las dos** llamadas en el
historial y el estatus corresponde a la de **fecha mayor**, sin importar cuál
petición llegó primero. En la interfaz, el resultado **no trae valor puesto**
(un clic de más registraría una confirmación que nadie hizo) y el teléfono
viene con el principal. Una llamada registrada **no se puede borrar**; si el
estatus quedó mal se corrige (4.2).

## 4.4 "Volver a llamar"

`PATCH … accion: "reencolar"` → `reencolarPacientes()`, solo con pacientes de
esa campaña (la ruta lo comprueba con `sonDeLaCampana` y la actualización
filtra por `campana_id`): a los pacientes en
`pendiente/completada/sin_respuesta/fallida` les pone `pendiente`,
`resultado_entrega = sin_definir`, `intento_actual = 0`,
`telefono_proximo = principal`, `call_id = null`, `proximo_intento_en = now()`.
**Reinicia los 9 intentos** (es una decisión humana, no la continuación de la
ronda). **Ignora** a quien está `marcando`/`en_curso` (se perdería su resultado).
**Se rechaza** en una campaña `cancelada`. Si la campaña estaba `completada`,
la regresa a `en_espera`.

## 4.5 Dos servidores a la vez (durante un despliegue)

Railway puede dejar el servidor viejo y el nuevo vivos unos minutos, **los dos
con el motor encendido**. Lo que protege cada cosa:

| Qué | Protección | ¿En la base? |
| --- | --- | --- |
| No marcar dos veces al mismo paciente | `FOR UPDATE SKIP LOCKED` en `tomar_pendientes` | Sí |
| No pasar el tope de llamadas simultáneas | `pg_advisory_xact_lock` en `tomar_pendientes_con_tope` | Sí |
| Anotar una llamada una sola vez en el historial | Índice único parcial `ux_intentos_llamada_call_id` (`WHERE call_id IS NOT NULL`); `registrarIntento` ignora el `23505` | Sí |
| Un paciente por campaña | `UNIQUE (campana_id, crm_id)` | Sí |
| Cambiar una campaña sin pisarse | `UPDATE … WHERE estado IN (…)` | Sí |
| No marcar dos pacientes con el **mismo teléfono** a la vez | conjunto `ocupados` en memoria | **No** (por servidor) |
| Un solo pulso a la vez | `corriendo` en memoria | **No** (por proceso) |
| Un nombre único en la base de pacientes | `revisarAltas` | **No** (solo la app) |
| Copiar grabaciones | caché `copiadas`/`fallos` en memoria | **No**; es idempotente (`upsert`) |

Medido en el laboratorio (14 de octubre; resumen en `pruebas.md`): con 2 y 3 servidores el máximo de llamadas fue 5 (antes 9), cada paciente
se marcó exactamente una vez y cada llamada se anotó una vez (antes 360 filas
para 180 llamadas).

## 4.6 La bitácora de seguimiento

`notas_seguimiento` solo recibe notas (`POST …/notas`). **Ninguna se borra**
(ni escritas ni automáticas; la ruta ya no acepta `DELETE`): es el registro de
lo que se hizo con el paciente.

**Quién firma.** Las notas (escritas y automáticas de cambio de estatus) se
firman igual que pausar o cancelar: con el nombre del usuario de la sesión
(`nombreDe(usuario)`) y, solo si su cuenta no tiene nombre, con el que se
escribió en "Registrando como" (guardado en el navegador). Si no hay ninguno,
la nota sale como "Agente JIVI".

---

# PARTE 5 · Seguridad y sesión

**Quién entra.** Supabase Auth con correo y contraseña
(`signInWithPassword`). Hay tres pantallas públicas: `/login`, `/recuperar`
(envía el enlace) y `/nueva-contrasena` (a donde lleva el enlace; el token
llega en el `#hash` y `detectSessionInUrl` lo consume). `components/app-shell.tsx`
manda a `/login` a quien no tiene sesión y a `/nueva-contrasena` a quien llega
de una invitación o recuperación. **No hay roles**: quien tiene sesión ve y
hace todo (lanzar, cancelar, borrar).

**Contraseña nueva:** ≥ 8 caracteres, un número y un símbolo
(`requisitosContrasena`, `lib/auth.ts`); la pantalla marca cada requisito. Se
revisa en el navegador; **para que el servidor también la exija hay que
activarlo en Supabase** (Authentication → Password requirements). "Mi cuenta"
pide además la actual y exige que la nueva sea distinta.

**Se prende con variables públicas.** Sin `NEXT_PUBLIC_SUPABASE_URL` y
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` no hay cómo revisar la sesión. **En desarrollo**
la app deja pasar (para ver las pantallas sin base). **En producción falla
cerrado:** el panel muestra "El acceso todavía no está configurado" y la API
responde **503** (`accesoSinConfigurar`, `lib/sesion-servidor.ts`). Antes se
abría todo, y como estas variables se **incrustan al construir**, un
despliegue sin ellas dejaba la API abierta aunque la base ya tuviera datos. Si
se agregan después del primer *build*, hay que volver a desplegar.

**La API exige sesión desde el 13 de octubre de 2026.** El navegador pide todo
con `fetchApi()` (`lib/api.ts`), que agrega `Authorization: Bearer <JWT>`; cada
ruta empieza con `sinSesion(req)` (`lib/sesion-servidor.ts`), que valida el
token con `supabase.auth.getUser(token)` y **recuerda un token válido 60 s**
(mapa en memoria, se purga al pasar de 500 entradas). Sin sesión: **401**.
Una ruta nueva debe empezar con `sinSesion`, y toda llamada nueva desde el
navegador debe usar `fetchApi` (con `fetch` directo recibe 401).

**Excepción: `/api/motor/tick`.** La llama la base de datos (que no puede
iniciar sesión), así que usa su propia credencial, `MOTOR_SECRET`, en el
encabezado `x-motor-secret`. No permite adelantar llamadas (la base solo
entrega a quien ya le tocaba); protege los nombres de pacientes que devuelve el
pulso (los teléfonos se quitaron de esa respuesta el 24 de septiembre).

**Datos.** Las 7 tablas tienen RLS activado **sin políticas**: con la llave
pública no se ve ninguna fila; la app entra con `service_role` desde el
servidor. Una tabla nueva con datos de pacientes debe nacer con
`alter table … enable row level security`. Las grabaciones están en un
bucket **privado**; el navegador solo recibe enlaces firmados de 5 min. En
Retell viajan, por llamada, el nombre del paciente y su `crm_id` (`metadata`)
y los datos de la entrega (variables dinámicas).

---

# PARTE 6 · Configuración y despliegue

## 6.1 Variables de entorno (Railway, proyecto <proyecto-railway>)

| Variable | Para qué | Valor / por omisión |
| --- | --- | --- |
| `RETELL_API_KEY` | Llave de Retell (scope de escritura de llamadas) | — |
| `RETELL_AGENT_ID` | Agente de **Entrega** | — |
| `RETELL_FROM_NUMBER` | Número que ve el paciente (E.164) | `+52XXXXXXXXXX` |
| `SUPABASE_SECRET_KEY` (`sb_secret_…`, antes *service_role*) | La base (la llave **nunca** va al navegador) | — |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_…`, antes *anon*) | La URL la usan también el servidor y la base; juntas **prenden el inicio de sesión** (se incrustan al construir) | — |
| `MOTOR_ACTIVO` | Prende el reloj del motor | `1` para encender; apagado si falta |
| `MOTOR_SIMULADO` | Hace todo **sin llamar a nadie** (`sim_…`) | `1` solo para probar; debe estar apagado |
| `MOTOR_MAX_SIMULTANEAS` | Tope de llamadas a la vez | `5` por omisión; **10** al lanzar, **20** después |
| `MOTOR_INTERVALO_SEG` | Latido del reloj | `60` |
| `MOTOR_SECRET` | Protege `/api/motor/tick`; el mismo valor va en `avisar_al_motor()` | obligatoria en producción |
| `MOTOR_HORARIO` | Ventana para marcar `HH:MM-HH:MM/d,d,…` (CDMX) | sin restricción |

`GET /api/motor/tick` muestra la configuración vigente: `simulado:false`,
`activo:true`, `maxSimultaneas`, `horario`.

## 6.2 Railway

El servicio construye `app/` (**Settings → Source → Root Directory =
`app`**; sin eso falla con *"Railpack failed to prepare the build"*): `npm
ci` → `npm run build` → `npm run start` (`next start -H 0.0.0.0`). Node ≥ 20.
Es un ajuste del servicio, no del repo: al mudarse hay que repetirlo, junto con
las variables. **Cada despliegue de <proyecto-railway> lo aprueba manualmente la
persona responsable en Railway** y tarda de ~3 a ~20 min; el proyecto viejo
"JIVI" también construye cada commit (motor apagado). Mudarse de cuenta cambia
el dominio y deja rotos **tres** lugares hasta actualizarlos: la URL dentro de
`avisar_al_motor()`, y *Site URL* y *Redirect URLs* de Supabase Auth
(`DEPLOY.md`).

## 6.3 Supabase: el esquema

Toda la base está en **un solo archivo**, `supabase/esquema.sql`. Se corre
completo en **SQL Editor** sobre un proyecto nuevo y se puede volver a correr
sin borrar datos. Crea, en orden:

| Parte | Qué |
| --- | --- |
| 1. Extensiones | `pgcrypto`, `pg_net` (en `extensions`) y `supabase_vault` |
| 2. Tablas | `contactos`, `campanas`, `campana_contactos`, `intentos_llamada`, `llamadas_manuales`, `notas_seguimiento`, `telefonos_incorrectos`, `retell_calls` |
| 3. Índices | Los que usan la cola, el refresco por cambios, el historial y la retención, y los dos únicos (llamada anotada una vez; teléfono incorrecto abierto por campaña) |
| 4. Funciones | `tocar_actualizado_en`, `conservar_analisis`, `avisar_al_motor` (lee Vault), `tomar_pendientes`, `tomar_pendientes_con_tope`. Todas con `search_path` fijo |
| 5. Disparadores | `actualizado_en` de contactos y de la campaña; los tres avisos al motor y la conservación del análisis en `retell_calls` |
| 6. Seguridad | RLS en todas las tablas; sin permisos para `anon`/`authenticated` (tampoco en lo que se cree después); `service_role` con todo |
| 7. Almacenamiento | Buckets `grabaciones` (privado) y `marca` (público, el logo) |

**Después del esquema**, una vez por proyecto: los dos secretos del motor en
Vault (`motor_url`, `motor_secret`), desplegar `retell-webhook` y subir el logo
(pasos en el README, "Montar Supabase").

**Para ver qué tiene de verdad una base** (comparar contra el esquema o revisar
un cliente): `supabase/exportar-esquema.sql`, de solo lectura. Devuelve toda
la estructura en una celda y oculta claves y direcciones.

## 6.4 Contrato de `retell-webhook`

El código de la función está en `supabase/functions/retell-webhook/index.ts`
y se despliega **sin verificación de JWT** (Retell no manda token; la función
verifica la firma `x-retell-signature` con `RETELL_API_KEY`). Necesita el
secreto `RETELL_API_KEY` en la función; la URL y las llaves las pone Supabase
solo (usa la secreta nueva de `SUPABASE_SECRET_KEYS`, la `default`, y si el
proyecto no tiene llaves nuevas, `SUPABASE_SERVICE_ROLE_KEY`). Hace un *upsert* por
`call_id` en cada evento (`call_started`, `call_ended`, `call_analyzed`) y
**solo escribe los campos que traen valor**, para que el aviso de "colgó" (sin
análisis) no borre lo que ya llegó. `trg_conservar_analisis` y
`completarAnalisis` se quedan como respaldo. Columnas que escribe (las de
`retell_calls`): `call_id`, `call_status`, `disconnection_reason`,
`start_timestamp`/`end_timestamp` (de milisegundos a `timestamptz`),
`duration_ms`, `transcript`, `recording_url`, `call_analysis` (objeto
completo), `custom_analysis_data`, `collected_dynamic_variables` y
`raw_payload` con el evento **completo**. Los campos de cada flujo no tienen
columna: van dentro de `custom_analysis_data` y `collected_dynamic_variables`. Debe **escribir
`end_timestamp`** para que dispare el aviso al motor. Reconstruirla exige
probar contra una llamada real.

---

# PARTE 7 · Modos de falla

| Falla | Efecto | Quién la atrapa | Cómo se nota |
| --- | --- | --- | --- |
| El agente no tiene el webhook de Supabase | Su llamada nunca llega a `retell_calls` | `rescatarAtorados` a los 15 min **vuelve a marcarle al paciente** | Llamadas "perdidas" que se repiten; nada en `retell_calls` |
| Llega `call_ended` sin análisis | Evento adverso/encuesta se perderían | `completarAnalisis` (reintenta a los 6 s, 3 min máx.) + `trg_conservar_analisis` | Pacientes `en_curso` unos segundos de más |
| El servidor cae a media llamada | La llamada sigue en Retell; el paciente queda `en_curso` | Al volver, `cerrarTerminadas` lee el resultado; si no llega, `rescatarAtorados` | Reinicio en el registro de Railway |
| Retell sin capacidad (503 / `10004`) | La llamada no se hizo | `marcarUno` devuelve al paciente a la fila +60 s **sin gastar intento**; el resto del lote también | `Sin capacidad` en el registro del pulso |
| Twilio sin saldo | Retell reporta `user_declined` con 0 ms; el paciente gasta intentos | `user_declined` se clasifica `fallida` y se reintenta | Muchos `user_declined` en serie (**no hay alerta automática**) |
| Un error de la base con un paciente | Ese paciente no se procesa en el pulso | Cada paciente va en su `try/catch`; se reintenta en el siguiente pulso | Línea "no se pudo guardar el resultado" en el registro |
| La escritura de `en_curso` falla dos veces | La llamada ya salió y no quedó registrada | `porGuardar` la reintenta al inicio de cada pulso, antes del vigilante | Aviso "la llamada salió pero no se pudo guardar" |
| El motor está apagado (`MOTOR_ACTIVO` ≠ 1) | No sale ni se cierra nada | — | `GET /api/motor/tick` dice `activo:false`; campañas sin avanzar |
| Se cambia la redacción de una pregunta/cierre en Retell | Un "no" se lee como llamada cortada; nada se confirma | Nadie: hay que actualizar los patrones de `retell-calls.ts` | Resultados "Se cortó la llamada" donde antes había motivo |
| Archivo con `�` (mala codificación) | Nombre mal dicho | `tieneCaracteresRaros` bloquea la fila | Conflicto "caracteres no válidos" |
| Una variable del guion no llega | El agente lee `{{marcador}}` o se lo inventa | la variable `obligatoria` bloquea el lanzamiento | Conflicto en la fila |
| Dos servidores a la vez | Tope pasado / llamadas duplicadas | `tomar_pendientes_con_tope` y el índice único de `intentos_llamada` | — |
| Cuenta gratuita de Supabase | Grabaciones > 50 MB o > 1 GB; proyecto en pausa por inactividad | — | Errores de copia `[grabaciones]` en el registro |
| La app despierta al motor y no hay nadie | Nada | Es normal: la base solo entrega a quien ya le tocaba | — |

---

# PARTE 8 · Cómo modificar el diseño (recetas)

Para cada cambio: **qué tocar** y **qué comprobar**. Las pruebas de regresión
del motor viven en una carpeta temporal y **no están en el repositorio**; en
la práctica la prueba es una campaña de un paciente con un teléfono propio
(`pruebas.md`, sección 4).

1. **Agregar un tipo de campaña** (p. ej. `recordatorio`): su entrada en
   `FLUJOS` (`config/flujo.ts`: etiqueta, título, descripción y variable de
   agente) y esa variable en Railway; sus variables en
   `config/variables-retell.ts`; su clasificación en `lib/flujos/index.ts`
   (`clasificarPorAnalisis` o un archivo con reglas propias); su guion en
   Retell **con el webhook**. La base no cambia (`campanas.tipo` es texto). **Comprobar:** que aparezca "sin agente" hasta
   poner la variable; una llamada de cada desenlace.
2. **Cambiar la redacción de una pregunta del guion:** actualizar su patrón en
   `PASOS_ENTREGA` (o `CIERRE_*`) en `lib/flujos/entrega.ts` y preferir nodos de **texto
   fijo**. **Comprobar:** contestar "no" en esa pregunta y ver el motivo
   correcto (si sale "se cortó la llamada", no se reconoció la frase).
3. **Mandar una variable nueva al guion:** una entrada en
   `config/variables-retell.ts` (variable, palabras de la columna, formato y
   si es obligatoria); usarla en Retell como `{{variable}}`. Cualquier columna del
   archivo ya llega **cruda** con su encabezado como nombre.
4. **Cambiar reintentos:** `ESPERAS_ENTRE_INTENTOS_MIN` en `config/flujo.ts`
   (el número de intentos es su largo más uno); la rotación de teléfonos sale
   de `telefonoDeIntento` (índice módulo el número de válidos). Motivos,
   etiquetas de resultados y qué pasa a seguimiento también están en
   `config/flujo.ts`.
5. **Cambiar el tope de llamadas o el horario:** variables `MOTOR_MAX_SIMULTANEAS`
   y `MOTOR_HORARIO` (reinicia la app). Por encima de 20 (límite de Retell)
   hay que contratar concurrencia ($8 por línea al mes).
6. **Cambiar qué es un teléfono/fecha/dato válido:** **solo** `lib/datos-validos.ts`,
   `fechaISO` (`lib/format.ts`) o `leerRango` (`lib/retell-vars.ts`):
   las usan la pantalla, el servidor y el motor. No duplicar la regla.
7. **Cambiar un campo del análisis post-llamada:** el campo en Retell y su
   lectura en la `clasificar` del flujo (`lib/flujos/`) **a la vez**.
8. **Cambiar cuándo se escala a una persona:** el nodo EXTEMP y los campos
   `situacion_extemporanea`/`keyword_detectada` del análisis, y el paso 4 de
   `lib/flujos/entrega.ts`.
9. **Cambiar el número saliente / usar el 800:** `RETELL_FROM_NUMBER` y el
   alta del número en Retell con su troncal (`retell-numero-outbound.md`).
10. **Guardar un dato nuevo en el contacto:** una entrada en
    `config/contactos.ts` (clave, etiqueta, palabras de la columna y si agrupa
    métricas o se completa en la campaña). La base no cambia: va en
    `contactos.datos`. Quitar un campo no borra lo guardado; solo deja de
    verse. **Comprobar:** alta de uno, carga masiva y una campaña con esa
    columna.
11. **Mover Supabase a otra cuenta:** transferir el proyecto conserva URL y
    llaves (nada que cambiar en Railway/Retell); comprobar login, una llamada
    de prueba (llega a `retell_calls` y despierta al motor) y una descarga
    de grabación.
12. **Aplicar retención de grabaciones:** ya está construida (`lib/retencion.ts`, 3.10.5) y
    apagada; se enciende con `retencionAnios` en `config/almacenamiento.ts` (probar antes con
    `GRABACIONES_BORRADO_SIMULADO=1`).
13. **No guardar la grabación o la transcripción:** `grabacion`/`transcripcion` en
    `config/almacenamiento.ts` (3.10.7) y, si tampoco debe quedar en Retell, la opción de
    almacenamiento del agente. **Comprobar:** una llamada de prueba; a los 30 minutos
    `retell_calls` ya no tiene lo apagado y la ficha no lo muestra.

---

# PARTE 9 · Decisiones, límites y deuda conocida

**Decisiones deliberadas**

- La cola es Postgres y el motor vive en el proceso web: **simplicidad
  operativa** a cambio de acoplar despliegues y llamadas (4.5).
- **Reintentar va aparte del resultado** (`reintentar` en la `Clasificacion`).
- **El buzón de voz no es contacto.**
- **Confirmar exige la frase de cierre**; el análisis de Retell no confirma
  nada.
- **Se reintenta solo si no se habló con quien debía contestar.**
- **Una campaña es una foto del archivo** (`campana_contactos` copia los datos).
- **Un paciente por campaña** y **un paciente se da de alta antes**.
- **La validación se escribe una vez** y la usan pantalla, servidor y motor.
- **La base decide el turno** (`tomar_pendientes*`), no la app.

**Límites actuales**

| Límite | Valor |
| --- | --- |
| Llamadas simultáneas (Retell, toda la cuenta; incluye entrantes y otros agentes) | 20 incluidas; $8 por línea adicional al mes |
| Llamadas nuevas por segundo (Twilio) | 1 (la app separa 1.1 s) |
| Una llamada ocupa una línea | ~32 s si no contestan; 1–2 min si contestan |
| Duración mínima de una campaña | ~3 h (los 9 intentos se reparten en 10 min, 10 min, 1 h…) |
| Historial que carga la interfaz | las últimas 2,000 llamadas del motor |
| Filas por consulta de Supabase | 1,000 (por eso `listarPacientesMaestro` pagina) |
| Roles de usuario | ninguno |

**Deuda y pendientes:** borrar grabaciones por
retención; **respaldo de `retell-webhook`**; alertas automáticas (evento
adverso, saldo, motor detenido); transferencia
en vivo en EXTEMP; llamadas entrantes; verificación de personas autorizadas
(en pausa por decisión); la unicidad del nombre de paciente no está en la
base; el candado de teléfono compartido es por servidor; encabezados
duplicados en el Excel se pisan; no hay tope de filas al cargar.

---

# PARTE 10 · Mapa de archivos

Todo el código está en `app/src/`.

**Motor y datos (servidor)**

| Archivo | Qué hace |
| --- | --- |
| `instrumentation.ts` | El reloj (`setInterval`), solo con `MOTOR_ACTIVO=1` |
| `lib/motor.ts` | `tick()` y sus pasos, reintentos (`ESPERA_MIN`, `MAX_INTENTOS`), rotación de teléfonos, `tomarTurnos`, `marcarUno`, vigilante |
| `lib/motor-db.ts` | Todo el acceso a las tablas: crear/leer campañas, `actualizarPaciente`, `actualizarPacientesSiLibres`, `registrarIntento`, `registrarLlamadaManual`, `reencolarPacientes`, `cambiarEstadoCampana`, base de pacientes, historial |
| `lib/retell-calls.ts` | El núcleo de la clasificación: `clasificarLlamada()` (en curso, no se conectó, buzón, y el contrato `aResultado`), `completarAnalisis`, `leerResultados` |
| `lib/flujos/` | Un archivo por flujo con su `clasificar` (`entrega.ts`, el ejemplo), `por-analisis.ts` (genérico), `transcripcion.ts` (ayudas), `tipos.ts` (el contrato), `index.ts` (el registro) |
| `lib/retell-server.ts` | `crearLlamada`, `leerLlamada`, `agenteDe`, `tiposConfigurados`, `e164` |
| `lib/retell-vars.ts` | `construirVariablesRetell`, las variables del flujo (`variablesDe`, `esColumnaDe`, `valorDe`, `formatear`, `fechaLimiteISO`) y los formateadores (`nombreHablado`, fecha, `leerRango`, `cantidadEnPalabras`) |
| `config/` | Lo que define cada cliente: `flujo.ts` (flujos, etiquetas, motivos, reintentos, seguimiento), `variables-retell.ts` (variables del agente), `contactos.ts` (campos del contacto) y `almacenamiento.ts` (qué se guarda de cada llamada y la retención) |
| `lib/motor-horario.ts` | Horario permitido y "hoy" en México |
| `lib/grabaciones.ts` | Copia de grabaciones al bucket y enlaces firmados |
| `lib/supabase-server.ts` | Cliente con `service_role` |
| `lib/sesion-servidor.ts` | `sinSesion(req)` |

**Validación (navegador y servidor)**

| Archivo | Qué hace |
| --- | --- |
| `lib/datos-validos.ts` | `hayDato`, `textoValido`, `telefonoValido`, `tieneCaracteresRaros` |
| `lib/validar-pacientes.ts` | `datosDe`, `problemasDe`, detectores de columna, `datosParaPaciente` |
| `lib/contactos.ts` | Los campos del contacto: `camposParaGuardar`, `camposDeFila`, `completarCampos`, `columnasConCampos`, `grupoDe`, `CAMPO_AGRUPADOR` |
| `lib/columnas.ts` | `coincideColumna`, `valoresDeColumnas`: reconocer una columna por su encabezado |
| `lib/almacenamiento.ts` | `limpiezaEnSegundoPlano`: quita lo que no se guarda (3.10.7); `sinContenido` |
| `lib/nombres.ts` | `compararNombres`, `IndiceNombres`, `limpiarId` |
| `lib/pacientes-alta.ts` | `revisarAltas`, `datosOpcionales`, `seCrea` |
| `lib/format.ts` | `fechaISO`, `hoyCDMX`, `fechaLimiteVencida`, formatos |

**API** (`app/api/…/route.ts`, todas con `sinSesion` salvo `motor/tick`)

| Ruta | Qué hace |
| --- | --- |
| `datos` | Todo lo que la interfaz necesita para arrancar |
| `campanas` | `POST` crear/lanzar (3.5) |
| `campanas/[id]` | `GET` una · `PATCH` pausar/reanudar/cancelar · `DELETE` |
| `campanas/[id]/pacientes` | `PATCH` corregir, seguimiento en lote, volver a llamar. `404` si algún paciente no es de esa campaña (`sonDeLaCampana`) |
| `campanas/[id]/notas` | `POST` agregar nota (no se borran). `404` si el paciente no es de esa campaña |
| `pacientes` | Base de pacientes: `GET`, `POST` alta, `PATCH`, `DELETE` |
| `llamadas-manuales` | `POST` registrar llamada de agente (4.3) |
| `grabaciones/[callId]` | `GET` enlace firmado |
| `retell/estado` | Qué tipos tienen agente |
| `motor/tick` | `POST` despierta al motor (`x-motor-secret`) · `GET` configuración |

**Interfaz**

| Archivo | Qué hace |
| --- | --- |
| `app/campanas/nueva/page.tsx` | Etapas 2–5 en el navegador: tipo, archivo, mapeo, cruce, conflictos, lanzar |
| `app/campanas/[id]/page.tsx` | La campaña: vistas, gráficas, pausar/cancelar, polling |
| `app/campanas/page.tsx` | Lista de campañas |
| `app/pacientes/page.tsx` + `components/pacientes-base.tsx` | Base de pacientes y seguimiento |
| `app/dashboard/page.tsx` | Dashboard general |
| `app/login`, `recuperar`, `nueva-contrasena`, `cuenta` | Acceso y cambio de contraseña |
| `components/excel-dropzone.tsx` | Etapa 1: leer `.xlsx`/`.csv`/pegado |
| `components/paciente-modal.tsx` | La ficha: datos, historial con transcripción y grabación, registrar llamada, corregir, bitácora. La tarjeta de frascos toma las columnas "Frascos …" y las de presentación ("Damoctocog alfa pegol 500 UI", `esColumnaFrascos`); el resto va a "otros datos". Los formularios se reinician solo al abrir otro paciente; si llegan datos nuevos del mismo (nota, guardado, fin de una llamada) los borradores se quedan y en el estatus solo se actualiza lo que no se ha tocado |
| `components/badges.tsx` | Etiquetas y `estatusDe` |
| `components/metricas-campana.tsx`, `vistas.tsx`, `pacientes-table.tsx`, `ui.tsx` | Piezas de pantalla |
| `lib/store.ts` | Copia en memoria del servidor (zustand) y acciones |
| `lib/api.ts`, `lib/auth.ts`, `lib/sesion.ts` | `fetchApi`, sesión, nombre del representante |
| `lib/stats.ts`, `lib/stats-dashboard.ts` | Cálculos |
| `lib/xlsx-read.ts`, `lib/export-excel.ts` | Leer y escribir `.xlsx` sin librerías |
| `lib/types.ts` | **El vocabulario del sistema**; buen punto de partida |

---

## Documentos relacionados

- [`../supabase/esquema.sql`](../supabase/esquema.sql) — la base completa, comentada.
- [`retell-numero-outbound.md`](retell-numero-outbound.md) — el número, el troncal y el webhook.
- [`pruebas.md`](pruebas.md) — lo que ya se probó, cómo, y cómo probar un cliente nuevo.
- [`precios.md`](precios.md) — costos de operación.
- [`../DEPLOY.md`](../DEPLOY.md) — despliegue y mudanza de Railway.
