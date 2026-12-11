# Lecciones

Lo que aprendimos operando JIVI y le va a pasar a cualquier cliente. Cada
lección dice el **síntoma** (cómo se nota), la **causa** y **qué hacer**.
Cuando se aprenda algo nuevo, se agrega aquí.

---

## Retell (agente de voz)

### Las llamadas usan la versión más reciente del agente, no la publicada
- **Síntoma:** un cambio "en borrador" ya sale en llamadas reales.
- **Causa:** al crear la llamada con `override_agent_id`, Retell usa la última
  versión guardada aunque no esté publicada.
- **Qué hacer:** tratar cualquier cambio guardado en Retell como producción.
  Para el producto: fijar `override_agent_version` a la versión publicada.

### Toda variable dinámica se envía siempre
- **Síntoma:** el agente dice cantidades o fechas inventadas.
- **Causa:** si una variable no llega, Retell deja el `{{marcador}}` sin
  resolver y el modelo inventa el valor.
- **Qué hacer:** enviar todas las variables que el guion usa, con un valor por
  defecto ("0", vacío) cuando el archivo no la trae.

### Las frases que la app reconoce van en nodos de texto fijo
- **Síntoma:** una cita confirmada aparece como no confirmada.
- **Causa:** la app detecta ciertos pasos por la frase que dijo el agente
  ("queda confirmada", "un asesor se volverá a comunicar"). Si el nodo es tipo
  `prompt`, el modelo parafrasea y la frase no coincide.
- **Qué hacer:** esos nodos van como `static_text`.

### Los nodos globales por LLM dan falsos positivos
- **Síntoma:** en pruebas, "no conozco al doctor" se clasificó como número
  equivocado.
- **Causa:** una condición global evaluada por el modelo en cada turno es
  demasiado sensible.
- **Qué hacer:** para clasificaciones como número equivocado o "no reconoce",
  usar el análisis post-llamada (`post_call_analysis_data`) con descripciones
  muy explícitas de qué cuenta y qué no, y que la app combine esa bandera con
  el avance real de la llamada.

### El número saliente también recibe llamadas
- **Síntoma:** un contacto devuelve la llamada y el agente contesta sin datos.
- **Causa:** el número tiene asignado un agente de salida también para
  llamadas entrantes.
- **Qué hacer:** definir un agente de entrada propio (o ninguno) al dar de alta
  el número.

### No prometer en el guion lo que el flujo no hace
- **Síntoma:** el nodo de situación de salud dice que notificará o transferirá
  y la llamada solo termina.
- **Qué hacer:** que el texto describa exactamente lo que pasa después.

### Duración máxima y costo
- La duración máxima de llamada se puede quedar alta por accidente (en JIVI
  llegó a 20 min). El peor caso por llamada escala con ese tope: revisarlo en
  cada agente al dar de alta un cliente.
- El modelo del agente cambia el costo (además del minuto, Retell cobra un
  cargo fijo por llamada conectada que varía por modelo). Fijar el modelo de
  forma explícita, no dejar el que trae Retell por defecto.

### Los agentes de voz no aceptan chat
- Para probar un guion por texto hay que copiarlo a un agente de chat. La
  copia **no se sincroniza sola**: volver a copiar antes de cada prueba.

---

## Webhook y análisis

### El análisis de la llamada se pierde (~1 de cada 4 llamadas largas)
- **Síntoma:** llamadas terminadas sin evento adverso, sin respuestas de
  encuesta ni resumen.
- **Causa:** Retell manda `call_ended` y `call_analyzed` con ~2 s de diferencia.
  El webhook reescribe la fila completa con cada aviso; si `call_ended` llega
  al último, deja en blanco el análisis. Además, el motor despierta con
  `call_ended`, antes de que exista el análisis.
- **Qué hacer:** en la función, no escribir campos que vengan vacíos. Como
  respaldo, la app pide el análisis a Retell (`get-call`) si falta, esperando
  hasta unos minutos. JIVI lo resolvió con un trigger en la base y el respaldo
  en la app; la plantilla debe arreglarlo en la función.

### Un "Sí" de dos letras también es conversación
- **Síntoma:** quien contestaba solo "Sí" a todas las preguntas quedaba como
  "nadie habló" y se le volvía a llamar, aunque el agente ya hubiera dicho
  "queda confirmada". Lo mismo con un "No" seco.
- **Causa:** para saber si hubo conversación, la regla exigía un turno de la
  persona de más de 2 caracteres (para ignorar ruidos como "ah").
- **Qué hacer:** contar como conversación también un sí/no reconocido y la
  frase de cierre (`lib/flujos/entrega.ts`). Al escribir reglas por
  longitud, probar con respuestas de una sola palabra. Encontrado al comparar
  la clasificación nueva contra la de JIVI; JIVI tiene el mismo error.

---

### Una sola llave de webhook por workspace de Retell

Retell firma **todos** los avisos de un workspace con una sola llave, la que
tiene la etiqueta *Webhook* en *Settings → API Keys*. Si se marca otra ("Set as
webhook key"), cada función que verifica con la anterior empieza a rechazar
los avisos (401) y las llamadas se quedan sin resultado. La dirección del
webhook sí puede ser distinta por agente (`webhook_url` del agente).

**Regla:** cada cliente (y la demo) en **su propio workspace** de Retell, con
su llave de webhook. Nunca cambiar la llave de webhook de un workspace que ya
está en producción.

## Telefonía

### Todas las llamadas en `user_declined` con 0 ms
- **Síntoma:** todas las llamadas quedan `not_connected` / `user_declined` con
  `duration_ms = 0`, sin importar el número destino.
- **Causa:** no es la app. La llamada se creó bien en Retell y murió al
  entregarse al troncal SIP. En JIVI fue saldo agotado en Twilio.
- **Qué hacer:** revisar el saldo y los errores del proveedor de telefonía
  (Twilio → Monitor → Logs → Errors). Para aislar, lanzar una llamada con un
  número que no pase por ese troncal.

### Cómo leer las horas de las llamadas
- En llamadas `not_connected`, Retell pone inicio = fin (el momento en que se
  rindió), no la hora en que se marcó.
- Las fechas "hoy" calculadas en UTC cortan a las 18:00 en Ciudad de México.

---

## Archivos de entrada

- **La librería `read-excel-file` devolvía 0 filas con Excel reales.** La app
  lee y escribe `.xlsx` con código propio (`lib/xlsx-read.ts`,
  `lib/export-excel.ts`).
- **Los CSV de sistemas de logística suelen venir en Windows-1252**, con
  títulos encima del encabezado y columnas nombradas por el producto
  ("Damoctocog alfa pegol 500 UI") en vez de "frascos". El lector detecta la
  fila de encabezados y el separador.
- **Validar antes de lanzar:** teléfono de 10 dígitos, "NA", vacíos y
  caracteres raros. Un dato inválido que el guion necesita es conflicto; uno
  que no necesita solo se avisa.

---

## App, despliegue y seguridad

- **Un solo proceso** hace pantallas, API y motor. Durante un despliegue hay
  dos procesos unos minutos: el motor debe tolerarlo (ver
  `docs/arquitectura.md`, parte 4).
- **Rutas `/api`:** toda ruta nueva empieza verificando la sesión; desde el
  navegador se llama con `fetchApi()`, no con `fetch` directo (daría 401).
- **Variables `NEXT_PUBLIC_*` se leen al compilar.** Si faltan en el build, la
  autenticación queda apagada aunque estén en el servidor.
- **La seguridad falla cerrada.** El primer despliegue de la demo (sin
  variables de Supabase todavía) abrió el panel completo sin pedir sesión, en
  un dominio público. Sin base no había datos, pero con la llave service_role
  puesta y las públicas olvidadas, la API habría entregado todo. Desde
  entonces, en producción, sin configuración de acceso la app se niega (503),
  no se abre. Cualquier "si falta X, se apaga la revisión" debe negar en
  producción.
- **Railway despliega la rama por omisión (`main`).** Para la demo hay que
  elegir la rama `demo` en *Settings → Source*; si no, sale la plantilla.
- **En local no hay `MOTOR_SECRET`:** un POST al pulso del motor corre contra
  la base real.
- **Desplegar antes de probar.** Quien prueba en producción no distingue local
  de desplegado: si va a probar, primero se despliega y se dice explícitamente
  "ya está en producción". En Railway un despliegue puede requerir aprobación
  manual; un `in_progress` largo suele ser eso.
- **Un SQL donde "se pega el secreto" acaba guardado en git con el secreto.**
  Pasó con `supabase-aviso-motor.sql`: el `MOTOR_SECRET` real y el dominio
  quedaron en el primer commit de la plantilla. En el repo el archivo va
  siempre con los marcadores (`PON_AQUI_TU_MOTOR_SECRET`, `TU-DOMINIO`); el
  valor real se pega solo en el editor de Supabase al correrlo. Antes de un
  commit, revisar que no haya un cambio sin guardar en ese archivo. (En la
  plantilla ya no existe ese archivo: el secreto va en Vault.)
- **Lo que se crea a mano en Supabase no se puede reconstruir.** En JIVI la
  tabla `retell_calls` se creó desde el panel y ningún SQL del repo la tenía:
  una base nueva no se podía montar con el repo, y 16 migraciones sueltas no
  decían cómo quedó de verdad la base. Todo cambio va a `supabase/esquema.sql`;
  para ver qué tiene una base real, `supabase/exportar-esquema.sql` (solo
  lectura) y comparar.

## Reportes y pantallas

### Toda cifra de un reporte debe cuadrar con el total
- **Síntoma:** el cliente suma las tarjetas y no le da el total ("200
  pacientes, 150 contestaron y 40 sin respuesta: me faltan 10").
- **Causa:** las tarjetas mezclaban grupos que se excluyen con subconjuntos, y
  faltaba un grupo (contestaron el teléfono pero no hicieron la encuesta).
  Además una tarjeta y la vista del mismo nombre ("Datos incorrectos") usaban
  criterios distintos (3 contra 1).
- **Qué hacer:** las tarjetas de arriba son una partición del total (cada
  paciente en un solo grupo) y se dice qué queda fuera ("en proceso"). Lo que
  es sobre otro universo lo dice con todas sus letras ("150 de 200 que
  contestaron"). Tarjeta y vista comparten la misma función. Verificar con
  datos reales que sume antes de entregar.

### Buscar por nombre no filtraba a nadie
- **Síntoma:** se escribe un nombre en el buscador y la tabla no cambia.
- **Causa:** también se comparaban los dígitos de la búsqueda contra el
  teléfono; un nombre no tiene dígitos y `telefono.includes("")` es verdadero
  para cualquier teléfono.
- **Qué hacer:** comparar teléfono solo si la búsqueda trae 4 dígitos o más, y
  normalizar acentos (`sinAcentos`).

## Rendimiento y límites de la base

### La pantalla se queda en blanco con volumen real
- **Síntoma:** el panel se queda en tarjetas grises; todos los servicios de
  Supabase (sesión, datos, almacén) van lentos a la vez, pero en la base no hay
  consultas atoradas. Reiniciar el proyecto lo arregla un rato.
- **Causa:** la app volvía a pedir todo cada 3 a 8 s (incluido el detalle
  completo de 2,000 llamadas: ~41 MB) en cada pestaña abierta, las cargas se
  encimaban, y la máquina era Nano (0.5 GB). Se agotó la memoria.
- **Qué hacer:** refresco por cambios, detalle bajo demanda, nunca `select *`
  de tablas con JSON grande en listas, refrescos sin encimarse y cómputo Micro
  o mayor. Si vuelve a pasar: revisar en Supabase la memoria y el CPU, no solo
  el disco.

### Supabase corta en 1,000 filas sin avisar
- **Síntoma:** una campaña muestra menos contactos de los que tiene (10 de 59),
  o la ficha deja de mostrar llamadas viejas.
- **Causa:** la API de Supabase entrega como máximo 1,000 filas por consulta,
  aunque se pida más con `limit`.
- **Qué hacer:** toda lista que puede crecer se lee con `todasLasFilas()`
  (páginas de 1,000, orden único). Los conteos para reportes también.

### Los reintentos automáticos alargan los tiempos límite
- **Síntoma:** una consulta con tope de 20 s tarda ~67 s en fallar.
- **Causa:** `supabase-js` reintenta 3 veces los errores de red, y el corte por
  tiempo (`TimeoutError`) contaba como error de red.
- **Qué hacer:** presentar el corte como cancelación (`AbortError`), que la
  librería no reintenta (`lib/supabase-server.ts`).

### Una falla escondida es peor que un error
- **Síntoma:** con la base caída, la pantalla dice "no hay campañas".
- **Causa:** las lecturas ignoraban el error y devolvían una lista vacía.
- **Qué hacer:** las lecturas truenan; la pantalla muestra el aviso de conexión
  y conserva lo último que tenía.

### Un respaldo "de prueba" no debe activarse solo
- **Síntoma:** sin el agente de Entrega configurado, una campaña de Calidad
  terminaba con todos "confirmada" y nadie había recibido una llamada.
- **Causa:** el modo simulado se prendía con `MOTOR_SIMULADO=1` **o** cuando
  faltaba la config de Retell, y la config exigía el agente de Entrega. En
  JIVI nunca se notó porque los tres agentes estaban puestos.
- **Qué hacer:** el modo de prueba solo se prende a propósito. Si falta
  configuración, no se hace nada y se avisa (`lib/motor.ts`).

## Grabaciones

- Pesan ~2.9 MB por minuto. El plan gratuito de Supabase topa en 50 MB por
  archivo y 1 GB en total: con volumen real hace falta plan de pago.
- Que el archivo exista en Storage es la marca de "copiado"; no hace falta
  columna extra.

### Convertir a MP3: verificar cada archivo
- **Síntoma:** un MP3 "correcto" que no suena.
- **Causa:** `lamejs` a 32 kbps con audio de 24,000 Hz cambiaba la frecuencia y
  entregaba silencio sin error.
- **Qué hacer:** ffmpeg a 48 kbps y verificar duración y volumen de cada MP3; si
  falla, guardar el WAV. Antes de borrar originales, convertir todo y comprobar
  que cada WAV tenga su MP3 con un tamaño coherente (~1/8).

### Conversiones o descargas masivas
- **Síntoma:** cientos de archivos marcados como fallidos de golpe.
- **Causa:** un corte de red y un script que sigue sin pausa.
- **Qué hacer:** reintentos con espera, pausa si fallan varios seguidos,
  reanudable (saltar lo ya hecho) y sin borrar nada en la misma pasada.

## Pruebas

- El motor se puede probar sin llamar a nadie: correrlo en local con la base,
  Retell y el reloj simulados (`module.registerHooks` reemplaza
  `supabase-server`, `retell-server` y `retell-calls`).
- Para pruebas con personas, preparar un guion por persona según la historia
  del contacto, e identificar cada caso por el nombre que dice el agente.
