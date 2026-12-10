# Fase 2: de JIVI a plantilla mínima

El plan de trabajo para convertir este repo (todavía JIVI limpio) en una
plantilla que se pueda replicar para cualquier cliente. Las decisiones están
en `decisiones.md`; el avance de cada pieza, en `estandarizacion.md`.

## La idea

El guion y el flujo de Retell cambian mucho de un cliente a otro. La
plantilla **no depende del guion**: fija la estructura. Quien monta un
cliente construye su flujo en Retell, lo conecta siguiendo la guía y escribe
las reglas propias de su flujo en un solo lugar.

Primero se hace la **plantilla mínima**: el núcleo que comparten todos los
casos. Lo que solo algunos clientes necesitan se agrega después como
**módulos** (sección 5), sin tocar el núcleo. Todo es de **salida**: el
sistema llama; recibir llamadas sería otro módulo.

## 1. Qué se queda (el núcleo)

- **Motor:** cola en Postgres, tope de llamadas simultáneas, horario y
  reintentos con rotación de teléfonos.
- **El nombre armado desde la app** (`nombre_hablado`) para que el agente no
  deletree. Se manda siempre. También los formateadores de lo que se dice en
  voz alta (fechas, horas, números en palabras).
- **El estatus en tres capas** (sección 3): Retell extrae, las reglas del
  flujo deciden, el núcleo recibe un contrato fijo.
- **Campañas por archivo,** como una variante de entrada (carga, validación y
  lanzamiento). Un caso sin campañas usa una campaña permanente que la
  interfaz no muestra como tal; la base no cambia.
- **Interfaz por componentes:** seguimiento, ficha del contacto, bitácora y
  métricas reciben una lista de contactos, vengan de una campaña o no. La
  página de campaña es una forma de armarlos; otra variante los arma sin
  campañas.
- **Datos incorrectos, llamadas manuales, grabaciones y retención, panel,
  Excel, sesión** y la función `retell-webhook`.

## 2. Qué se va

- Los tipos Calidad y Vida (encuesta, calificación, P1–P5, doctor, sus
  métricas, filtros y plantillas de Excel). Su clasificación queda como
  ejemplo documentado (sección 3).
- Lo de Bayer dentro de Entrega: la regla que convertía las columnas de
  frascos del Excel de Bayer en una frase para la voz (`frascos_texto`),
  `frascos-jivi`, documentos y personas autorizadas. El mecanismo columna →
  variable y los formateadores se quedan.
- La marca Bayer/JIVI (textos, logo, colores); se vuelve configurable.
- Los documentos de historia de JIVI (reportes, pruebas, checklist de Bayer,
  guion de frascos, CSV de QA, `generar-sesion-50.mjs`). **Antes de borrarlos**
  se resume en `docs/pruebas.md` qué se probó, cómo y qué resultó, y cómo
  probar un cliente nuevo.
- En la base: las columnas del flujo de Entrega en `retell_calls`; `hospital`,
  `domicilio`, `referencia` y `personas_autorizadas` (pasan a un JSON de
  campos del contacto); `calificacion` y `respuestas`.

## 3. Cómo se estandariza

Todo lo que se personaliza vive en `app/src/config/`. El `.env` queda solo
para secretos e identificadores.

| Archivo | Qué define |
| --- | --- |
| `config/marca.ts` | Nombre del producto, nombre del asistente, colores y logo |
| `config/flujo.ts` | Estatus y motivos posibles, qué pasa a seguimiento, reintentos (cuántos y cada cuánto) y las reglas de clasificación del flujo |
| `config/variables-retell.ts` | Qué columna del archivo llena cada variable del agente y con qué formato. Las básicas van fijas: nombre, nombre hablado, teléfono e ID |
| `config/contactos.ts` | Campos extra del contacto, si el cliente los necesita |
| `config/almacenamiento.ts` | Qué se guarda de cada llamada: grabación, transcripción, ambas o ninguna, y la retención |

**El estatus, en tres capas:**

1. **Retell extrae:** el análisis post-llamada con los campos que define cada
   flujo (lo que necesita entender lenguaje: motivo, sentimiento, respuestas
   abiertas, temas de salud o escalamiento).
2. **Reglas del flujo:** una función `clasificar(llamada)` por flujo, que
   recibe el análisis, la transcripción y las variables, y la escribe el
   desarrollador para su guion. Ahí van las validaciones verificables, por
   ejemplo "confirmada solo si se oyó la frase de cierre" o "la respuesta de
   la P4 es una sugerencia real". El lector de transcripción de Entrega y la
   clasificación de Calidad de JIVI quedan como **ejemplos documentados**, no
   en el núcleo.
3. **Contrato fijo hacia el núcleo:** estatus, motivo, si se reintenta, si
   requiere humano (sustituye al "evento adverso" de JIVI) y si el número es
   equivocado. El motor, los reintentos y las pantallas solo leen esto. La
   lista final se cierra en la etapa 2.

**Qué va en Retell y qué afuera** (criterio para la guía): en Retell lo que
necesita entender lenguaje; en la app lo que mueve la operación o el dinero
(confirmar, reintentar) con una regla verificable, los cálculos y cómo se dice
cada dato. En JIVI el análisis de Retell llegó a dar un falso "confirmada".

**Almacenamiento configurable:** grabación, transcripción, ambas o ninguna.
Si no se guarda la transcripción, la app la usa para clasificar y la borra
después. Para que "ninguna" sea real, la guía explica también el ajuste de
almacenamiento del agente en Retell (`data_storage_setting`), porque Retell
guarda su propia copia.

**Un solo flujo, con lugar para más.** La plantilla trae un flujo (`entrega`).
`campanas.tipo` se queda como texto, sin lista fija. Agregar otro asistente:
crear el agente en Retell, agregar `RETELL_AGENT_ID_<NOMBRE>` al `.env`, copiar
el archivo del flujo y registrarlo. Sin tocar la base ni el motor.

**Lenguaje:** "paciente" pasa a "contacto" en pantallas, tipos y rutas.

**Nombres (de trabajo, pueden cambiar):** producto **Konfirma**, asistente
**Kai**. Viven solo en `config/marca.ts`. La carpeta `jivi-app/` pasa a `app/`,
neutra, para que un cambio de nombre no obligue a mover carpetas.

## 4. Etapas de la plantilla mínima

Cada etapa es un commit que compila y se puede probar.

1. **Quitar Calidad, Vida y lo de Bayer** (código, base, pantallas y documentos
   de historia, con `docs/pruebas.md` escrito antes de borrar los reportes).
   Renombrar `jivi-app/` a `app/`. **Hecha.** Quedan para su etapa: la marca y
   "paciente" (4), hospital y datos del contacto (3), el lector de
   transcripción de Entrega (2) y las menciones sueltas en `arquitectura.md`
   (6).
2. **Estatus en tres capas:** el contrato, `clasificar()` por flujo con la
   regla de Entrega como ejemplo, el webhook genérico y `retell_calls` sin
   columnas del flujo. **Hecha.** El contrato (`lib/flujos/tipos.ts`):
   `resultado` (confirmada · no_confirmada · requiere_humano · sin_contacto),
   `motivo`, `reintentar`, `datoIncorrecto`, `porque`, `fechaReprogramada`.
   Comprobado contra la clasificación anterior con 24 llamadas de prueba:
   mismo estatus, motivo y reintento en todas.
3. **`config/`:** flujo, variables de Retell, campos del contacto (con
   `contactos.datos` en JSON) y almacenamiento. **Hechos:** `flujo.ts` (3a),
   `variables-retell.ts` (3b), `contactos.ts` (3c) y `almacenamiento.ts`
   (3d). **Hecha.**
4. **Marca, lenguaje e interfaz:** `config/marca.ts`, logo en Storage (bucket
   `marca`), "paciente" → "contacto" y las pantallas de seguimiento, ficha y
   bitácora como componentes que no dependen de la campaña.
5. **Guía para conectar Retell** (`docs/conectar-retell.md`): agente, modelo,
   voz y tiempos; webhook y eventos; variables; cómo definir el análisis
   post-llamada; qué va en Retell y qué afuera; almacenamiento en Retell; cómo
   agregar otro asistente. Más un agente base de ejemplo en `retell/`.
6. **Documentación:** README "Montar un cliente nuevo" con los pasos y qué
   cambiar en cada archivo; `arquitectura.md` reescrito para la plantilla; un
   CSV de ejemplo con datos ficticios.
7. **Prueba de punta a punta** en un Supabase nuevo, con llamadas reales a
   números del equipo.
8. **Revisión a fondo** de errores y código sin uso sobre la plantilla ya
   limpia, y **repo nuevo con un solo commit inicial** (así el historial no
   lleva datos de Bayer).

**Especificaciones del agente que usamos** (de la v51, para la guía de la
etapa 5): modelo `gpt-4.1` en cascada, voz `retell-Alejandro` a velocidad 0.94,
idioma `es-419`, respuesta 0.9, sensibilidad a interrupciones 0.6, duración
máxima 10 min, cuelga a los 61 s de silencio, cuelga en buzón, análisis
post-llamada con `gpt-4.1`.

**Lo que JIVI hacía en Retell y en la app** (referencia para la guía):

| | Retell (el agente) | La app |
| --- | --- | --- |
| Antes | — | Arma variables para la voz (`nombre_hablado`, fecha y hora en palabras, `frascos_texto`) y valida el archivo |
| Durante | Conversación, voz y modelo; lee las variables y extrae nombre, fecha, hora y motivo | — |
| Después | Análisis: Entrega (tema de salud, reprogramación, número equivocado y su frase, no reconoce); Calidad (P1–P5 con sentimiento, pide contacto y por qué) | Entrega: recorría la transcripción paso a paso (confirmada, motivo, buzón, llamada cortada) y la combinaba con el análisis. Calidad: calificación, sugerencia real en P4, pidió contacto |
| Operación | Envía el webhook | Reintentos, rotación de teléfono y seguimiento |

## 5. Módulos (después de la plantilla mínima)

Salieron del caso EnvíaYA (leads que llegan desde una página web, contacto por
llamada y WhatsApp, resultados en su CRM). Cada uno se activa por cliente; el
núcleo no cambia.

| Módulo | Qué agrega |
| --- | --- |
| **API de eventos** | Los contactos entran por API (por ejemplo "verificó OTP", "abandonó", "compró") en vez de por archivo. Caen en una campaña permanente; un evento puede programar o cancelar el contacto |
| **Secuencia multicanal** | Los reintentos pasan de "intento n, espera X" a pasos de "canal + espera" (llamada, WhatsApp…), con cancelación en cualquier paso |
| **WhatsApp** | Canal de mensajes, con plantillas aprobadas por Meta |
| **Envío a CRM / webhook de salida** | Al cerrar cada contacto se manda el resultado (estatus, resumen, transcripción, fuente) a un sistema externo |
| **Pantalla de ajustes** | Lo que el cliente cambia mientras opera (tiempos, esperas, horario, umbrales) se edita desde el panel y se guarda en Supabase |
| **Prueba A/B de canal** | Reparte el canal inicial y mide resultados por canal |

**Regla para dónde vive cada ajuste:** lo que define Konfront al montar el
cliente va en `config/`; lo que el cliente cambia mientras opera va en la
pantalla de ajustes (módulo).

**Para que los módulos se puedan agregar sin rehacer el núcleo,** la plantilla
mínima ya debe dejar: la entrada de contactos separada de la campaña por
archivo, el resultado de cada contacto en un solo punto de cierre (de donde
un módulo de salida lo puede tomar) y la lista de reintentos como datos, no
como código fijo.
