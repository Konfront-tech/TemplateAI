# Plantilla de campañas de llamadas con agentes de voz

Panel web para que un equipo suba un archivo de contactos (Excel), lance
**campañas de llamadas automáticas con agentes de voz con IA** y dé seguimiento
a los resultados: confirmados, no confirmados (con motivo), sin respuesta,
datos incorrectos y eventos adversos. Un **motor** hace las llamadas solo,
con reintentos y horario, y guarda grabación y transcripción de cada una.

Nace de **JIVI**, el panel que Konfront construyó para un programa de
pacientes (confirmar entregas, encuestas y citas). Este repositorio es la
**plantilla de producto** que sale de ahí: hoy trae un solo flujo, el de
confirmación de entrega, y se puede agregar otro asistente.

> **Estado:** el código todavía es la copia de JIVI con sus optimizaciones;
> lo específico del primer cliente (textos, tipos de campaña, columnas del
> Excel) está pendiente de volverse configuración. El plan y su avance están
> en [`docs/plantilla/estandarizacion.md`](docs/plantilla/estandarizacion.md).

---

## Contenido

1. [Cómo funciona](#1-cómo-funciona)
2. [Tecnologías utilizadas](#2-tecnologías-utilizadas)
3. [Infraestructura recomendada](#3-infraestructura-recomendada)
4. [Instalación en tu computadora](#4-instalación-en-tu-computadora)
5. [Montar un cliente nuevo](#5-montar-un-cliente-nuevo-producción)
6. [Variables de entorno](#6-variables-de-entorno)
7. [Estructura de carpetas](#7-estructura-de-carpetas)
8. [Optimizaciones de rendimiento y confiabilidad](#8-optimizaciones-de-rendimiento-y-confiabilidad)
9. [Despliegue y documentación](#9-despliegue-y-documentación)

---

## 1. Cómo funciona

```
  Navegador ──► App Next.js (app/, en Railway) ──► Retell (crea la llamada)
                    │  ▲                                     │
                    │  │ aviso al colgar (pg_net)            ▼
                    ▼  │                            Twilio (la llamada telefónica)
                Supabase ◄── Edge Function retell-webhook ◄── Retell (resultado,
       (Postgres, Auth, Storage)                            transcripción, grabación)
```

1. El equipo sube un Excel con los contactos y crea una **campaña**.
2. El **motor** (dentro de la app) toma contactos pendientes y les marca por
   **Retell** con el agente de voz del tipo de campaña: hasta 9 intentos y
   3 teléfonos por contacto, respetando el horario y el tope de llamadas
   simultáneas.
3. Al terminar, Retell manda el resultado a la **Edge Function**
   `retell-webhook` de Supabase, que lo guarda. La base **despierta al motor**
   en 3 a 5 segundos para que cierre la llamada y marque la siguiente.
4. La app clasifica el resultado, **copia la grabación en MP3** a su propio
   almacén y lo muestra en vivo en el panel.

El detalle completo (motor, reglas de estatus, reintentos, esquema) está en
[`docs/arquitectura.md`](docs/arquitectura.md).

---

## 2. Tecnologías utilizadas

### Lenguajes

| Lenguaje | Dónde |
| --- | --- |
| **TypeScript 5** (modo estricto) | Toda la app: pantallas, API y motor (`app/`) |
| **SQL (PostgreSQL)** | Esquema, funciones y disparadores (`docs/supabase-*.sql`) |
| **TypeScript sobre Deno** | La Edge Function `retell-webhook` (`supabase/functions/`) |
| **CSS con Tailwind** | Estilos |

### Frameworks y librerías de la app

| Tecnología | Versión | Para qué |
| --- | --- | --- |
| [Next.js](https://nextjs.org/) (App Router) | 16.3.3 | Pantallas, rutas de API y el proceso del motor, en un solo servidor |
| [React](https://react.dev/) | 19.2.8 | Interfaz |
| [Tailwind CSS](https://tailwindcss.com/) | 4 | Estilos |
| [zustand](https://zustand.docs.pmnd.rs/) | 5 | Estado en el navegador (copia de lo que hay en la base) |
| [@supabase/supabase-js](https://supabase.com/docs/reference/javascript) | 2 | Acceso a la base, sesión y almacén de archivos |
| [ffmpeg-static](https://www.npmjs.com/package/ffmpeg-static) | 5 | Convertir las grabaciones a MP3 (trae el programa ffmpeg) |
| [lucide-react](https://lucide.dev/) | 1 | Íconos |
| clsx · tailwind-merge | — | Utilidades de clases CSS |
| ESLint | 9 | Revisión de código |

El lector y escritor de Excel (`.xlsx`) son **propios**
(`lib/xlsx-read.ts`, `lib/export-excel.ts`): la librería que se probó primero
devolvía 0 filas con archivos reales.

### Servicios externos

| Servicio | Para qué |
| --- | --- |
| [Supabase](https://supabase.com/) | Base de datos PostgreSQL, usuarios (Auth), almacén de grabaciones (Storage), Edge Functions y `pg_net` para despertar al motor |
| [Retell AI](https://www.retellai.com/) | Agentes de voz con IA: hacen la llamada, siguen el guion, transcriben y analizan |
| [Twilio](https://www.twilio.com/) | Número telefónico y troncal SIP por donde salen las llamadas |
| [Railway](https://railway.app/) | Servidor de la app (Node.js 20+), despliegue desde GitHub |

---

## 3. Infraestructura recomendada

El tamaño correcto depende de **cuánto llama** el cliente y de **cuánto tiempo
debe guardar las grabaciones**. No hay una medida única: estas son las
referencias medidas en JIVI.

### Supabase: plan y tamaño de cómputo

| Escenario | Plan | Cómputo | Por qué |
| --- | --- | --- | --- |
| Desarrollo y demos, sin grabaciones reales | Free | Nano | Gratis; el plan gratuito topa en 500 MB de base y 1 GB de archivos, y se pausa sin uso |
| **Producción típica:** hasta ~1,000 contactos activos, 1 o 2 campañas al día, grabaciones guardadas a largo plazo | **Pro** | **Micro** (1 GB de RAM) | El mínimo para producción. Pro hace falta para guardar grabaciones (más de 1 GB) |
| Varias campañas grandes el mismo día, muchas personas conectadas al panel o miles de contactos activos | Pro | **Small** (2 GB) o mayor | Más margen de memoria y procesador en los picos |

> **No usar Nano en producción.** En JIVI, con ~1,000 pacientes y 5 campañas
> lanzadas el mismo día, la máquina Nano (0.5 GB) se quedó sin memoria y todo
> el proyecto se volvió lento: el panel se quedaba en blanco. Pasar a Micro
> cuesta prácticamente lo mismo. Ver la lección en
> [`docs/plantilla/lecciones.md`](docs/plantilla/lecciones.md).

En Supabase, la base, el acceso a datos, la sesión y el almacén comparten la
misma máquina. Por eso un pico de carga en uno frena a todos.

### Almacenamiento de grabaciones

Las grabaciones se guardan en **MP3 de 48 kbps: ~0.36 MB por minuto**, 8 veces
menos que el WAV que entrega Retell.

| Referencia (JIVI) | Valor |
| --- | --- |
| Llamadas por mes | ~3,000 |
| Grabaciones por mes | ~0.45 GB en MP3 (eran ~3.5 GB en WAV) |
| A 10 años de retención | ~55 GB |

**Cálculo rápido:** GB por año ≈ minutos grabados al año × 0.36 ÷ 1,000. Si el
cliente debe guardar grabaciones por años (cumplimiento, auditoría), el plan
Pro incluye espacio suficiente para el volumen de JIVI por más de una década;
lo que pase de lo incluido se cobra por GB.

La **base de datos** crece poco: en JIVI ~55 MB al mes (sobre todo el detalle
de cada llamada de Retell). El disco inicial de 2 GB alcanza para unos 3 años.

### Railway

Un solo servicio Node.js con el directorio raíz en `app`. La conversión a
MP3 corre como proceso aparte (ffmpeg) y usa procesador unos segundos por
llamada. Los despliegues pueden configurarse con aprobación manual.

### Costos de referencia (JIVI, noviembre de 2026)

Supabase Pro USD 25 al mes, más ~USD 10 al mes de cómputo Micro (el plan
incluye un crédito de cómputo). El tráfico de salida de JIVI fue de ~13 GB por
ciclo, muy por debajo de lo incluido. Los costos por llamada de Retell y Twilio
están en [`docs/precios.md`](docs/precios.md). **Verificar precios vigentes en
cada servicio.**

---

## 4. Instalación en tu computadora

### Qué necesitas instalado

- [Git](https://git-scm.com/)
- [Node.js](https://nodejs.org/) **20 o superior** (incluye `npm`)
- Un editor, por ejemplo [VS Code](https://code.visualstudio.com/)
- Opcional: [Supabase CLI](https://supabase.com/docs/guides/cli), para desplegar
  la Edge Function desde tu equipo
- Las llaves del proyecto de Supabase y de Retell **del ambiente que vayas a
  usar** (se piden a quien administra cada servicio; nunca se pegan en chats ni
  documentos)

### Pasos

```bash
git clone <url-del-repositorio>
cd <carpeta-del-repositorio>/app
npm install
cp .env.example .env.local      # Windows PowerShell: Copy-Item .env.example .env.local
```

`npm install` descarga también el programa **ffmpeg** (~80 MB) para la
conversión de grabaciones. Si tu red o tu configuración de npm bloquea esa
descarga, la app funciona igual y guarda las grabaciones en WAV; también puedes
indicar un ffmpeg propio con `FFMPEG_PATH`.

Llena `.env.local` (ver [sección 6](#6-variables-de-entorno)) y arranca:

```bash
npm run dev            # http://localhost:3000
```

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Compila para producción |
| `npm run start` | Sirve lo compilado |
| `npm run lint` | Revisión de código |
| `npx tsc --noEmit` | Revisión de tipos |

> **Next.js 16** cambió APIs y convenciones respecto a versiones anteriores.
> Ante la duda, su documentación viene en `app/node_modules/next/dist/docs/`.

### ⚠️ Cuidado: tu equipo puede llamar a personas reales

Si `.env.local` tiene las llaves de un ambiente con datos reales, **tu equipo
se conecta a esa base y a Retell**. Por eso el motor viene **apagado**
(`MOTOR_ACTIVO` vacío):

- No pongas `MOTOR_ACTIVO=1` salvo que quieras que tu equipo marque. Si lo
  necesitas encendido para probar, agrega `MOTOR_SIMULADO=1`: corre todo el
  flujo sin llamar a nadie.
- Si tu equipo y el servidor de producción corren el motor a la vez, los dos
  toman contactos de la misma fila.

---

## 5. Montar un cliente nuevo (producción)

1. **Supabase.** Crea un proyecto en plan **Pro** con cómputo **Micro** o
   mayor ([sección 3](#3-infraestructura-recomendada)) y móntalo con los pasos
   de [Montar Supabase](#montar-supabase), abajo.
2. **Retell.** Importa el agente de `retell/` (o crea los tuyos), pon como
   *webhook* la URL de la función
   (`https://<proyecto>.supabase.co/functions/v1/retell-webhook`) y conecta el
   número de salida.
3. **Twilio.** Número telefónico y troncal SIP hacia Retell. Activa una
   **alerta de saldo bajo**: sin saldo todas las llamadas fallan sin un error
   claro.
4. **Railway.** Crea el servicio desde el repositorio, directorio raíz
   `app`, y carga las variables de la [sección 6](#6-variables-de-entorno).
   Detalles en [`DEPLOY.md`](DEPLOY.md).
5. **Usuarios.** Invita al equipo desde Supabase → Authentication.
6. **Comprobación.** `GET https://<tu-dominio>/api/motor/tick` debe responder
   con `"activo": true` y `"mp3": true`. Haz una llamada de prueba a un número
   del equipo antes de la primera campaña real.

### Montar Supabase

Todo lo de Supabase está en la carpeta [`supabase/`](supabase/): el esquema de
la base y la función que recibe los avisos de Retell.

1. **Base de datos.** *SQL Editor* → pega **todo** [`supabase/esquema.sql`](supabase/esquema.sql)
   → *Run*. Crea las tablas, funciones, disparadores, índices, permisos y los
   buckets `grabaciones` (privado) y `marca` (público). Se puede volver a
   correr sin borrar datos.
2. **Secretos del motor en Vault.** En *SQL Editor* (no en un archivo: llevan
   tu dominio y tu secreto):

   ```sql
   select vault.create_secret('https://<tu-dominio>/api/motor/tick', 'motor_url');
   select vault.create_secret('<el mismo MOTOR_SECRET del .env>', 'motor_secret');
   ```

   Con ellos la base despierta al motor en cuanto termina una llamada. Sin
   ellos todo funciona, pero cada llamada se recoge hasta el siguiente pulso
   (hasta un minuto). Si cambia el dominio o el secreto:
   `select vault.update_secret((select id from vault.secrets where name = 'motor_url'), 'https://<nuevo>/api/motor/tick');`
3. **Función `retell-webhook`.** Despliega [`supabase/functions/retell-webhook`](supabase/functions/retell-webhook/index.ts):
   - con Supabase CLI: `supabase functions deploy retell-webhook --no-verify-jwt`, o
   - en el panel: *Edge Functions* → *Deploy a new function* → nombre
     `retell-webhook` → pega el código → en sus ajustes **apaga "Verify JWT"**.

   Agrega el secreto `RETELL_API_KEY` (*Edge Functions* → *Secrets*).
   La URL y las llaves de Supabase las pone Supabase solo (la función usa la
   secreta nueva de `SUPABASE_SECRET_KEYS`, o la *service_role* si no hay). Va
   sin verificación de JWT porque Retell la llama sin sesión; la función
   valida la firma de Retell. Su dirección es la del *webhook* del agente:
   `https://<proyecto>.supabase.co/functions/v1/retell-webhook`.
4. **Inicio de sesión.** *Authentication* → *URL Configuration*: **Site URL** =
   `https://<tu-dominio>` y agrega `https://<tu-dominio>/**` en **Redirect
   URLs**. En *Emails*, pega las plantillas de [`docs/correos/`](docs/correos/).
5. **Comprobar.** [`supabase/exportar-esquema.sql`](supabase/exportar-esquema.sql)
   (solo lectura) devuelve toda la estructura de la base en una celda, sin
   claves ni direcciones; sirve para compararla con `esquema.sql`.

---

## 6. Variables de entorno

Van en `app/.env.local` (tu equipo) o en el panel de variables de Railway
(producción). **`.env.local` nunca se sube al repositorio.**

| Variable | Obligatoria | Qué es / de dónde sale |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Sí | Supabase → Settings → API (la del proyecto; la usan servidor y navegador) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Sí | Supabase → Settings → API Keys (`sb_publishable_…`, antes *anon*; pública) |
| `SUPABASE_SECRET_KEY` | Sí | Supabase → Settings → API Keys (`sb_secret_…`, antes *service_role*; **secreta**, solo servidor) |
| `RETELL_API_KEY` | Para llamar | Retell → API Keys |
| `RETELL_AGENT_ID` | Para llamar | El agente del flujo de la campaña |
| `RETELL_FROM_NUMBER` | Para llamar | Número de salida en formato E.164 (`+52…`) |
| `MOTOR_ACTIVO` | No | `1` enciende el motor. **Apagado por omisión** |
| `MOTOR_SIMULADO` | No | `1` = el motor corre pero **no llama a nadie** |
| `MOTOR_SECRET` | En producción | Contraseña con la que la base despierta al motor; la misma que se guarda en Vault como `motor_secret` ([Montar Supabase](#montar-supabase)) |
| `MOTOR_MAX_SIMULTANEAS` | No | Llamadas a la vez (el tope de la cuenta de Retell manda) |
| `MOTOR_INTERVALO_SEG` | No | Cada cuántos segundos corre el pulso del motor; 60 por omisión |
| `MOTOR_HORARIO` | No | Ventana para llamar, `HH:MM-HH:MM/d,d,…` (hora de CDMX); sin restricción por omisión |
| `GRABACIONES_BORRADO_SIMULADO` | No | `1` = la retención solo lista lo que borraría. Qué se guarda y los años de retención se configuran en `app/src/config/almacenamiento.ts` |
| `FFMPEG_PATH` | No | Ruta a un ffmpeg propio, si no se usa el que trae `ffmpeg-static` |

Las que empiezan por `NEXT_PUBLIC_` se incrustan al compilar: si cambian, hay
que volver a compilar o desplegar.

---

## 7. Estructura de carpetas

```
.
├── README.md                 este archivo
├── CLAUDE.md                 reglas de trabajo y mapa del repo (lo lee Claude y las personas)
├── DEPLOY.md                 despliegue en Railway
├── app/                 LA APLICACIÓN (Next.js)
│   ├── .env.example          variables de entorno
│   ├── next.config.ts        ffmpeg-static fuera del empaquetado
│   └── src/
│       ├── instrumentation.ts      el "minutero" que enciende el motor al arrancar
│       ├── app/                    pantallas y API (App Router)
│       │   ├── dashboard/  campanas/  pacientes/  datos-incorrectos/
│       │   ├── login/  recuperar/  nueva-contrasena/  cuenta/
│       │   └── api/
│       │       ├── datos/            carga inicial (una vez al abrir)
│       │       ├── cambios/          refresco ligero: solo lo que cambió
│       │       ├── historial/        historial de llamadas de un contacto (al abrir su ficha)
│       │       ├── campanas/         crear, leer, pausar, cancelar; ?transcripcion=1 para Excel
│       │       ├── pacientes/  llamadas-manuales/  datos-incorrectos/
│       │       ├── grabaciones/      enlace firmado a la grabación
│       │       ├── motor/tick/       pulso del motor (lo llama la base)
│       │       └── retell/estado/
│       ├── components/             piezas de interfaz (tablas, ficha, aviso de conexión…)
│       └── lib/                    la lógica
│           ├── motor.ts, motor-db.ts, motor-horario.ts   motor, acceso a datos y horario
│           ├── retell-server.ts, retell-calls.ts, retell-vars.ts   Retell
│           ├── grabaciones.ts, audio-mp3.ts, retencion.ts         grabaciones y retención
│           ├── store.ts                estado del navegador, refresco y tiempos límite
│           ├── supabase-server.ts      cliente de la base con tiempo límite
│           ├── xlsx-read.ts, export-excel.ts, validar-pacientes.ts   Excel
│           └── auth.ts, sesion*.ts, api.ts           sesión y llamadas a la API
├── supabase/
│   ├── esquema.sql           toda la base (tablas, funciones, permisos, buckets)
│   ├── exportar-esquema.sql  consulta de solo lectura para ver qué tiene una base
│   └── functions/retell-webhook/   Edge Function que recibe los avisos de Retell
├── retell/                   agente de voz exportado de Retell
└── docs/
    ├── arquitectura.md       cómo funciona todo (leer primero)
    ├── pruebas.md            qué se ha probado y cómo probar un cliente nuevo
    ├── precios.md            costos de referencia
    ├── retell-numero-outbound.md   el número de salida y su troncal
    ├── plantilla/            estandarización, decisiones, lecciones y plan de la fase 2
    └── correos/              plantillas de los correos de acceso
```

---

## 8. Optimizaciones de rendimiento y confiabilidad

Hechas en JIVI en noviembre de 2026, después de que el panel se quedara en
blanco con volumen real. Cada una resuelve un problema medido; el detalle está
en [`docs/arquitectura.md`](docs/arquitectura.md) y las lecciones en
[`docs/plantilla/lecciones.md`](docs/plantilla/lecciones.md).

### Qué se pide a la base y cuándo

| Optimización | Antes | Ahora |
| --- | --- | --- |
| **Carga inicial una sola vez** (`/api/datos`) | Toda la información se volvía a pedir cada 3 a 8 s | Se pide al abrir la app |
| **Refresco por cambios** (`/api/cambios`) | Cada refresco: ~6 MB, creciendo con cada campaña | Solo los contactos que cambiaron desde la última vez: **~15 KB**, no crece con el volumen |
| **Historial bajo demanda** (`/api/historial`) | Se cargaban las últimas 2,000 llamadas de todos; pasando de 2,000, las fichas dejaban de mostrar las viejas | La ficha pide el historial **de su contacto al abrirse**, completo y sin tope |
| **Transcripciones fuera de las listas** | Viajaban en cada refresco aunque nadie las viera | Solo al abrir la ficha o al descargar el Excel |
| **Columnas explícitas** | `select *` del detalle de Retell: ~41 MB por carga | Solo las columnas que se usan: ~2 MB |

### Límites de la base

- **Lectura por páginas** (`todasLasFilas` en `lib/motor-db.ts`): Supabase
  entrega como máximo 1,000 filas por consulta y cortaba sin avisar (una campaña
  mostraba 10 de 59 contactos). Toda lista que puede crecer se lee por páginas.
- **Listas de IDs en tandas de 100**: una lista larga en la dirección de la
  consulta hacía que Supabase la rechazara.
- **Índices** (en `supabase/esquema.sql`) para la cola, el refresco y el historial.

### Que la pantalla no se quede en blanco

- **Refrescos sin encimarse:** nunca hay dos a la vez, y con la pestaña oculta
  no se refresca.
- **Tiempo límite:** 20 s por consulta en el servidor (sin reintentos
  automáticos que lo alarguen) y 25 s en el navegador.
- **Errores visibles:** si la base falla, aparece un aviso arriba de todas las
  pantallas ("La base de datos no responde"), reintenta solo cada 15 s y la
  pantalla conserva lo último que tenía. Antes se quedaba en gris o decía "no
  hay campañas".

### Grabaciones y resultados

- **MP3 de 48 kbps** (`lib/audio-mp3.ts`): 8 veces menos espacio. ffmpeg corre
  como proceso aparte para no congelar el panel ni el motor, y cada MP3 se
  **verifica** (misma duración que el original y con sonido). Si algo falla se
  guarda el WAV: nunca se pierde una grabación.
- **Copia sin rezagos:** la copia revisa toda la ventana de 90 días cada
  10 minutos y copia de la más vieja a la más nueva.
- **El webhook no borra datos:** solo escribe los campos que traen valor; antes
  el aviso de "colgó" borraba el análisis en ~1 de cada 4 llamadas largas.

### El motor

- La base **despierta al motor** al colgar cada llamada (`pg_net`), así que la
  siguiente sale en 3 a 5 s; el pulso de cada minuto es el respaldo.
- El **tope de llamadas simultáneas** se aplica dentro de la base, así que
  funciona aunque haya dos servidores a la vez durante un despliegue.

---

## 9. Despliegue y documentación

Cada `push` a la rama principal lo detecta Railway, que construye `app/`
y lo despliega. Configuración y mudanza de cuenta: [`DEPLOY.md`](DEPLOY.md).
**Antes de desplegar, revisa que no haya campañas en curso:** el despliegue
reinicia el servidor.

| Documento | Para qué |
| --- | --- |
| [`docs/arquitectura.md`](docs/arquitectura.md) | Cómo funciona todo; cada cambio funcional se documenta aquí |
| [`supabase/esquema.sql`](supabase/esquema.sql) | La base completa, comentada |
| [`docs/plantilla/estandarizacion.md`](docs/plantilla/estandarizacion.md) | Qué falta para volverlo producto y en qué va cada pieza |
| [`docs/plantilla/decisiones.md`](docs/plantilla/decisiones.md) | Qué se decidió y por qué |
| [`docs/plantilla/lecciones.md`](docs/plantilla/lecciones.md) | Errores que ya costaron y cómo evitarlos |
| [`docs/precios.md`](docs/precios.md) | Costos de referencia |
