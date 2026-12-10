# Decisiones

Bitácora corta: qué se decidió, cuándo y por qué. Lo más nuevo arriba. Las
decisiones no se borran; si una cambia, se agrega una nueva que la reemplace y
se marca la vieja como "reemplazada por…".

---

## Por decidir

| Tema | Opciones | Recomendación | Notas |
| --- | --- | --- | --- |
| Modelo de clientes | (a) Una instancia por cliente: copiar plantilla, configurar, desplegar. (b) Un solo sistema multi-cliente con `empresa_id` y RLS en cada tabla. | (a) para arrancar | (a) encaja con cómo está hecho hoy; (b) escala mejor pero es una reconstrucción importante. |
| Nombre del producto y del asistente | De trabajo: Konfirma (producto) y Kai (asistente) | — | konfirma.mx y .com.mx se registraron en 2026; revisar en el IMPI antes de invertir en la marca. Libres: konfirma.io, konfrontkonfirma.com/.mx, konfirmavoz.com. |

---

## 2026-12-10 · Llaves nuevas de Supabase (publishable y secret)

**Decisión:** la app usa tres variables de Supabase:
`NEXT_PUBLIC_SUPABASE_URL` (una sola URL para servidor y navegador),
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_…`, reemplaza a
*anon*) y `SUPABASE_SECRET_KEY` (`sb_secret_…`, reemplaza a *service_role*).
`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` y `NEXT_PUBLIC_SUPABASE_ANON_KEY`
ya no se leen. La Edge Function toma la secreta de `SUPABASE_SECRET_KEYS` (la
pone Supabase) y solo si no hay llaves nuevas cae a la *service_role*.

**Por qué:** Supabase reemplazó las llaves JWT (*legacy*) por las nuevas, que
se rotan y revocan una por una sin tumbar la app; los proyectos nuevos ya
nacen con ellas. Dos variables con la misma URL eran una forma más de
equivocarse al configurar.

## 2026-12-10 · El repo, en GitHub con el historial reiniciado

**Decisión:** el repo vive en `github.com/Konfront-tech/TemplateAI`,
privado, con las ramas `main` y `demo`. Cada rama se subió como un solo
commit (reemplazando el README inicial del repo); el historial anterior no se
sube y queda respaldado fuera del repo. Los archivos se subieron como
estaban, con los restos de Bayer que quedan en `main` (se quitan en la
etapa 4).

**Por qué:** los commits viejos traían el proyecto de Supabase, el dominio,
teléfonos e IDs de Retell de JIVI; ningún archivo actual los tiene. Subir un
solo commit es más simple y seguro que reescribir el historial. Se subió
ya, sin esperar la limpieza de la etapa 4, porque el repo es privado y hace
falta para desplegar la demo.

## 2026-12-10 · Qué se guarda de cada llamada, en `config/almacenamiento.ts`

**Decisión:** cada cliente elige si se guarda la grabación, la transcripción,
las dos o ninguna. Lo que no se guarda se usa igual para clasificar y la app
lo quita de la base 30 minutos después de colgar, cuando el intento ya se
cerró; tampoco se muestra ni va en el Excel. Apagar una opción no borra el
historial anterior (solo las llamadas de los últimos 2 días); eso lo hace la
retención, cuyos años y borrado en Retell pasan de variables de entorno a la
misma configuración. Lo que guarda Retell se configura en el agente
(`data_storage_setting`) y queda documentado.

**Por qué:** el webhook no lee la configuración de la app y la clasificación
necesita la transcripción, así que quitarla después del cierre es la forma de
no perder la clasificación. Que apagarlo no borre el historial evita una
pérdida de datos por un cambio de configuración. Los años de retención son
una decisión del cliente, no un secreto: van con la configuración.

## 2026-12-10 · Los campos del contacto, en JSON y definidos en `config/contactos.ts`

**Decisión:** el contacto conserva fijos el ID, el nombre y los tres
teléfonos. Lo demás (en JIVI: hospital, domicilio, referencia, personas
autorizadas) va en `contactos.datos` (JSON) y cada cliente lo define en
`config/contactos.ts`, con la clave, la etiqueta, las palabras con las que se
reconoce la columna y tres opciones: `vacioEsValido` (un "N/A" no es error),
`agrupaMetricas` (solo uno: da el desglose "Por …" en métricas y dashboard)
y `completaCampana` (si la fila de la campaña no lo trae, se usa el del
contacto). Al lanzar una campaña, los campos válidos del archivo se **suman**
a los del contacto (`fusionar_contacto`, en la base); al corregir a mano, el
campo enviado reemplaza al anterior y los demás se quedan, incluso los que
ya no estén en la configuración.

**Por qué:** cada cliente pide datos distintos y no debe tocar la base para
agregarlos. Fusionar en la base evita leer y reescribir el JSON desde la app
(y perder un campo si dos campañas actualizan al mismo contacto a la vez).
Un solo campo agrupador mantiene las métricas simples; el que haga falta otro
desglose lo pide como cambio.

## 2026-12-09 · Primero la plantilla mínima; lo demás, módulos

**Decisión:** la fase 2 deja una plantilla mínima con el núcleo que comparten
todos los casos (campañas por archivo, motor, reintentos, Retell, análisis,
panel). Lo que solo algunos clientes necesitan (API de eventos, secuencia
multicanal, WhatsApp, envío a CRM, pantalla de ajustes, prueba A/B) se agrega
después como módulos, sin tocar el núcleo. Plan completo: `fase-2.md`.

**Por qué:** salió del caso EnvíaYA, que no usa campañas por archivo. Hacer
todo de una vez retrasaría la plantilla; hacerlo solo para un cliente obligaría
a rehacerlo genérico después. La plantilla mínima ya deja separadas la entrada
de contactos, el cierre de cada contacto y la lista de reintentos para que los
módulos se conecten ahí.

## 2026-12-10 · El contrato de la clasificación

**Decisión:** todo flujo entrega al núcleo una `Clasificacion`
(`lib/flujos/tipos.ts`): `resultado` (`confirmada`, `no_confirmada`,
`requiere_humano`, `sin_contacto`), `motivo`, `reintentar`, `datoIncorrecto`
(número equivocado o no reconoce, con la frase), `porque` (por qué requiere a
una persona), `fechaReprogramada`, `detalle` y `seguimiento`. Por omisión:
reintenta solo en `sin_contacto`, y un motivo desconocido cuenta como `otro`.
Un flujo nuevo puede usar `clasificarPorAnalisis`, que lee esos mismos campos
directo del análisis post-llamada de Retell, sin escribir código. "Evento
adverso" pasa a llamarse `requiere_humano` ("Requiere atención"). Los campos
de cada flujo dejan de tener columna en `retell_calls`: viajan en el JSON del
análisis y de las variables extraídas.

**Por qué:** el núcleo (motor, reintentos, pantallas) no debe depender del
guion; con el contrato, cambiar el guion solo toca el flujo. Escalar a una
persona sirve a cualquier cliente, no solo a temas de salud.

## 2026-12-10 · Revisión del plan de la fase 2

**Decisión:**
- **Estatus en tres capas** (reemplaza "El estatus sale solo del análisis
  post-llamada"): Retell extrae; una función `clasificar()` por flujo, escrita
  por el desarrollador, aplica las reglas verificables de su guion; el núcleo
  recibe un contrato fijo. El lector de transcripción de Entrega y la
  clasificación de Calidad quedan como ejemplos documentados.
- **La campaña es una variante de entrada,** no el centro: un caso sin
  campañas usa una campaña permanente. Todo es de salida.
- **La interfaz** (seguimiento, ficha, bitácora, métricas) se arma con
  componentes que reciben una lista de contactos, para reconstruir variantes
  sin campañas.
- **Almacenamiento configurable:** grabación, transcripción, ambas o ninguna
  (`config/almacenamiento.ts`), incluido el ajuste equivalente en Retell.
- **Las pruebas de JIVI se resumen** en `docs/pruebas.md` antes de borrar los
  reportes.
- **La guía de Retell** documenta agente, modelo y tiempos, y qué conviene
  evaluar en Retell y qué en la app.

**Por qué:** cada guion necesita reglas propias (en Calidad, revisar si la P4
era una sugerencia real) que el análisis solo no resuelve; amarrarlas al
núcleo obligaría a reescribirlo por cliente. Lo demás sale de que no todos los
clientes trabajan por campañas (EnvíaYA) ni quieren guardar lo mismo.

## 2026-12-09 · El estatus sale solo del análisis post-llamada

**Reemplazada por** "Revisión del plan de la fase 2" (2026-12-10): el estatus
va en tres capas, con reglas por flujo.

**Decisión:** la app deja de leer la transcripción frase por frase (amarrada
al guion de Bayer). El estatus sale del análisis post-llamada de Retell, con
un contrato de campos fijo que todo flujo debe extraer (`resultado`, `motivo`,
`numero_equivocado`, `requiere_humano`, `fecha_reprogramada`; la lista final
se cierra al construirlo). `requiere_humano` sustituye al "evento adverso".
Se conservan el nombre armado desde la app (`nombre_hablado`) y el motor de
reintentos.

**Por qué:** el guion cambia mucho entre clientes; con el contrato, cambiar el
guion no obliga a cambiar el código. Ojo: en JIVI el análisis llegó a dar un
falso "confirmada"; el prompt de cada campo del contrato debe ser estricto y
probarse con llamadas reales.

## 2026-12-09 · Un solo flujo, todo lo personalizable en `config/`

**Decisión:** la plantilla trae un solo flujo (`entrega`); Calidad y Vida se
borran y se documenta cómo agregar otro asistente sin tocar la base ni el
motor (`campanas.tipo` queda como texto libre). Todo lo personalizable vive en
`app/src/config/` (marca, flujo, variables de Retell, campos del contacto); el
`.env` queda solo para secretos e identificadores. La marca va en
`config/marca.ts` y no en variables `NEXT_PUBLIC_MARCA_*` (reemplaza esa parte
de la decisión del 2026-12-03). La carpeta `jivi-app/` pasa a `app/`. La fase
termina con un repo nuevo de un solo commit, sin el historial de JIVI.

**Por qué:** con una copia de la plantilla por cliente, tener todo lo
personalizable en un solo lugar es lo más fácil de replicar; un nombre de
carpeta neutro evita moverla si cambia el nombre del producto; el repo nuevo
resuelve de una vez la limpieza del historial.

---

## 2026-12-03 · Un solo esquema de base, en dos etapas

**Decisión:** la base se monta con un solo archivo, `supabase/esquema.sql`, y
se borran las migraciones de JIVI. Primera etapa (hecha): el esquema funciona
igual que hoy, limpio de lo que nadie lee o está repetido, con las tablas ya
llamadas `contactos` y `campana_contactos`. Segunda etapa (pendiente): llevar
los campos propios del flujo de Entrega (`situacion_extemporanea`,
`keyword_detectada`, `fecha_reprog`, `nombre_paciente`, `fecha_entrega`, datos
del contacto como hospital o domicilio) a JSON configurable por cliente.

**Por qué:** primero una base que se pueda montar desde cero y se comporte
igual; luego estandarizar. Renombrar las tablas desde el inicio evita una
migración de datos en cada cliente después.

**Consecuencia:** la base de la plantilla ya no es compatible con la de JIVI.
Un parche traído de JIVI que toque tablas o columnas hay que adaptarlo a mano.

## 2026-12-03 · El secreto del motor vive en Vault

**Decisión:** `avisar_al_motor()` lee la URL de la app y el `MOTOR_SECRET` de
Vault (`motor_url`, `motor_secret`) en vez de tenerlos escritos en su código.

**Por qué:** el esquema queda igual para todos los clientes y nadie tiene que
editar una función (ni pegar el secreto en un archivo) para montar uno. En
JIVI el secreto llegó a subirse al repo por eso (ver `lecciones.md`).

## 2026-12-03 · La marca se configura en un solo lugar, fuera del repo

**Decisión:** un solo módulo de código (`src/config/marca.ts`) es lo único que
lee la marca; tiene valores neutros de plantilla. Lo de cada cliente llega
por pocas variables `NEXT_PUBLIC_MARCA_*` en el `.env` (nombre, cliente, color
principal y de acento; los tonos se calculan del color principal; los colores
de estado quedan fijos). El logo se sube al Supabase del cliente, en una
carpeta pública `marca/` de Storage, y se muestra con `next/image`. El README
dice exactamente qué variable cambiar, dónde subir el logo y en qué archivo
vive la configuración, para que montar un cliente sea repetible.

**Por qué:** que se modifique rápido y en un solo lugar, sin meter datos de
clientes a la plantilla (un archivo por cliente dentro del repo los volvería
a meter). Las `NEXT_PUBLIC_` quedan fijas al construir: cambiar la marca pide
redesplegar (Railway lo hace solo al guardar la variable). Si un día se quiere
cambiar sin redesplegar, el paso siguiente es una tabla de configuración en
Supabase.

**Estado:** aprobada; falta construirla. Reemplazada en parte por "Un solo
flujo, todo lo personalizable en `config/`" (2026-12-09): la marca va en
`config/marca.ts`, no en variables del `.env`.

## 2026-12-01 · Infraestructura mínima de producción: Supabase Pro + cómputo Micro

**Decisión:** ningún cliente en producción con cómputo Nano. Mínimo Micro
(1 GB); Small (2 GB) o más si hay varias campañas grandes el mismo día o mucha
gente en el panel. Plan Pro siempre que se guarden grabaciones.

**Por qué:** en JIVI, Nano (0.5 GB) se quedó sin memoria el día de 5 campañas y
el proyecto entero se volvió lento (27-nov-2026). Micro cuesta prácticamente
lo mismo. Las grabaciones rebasan el 1 GB del plan gratuito en días.

## 2026-12-01 · Grabaciones en MP3 de 48 kbps con ffmpeg y verificación

**Decisión:** las grabaciones se guardan en MP3 de 48 kbps convertidas con
ffmpeg (`ffmpeg-static`) en un proceso aparte; cada MP3 se verifica (duración y
sonido) y si algo falla se guarda el WAV.

**Por qué:** 8 veces menos espacio y carga en Supabase, sin diferencia audible
en voz telefónica (confirmado escuchando grabaciones reales). Se descartó
`lamejs`: a 32 kbps entregaba archivos mudos sin error. Se descartó convertir
dentro del proceso de la app: congelaba el panel y el motor unos segundos.

## 2026-12-01 · Las pantallas piden solo lo que cambió y el detalle bajo demanda

**Decisión:** carga inicial una vez; después, refresco por cambios
(`actualizado_en`); el historial de llamadas y las transcripciones se piden al
abrir la ficha o al descargar el Excel. Toda lista que crece se lee por páginas.

**Por qué:** volver a pedir todo cada pocos segundos saturó Supabase con un
volumen real (~6 MB por refresco, creciendo con cada campaña) y los topes de
filas cortaban datos en silencio. Ahora un refresco pesa ~15 KB y no crece.

## 2026-11-26 · El contexto vive en el repo

**Decisión:** todo el contexto del producto (estado, decisiones, lecciones)
se escribe en Markdown dentro del repo: `CLAUDE.md` en la raíz y
`docs/plantilla/`. La memoria de Claude queda solo para preferencias
personales de trabajo.

**Por qué:** la memoria de Claude está ligada a la carpeta de JIVI y no viaja
con el repo; lo que se platica en una conversación se pierde. Un documento en
el repo lo leen igual una persona y Claude.

## 2026-11-20 · Repo aparte; JIVI no se toca

**Decisión:** la plantilla vive en `C:\Users\Sabrina\Plantilla JIVI`, con su
propio git. El punto de partida es una copia de los archivos versionados de
JIVI al commit `41b219b`, más el cambio local que había sin commit en
`docs/supabase-aviso-motor.sql`. Sin historial de git, `node_modules` ni
`.env`. Se agregaron la edge function `retell-webhook` (que no estaba en el
repo de JIVI) y el agente de Entrega exportado de Retell (v51).

**Por qué:** JIVI está en producción con Bayer; estandarizar implica quitar y
renombrar mucho, y no debe afectarlo.

---

## Decisiones de producto heredadas de JIVI

Se tomaron con Bayer y, salvo que se decida otra cosa, valen como
comportamiento por defecto de la plantilla.

- **Base de contactos antes de campañas.** Los contactos se dan de alta antes
  de cualquier campaña, sin duplicados (mismo ID o mismo nombre no crea; nombre
  casi igual pregunta). El archivo de una campaña se cruza por nombre con la
  base; lo que no cruza queda como conflicto editable y con conflictos no se
  lanza.
- **Cada flujo exige los datos que su guion usa.** Si falta un dato que el
  agente va a decir, la campaña no se lanza.
- **Sin estatus predeterminado.** El usuario elige el resultado de una llamada
  manual; nada viene preseleccionado.
- **La bitácora no se borra.** Las notas de seguimiento (escritas o
  automáticas) son un registro; no hay borrado desde la app.
- **"Datos incorrectos" vale por campaña.** Un número marcado como equivocado
  no se vuelve a marcar en esa campaña (se sigue con los otros teléfonos), pero
  una campaña nueva sí lo vuelve a intentar.
- **Reintentos rotan entre teléfonos válidos** (9 intentos en 3 rondas).
- **Retención de grabaciones:** audio y transcripción juntos, solo al cumplir
  el plazo (en JIVI, 10 años); borrar una llamada o campaña en el panel no
  borra la grabación. Apagada por omisión.
- **Toda ruta `/api` exige sesión**, excepto el pulso del motor, que usa su
  propio secreto.
