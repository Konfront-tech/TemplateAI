# Pruebas: qué se ha probado y cómo probar un cliente nuevo

Resumen de las pruebas que se hicieron sobre el sistema en su primer cliente
(JIVI, octubre y noviembre de 2026) y de cómo repetirlas. Los reportes
completos eran de ese cliente y no se conservan en la plantilla; lo que
importa de ellos está aquí.

## 1. Cómo se prueba (los métodos)

| Método | Qué es | Sirve para |
| --- | --- | --- |
| **Reproducir llamadas reales sin llamar** | Se toman transcripciones y análisis de llamadas ya hechas (descargadas de Retell) y se pasan por la función que clasifica | Probar un cambio en las reglas de clasificación contra casos reales, sin costo |
| **Conversar con el guion por chat** | Un agente de **texto** en Retell con una copia exacta del guion de voz; se escribe la conversación frase por frase y se revisa a qué nodo salta y qué marca el análisis | Probar el guion y el análisis post-llamada (por ejemplo, decenas de variantes de un mismo caso) sin marcar a nadie. La copia no se sincroniza sola: volver a copiarla antes de cada prueba |
| **Simular el motor completo** | El código real del motor con la base en memoria, un Retell falso que nunca marca y un reloj simulado; después de cada minuto simulado se revisan reglas que nunca se deben romper | Pausar, reanudar, cancelar, reintentos y fallas de la base, recorriendo días en segundos |
| **Laboratorio de concurrencia** | Postgres real + PostgREST (lo mismo que usa Supabase) + la app real compilada + Retell falso, con 1 a 3 servidores a la vez | Varios servidores (como en un despliegue) y varios usuarios actuando sobre lo mismo |
| **Probar el esquema** | `supabase/esquema.sql` cargado en PGlite con Vault, `pg_net` y Storage simulados | Que la base se monte completa y que la cola, los avisos y los permisos funcionen |
| **Sesión con personas** | Una campaña real a teléfonos del equipo, cada persona con un caso asignado (qué debe decir) | La voz, la conversación real, la telefonía y la concurrencia en producción |

**Reglas que el simulador revisa en cada minuto:** ninguna llamada sale de una
campaña pausada o cancelada; nunca se pasa del tope de simultáneas; un
contacto cancelado no recibe otra llamada; lo ya terminado no cambia; una
campaña cancelada no regresa; nunca hay dos llamadas encimadas al mismo
contacto; el intento avanza de uno en uno y no pasa del máximo; las métricas no
cuentan a los cancelados; al final nadie queda abierto. Para comprobar que
las pruebas detectan errores, se corrieron contra versiones con el error a
propósito y lo atraparon.

## 2. Qué se ha probado y qué resultó

| Área | Cómo | Resultado |
| --- | --- | --- |
| Clasificación de llamadas | Transcripciones reales por el clasificador; conversaciones por chat convertidas a transcripción | Coincide con lo esperado tras las correcciones |
| Detección de temas de salud (escalamiento) | Decenas de conversaciones por chat: el tema dicho en distintos momentos, de pasada, de un familiar o en pasado | Todas detectadas; los falsos positivos ("no me duele nada", "llegó golpeado el empaque") se corrigieron en la descripción del análisis |
| Pausar, reanudar y cancelar | Simulador: 40 escenarios fijos y 1,600 corridas aleatorias (~315,000 contactos simulados) | 10 errores encontrados y corregidos; la versión final pasa todo |
| La cola en Postgres | 20 conexiones a la vez pidiendo turnos (1,800 turnos); 12 trabajadores vaciando la fila | Ningún contacto entregado dos veces ni perdido; respeta el orden (reintentos primero, campaña más antigua) |
| Tope de simultáneas con varios servidores | 1, 2, 3 y 10 motores pidiendo turnos a la vez | Antes del arreglo se pasaba (hasta 15 con tope 5); con la función con candado (`tomar_pendientes_con_tope`), nunca |
| Lanzar campañas grandes | 40 lanzamientos de 700 contactos con el motor despertando muy seguido | Antes, la mitad quedaba "completada" sin llamar; con la campaña que nace en borrador, ninguna |
| Dos usuarios a la vez | Pausar/reanudar/cancelar la misma campaña; notas, llamadas manuales y correcciones sobre el mismo contacto | Solo una acción gana y queda anotada; no se pierde ninguna nota; corregir a quien está en llamada se rechaza |
| Llamada anotada dos veces | Dos servidores cerrando las mismas 180 llamadas | Con el índice único, 180 anotaciones (antes, 360) |
| Sesión real de 56 contactos | Campaña de Entrega a teléfonos del equipo, 13 casos, tope de 20 | 193 intentos y 45 conversaciones; se llegó a 20 simultáneas sin pasarse, sin empalmes ni atorados; reintentos con la separación diseñada; 95 % de acierto en quienes siguieron su caso; voz 4.6/5 y rapidez 4.4/5; datos leídos por el agente 28/28 |
| Validación del archivo | Filas completas e incompletas contra la validación | Bloquea lo que falta o es inválido ("NA", caracteres raros) |
| Nombres en voz | Nombres con acentos, ñ, guiones, apóstrofes y mayúsculas contra `nombreHablado()` | Correcto |
| Métricas | Campañas sintéticas | Las categorías suman el total |
| Grabaciones en MP3 | Cada conversión verificada por duración y volumen | Si una falla, se guarda el WAV |
| Esquema único | `supabase/esquema.sql` en PGlite: 17 pruebas (cola, tope, avisos con y sin Vault, conservar el análisis, permisos, buckets) | Las 17 pasan |

**Errores que las pruebas encontraron (más de 20, todos corregidos):** un
error de la base con un solo contacto detenía todo el motor; llamadas que
salían segundos después de pausar; el tope de simultáneas no se respetaba con
dos servidores; campañas grandes que quedaban "completadas" sin llamar;
corregir el estatus de quien estaba en llamada perdía su resultado; la misma
llamada anotada dos veces; el historial mostraba el resultado actual del
contacto en cada llamada; reglas de clasificación que confundían "me falta un
documento" con una llamada cortada. El detalle de cada arreglo está en el
código y en `arquitectura.md`.

## 3. Lo que todavía no se ha probado

- **La plantilla en un Supabase nuevo** con llamadas reales (etapa 7 de la
  fase 2).
- **Carga sostenida:** el tope de 20 se alcanzó unos 2 minutos; falta una
  campaña de 80 a 100 contactos que mantenga 20 activas más tiempo.
- **Cuánto tiempo deja Railway dos servidores vivos** al desplegar.
- **Volumen real** (cientos o miles de contactos por campaña) y el tiempo de
  guardado de campañas de más de 700 contactos.
- **Transferencia a una persona** y **llamadas entrantes:** no existen todavía.
- **Respuestas del agente a frases fuera del guion** ("no pedí nada", "¿eres
  una persona?"): dependen del guion de cada cliente y se prueban por chat.

## 4. Cómo probar un cliente nuevo

**Antes de empezar:**

- Solo teléfonos del equipo; ninguna campaña de prueba lleva contactos reales.
- `GET https://<dominio-de-la-app>/api/motor/tick` debe decir
  `"simulado": false` y `"activo": true`.
- El panel de Retell abierto (historial de llamadas), para comparar.
- Saldo en el proveedor de telefonía y alerta de saldo bajo.
- Para seguir las llamadas una por una: `MOTOR_MAX_SIMULTANEAS=1` sin campañas
  activas, y regresarlo al terminar.

**Sin llamadas:**

1. Acceso: entrar, contraseña incorrecta, recuperar contraseña, cerrar sesión.
2. Base de contactos: carga masiva, carga repetida (nada se duplica), alta con
   un ID existente (se rechaza).
3. Crear campaña con un archivo de prueba con errores a propósito (teléfono
   inválido, dato faltante): no deja lanzar hasta corregirlos.
4. El guion por chat con el agente de texto: un caso por cada resultado
   posible y por cada campo del análisis post-llamada.

**Con llamadas (pocas y cortas):**

5. Un caso por cada resultado posible del flujo (por ejemplo confirmada, no
   confirmada con cada motivo, requiere humano, número equivocado, buzón, no
   contesta, colgó a la mitad) y comparar el estatus del panel con lo que se
   dijo.
6. Reintentos y rotación de teléfonos: un contacto con dos teléfonos que no
   contesta el primero.
7. Pausar, reanudar y cancelar una campaña con llamadas en curso.
8. La ficha del contacto: historial, grabación, transcripción y notas.
9. Excel de la campaña y métricas.

**Qué anotar cuando algo no coincide:** el paso, qué se dijo, qué se
esperaba, qué pasó, dónde se ve (campaña y contacto), la hora y el `call_id`
de Retell, y una captura.

**Con personas (antes de lanzar con volumen):** una sesión como la de 56
contactos: un caso asignado por persona, identificado por el nombre que dice
el agente, con el tope de simultáneas que se usará en producción.
