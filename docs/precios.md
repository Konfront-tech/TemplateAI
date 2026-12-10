# Precios de JIVI

> Última actualización: **27 de octubre de 2026**.
> Todo en **dólares (USD), sin IVA** (el IVA en México es 16 %). Para pesos,
> multiplica por el tipo de cambio del día.

Este documento junta **todos los precios** que paga JIVI, para armar una
calculadora en Excel que estime el costo de una campaña según el número de
pacientes. Está en tres partes: **precios unitarios** (secciones 1 a 3),
**parámetros de comportamiento** medidos en las campañas reales (sección 4) y
**la fórmula** (sección 5).

**Qué tan firme es cada número** (columna "Fuente"):

- **Real**: sacado de lo que cobró el proveedor (factura, registro de llamadas
  de Twilio, `call_cost` de Retell).
- **Público**: de la página de precios del proveedor, no de una factura.
- **Por confirmar**: hay que mirarlo en tu cuenta.

---

## 1. Costo variable: lo que se paga por llamada

Solo se paga cuando alguien o un buzón **contesta**. Un intento en que nadie
contesta, está ocupado o falla cuesta **$0** en Retell y en Twilio.

### 1.1 Retell (agente, voz y modelo)

Cobra **por segundo**. Agentes de Entrega y Calidad (GPT-4.1).

| Concepto | Precio | Unidad | Fuente |
| --- | --- | --- | --- |
| Infraestructura de voz | 0.055 | USD por minuto | Real |
| Voz (`retell-Alejandro`) | 0.015 | USD por minuto | Real |
| Modelo de lenguaje GPT-4.1 | 0.045 | USD por minuto | Real |
| **Total por minuto** | **0.115** | USD por minuto | Real |
| Cargo fijo por llamada contestada (incluye buzón) | **0.015** | USD por llamada | Real |
| Telefonía de Retell | 0 | usamos el troncal propio de Twilio | Real |

Verificación: una llamada de 3 s cobra 0.0208 = 0.015 + 3 s × 0.115 / 60.

Agente de Vida (modelo GPT-5.6 Terra, **aún sin campañas reales**): $0.134 por
minuto en total y $0.0208 de cargo fijo (Público, de pruebas del 2 de octubre).

### 1.2 Twilio (troncal SIP)

| Concepto | Precio | Unidad | Fuente |
| --- | --- | --- | --- |
| Llamada saliente (a cualquier teléfono) | **0.012** | USD por minuto | Real |
| Llamada entrante (alguien devuelve la llamada) | 0.006 | USD por minuto | Real |

Reglas de cobro, confirmadas con el registro de llamadas de Twilio (2,460
llamadas, sin una sola excepción):

1. **Se redondea hacia arriba al minuto**: 4 s = 1 min, 60 s = 1 min, 62 s = 2
   min, 128 s = 3 min.
2. **Solo se cobran las llamadas contestadas.** Un buzón de 3 s paga 1 minuto.
3. La tarifa de celular de la página pública ($0.0433) **no se aplicó nunca**.

---

## 2. Costos fijos mensuales

Se pagan aunque no haya campañas.

| Servicio | Plan | USD al mes | Fuente | Nota |
| --- | --- | --- | --- | --- |
| Twilio: número +52 55 8897 3926 | Local | 6.25 | Real | El único de JIVI (la cuenta tiene otro número que se usa en otro proyecto y no se cuenta aquí) |
| Supabase | Pro | 25.00 | Público | Base de datos (8 GB), login y **100 GB de almacenamiento de grabaciones incluidos** (ver sección 3). Por confirmar que ya está contratado |
| Railway | Hobby | 5.00 mínimo | Público | Servidor. El uso real suele ser $5 a $10; por confirmar en el panel |
| Dominio propio | .com.mx | ≈ 1.00 | Por confirmar | $180 a $285 MXN al año, prorrateado |
| Resend (correo) | Gratuito | 0 | Público | Hasta 3,000 correos al mes |
| Retell (plataforma) | Pago por uso | 0 | Real | Incluye 20 llamadas simultáneas |
| GitHub | Gratuito | 0 | Real | |

**Total fijo: ≈ $37.25 al mes** (6.25 + 25 + 5 + 1).

---

## 3. Costos que solo aparecen si crece el uso

| Concepto | Cuándo aplica | Precio | Fuente |
| --- | --- | --- | --- |
| Líneas simultáneas de Retell | Se pasa de 20 llamadas al mismo tiempo | 8 USD al mes por línea adicional | Público |
| Almacenamiento de grabaciones (Supabase) | Más de 100 GB (ver 3.1) | 0.0213 USD por GB al mes | Público |
| Correo (Resend Pro) | Más de 3,000 correos al mes | 20 USD al mes | Público |
| Twilio: más llamadas por segundo | **No contratado y no hace falta** | 60 USD al mes por 5 | Público |
| Servidor (Railway) | Más CPU o memoria | $10 por GB de RAM y $20 por vCPU al mes | Público |
| Respaldo a un minuto exacto (Supabase) | Opcional | 100 USD al mes | Público |

### 3.1 Almacenamiento de grabaciones en Supabase

Cada grabación se copia a un almacén propio de Supabase. El plan Pro **incluye
100 GB**; lo que pase de eso cuesta **$0.0213 por GB al mes**. Se paga cada mes
por **todo lo acumulado**, no solo por lo nuevo.

| Dato | Valor | Fuente |
| --- | --- | --- |
| Peso de una grabación | 2.9 MB por minuto | Medido |
| Conversación promedio (96 s) | ≈ 4.6 MB | Calculado |
| Buzón de voz (3 s) | ≈ 0.15 MB | Calculado |
| **Por paciente** (1.03 conversaciones + 0.73 buzones) | **≈ 4.9 MB = 0.0049 GB** | Calculado |
| Transcripciones y datos de la base | casi cero (caben en los 8 GB) | |
| Gratis incluido | 100 GB ≈ **20,000 pacientes** | |
| Precio por GB adicional | 0.0213 USD al mes | Público |

Fórmula para Excel:

```
GB acumulados          = pacientes acumulados × 0.0049
Costo mensual de almacenamiento = MAX(0, GB acumulados − 100) × 0.0213
```

| Pacientes acumulados | GB | Costo extra al mes |
| --- | --- | --- |
| 5,000 | 24.5 | $0 |
| 20,000 | 98 | $0 |
| 50,000 | 245 | $3.08 |
| 100,000 | 489 | $8.29 |
| 200,000 | 978 | $18.70 |

Conservar a un paciente por **10 años** sobre el límite gratis cuesta
**$0.0125** en total (0.0049 GB × $0.0213 × 120 meses). Hoy, con 266 pacientes
(≈ 1.3 GB), el almacenamiento es **$0 adicional**.

---

## 4. Parámetros de comportamiento (medidos en campañas reales)

Salen de las dos primeras campañas de **Entrega** (La Raza y MTY, 22 de octubre
de 2026): **266 pacientes**, **969 intentos**, **201 entregas confirmadas**.
Cada paciente tenía hasta 3 teléfonos y hasta 9 intentos.

Son lo único que **cambia con cada campaña**: en Excel van como celdas que se
pueden editar.

| Parámetro | Valor medido | Cómo se calcula |
| --- | --- | --- |
| Intentos por paciente | 3.64 | 969 ÷ 266 |
| Conversaciones por paciente | 1.03 | 274 ÷ 266 |
| Buzones de voz por paciente | 0.73 | 194 ÷ 266 |
| Duración promedio de una conversación | 96 s | 26,318 s ÷ 274 |
| Duración promedio de un buzón | 3 s | |
| Minutos de Twilio por conversación (con redondeo) | 2.06 | 564 min ÷ 274 |
| Minutos de Twilio por buzón | 1 | siempre se redondea a 1 |
| Intentos sin contestar | 52 % | 501 de 969; cuestan $0 |
| Pacientes con entrega confirmada | 76 % | 201 ÷ 266 |

Por campaña, para ver la variación:

| | La Raza | MTY |
| --- | --- | --- |
| Pacientes | 165 | 101 |
| Intentos por paciente | 3.73 | 3.50 |
| Duración promedio de conversación | 99 s | 90 s |
| Confirmaron | 77 % | 73 % |

Los datos de **Vida y Calidad todavía no existen**: usar los mismos
parámetros solo como referencia hasta tener campañas reales de esos guiones.

---

## 5. Cómo se calcula el costo de una campaña

### 5.1 Costo de cada evento

| Evento | Retell | Twilio | **Total** |
| --- | --- | --- | --- |
| **Conversación** de 96 s | 0.015 + 96 ÷ 60 × 0.115 = **0.199** | 2.06 min × 0.012 = **0.025** | **0.225** |
| **Buzón** de 3 s | 0.015 + 3 ÷ 60 × 0.115 = **0.021** | 1 min × 0.012 = **0.012** | **0.034** |
| Intento sin contestar | 0 | 0 | **0** |

Comprobación contra lo cobrado de verdad: por conversación Retell cobró $0.200
y Twilio $0.025; por buzón Retell cobró $0.022 y Twilio $0.012.

### 5.2 Fórmula para Excel

```
Costo variable por paciente =
    (conversaciones por paciente) × (costo de una conversación)
  + (buzones por paciente)        × (costo de un buzón)

Costo variable de la campaña = pacientes × costo variable por paciente

Costo mensual = costo variable de todas las campañas del mes + fijo mensual
               + almacenamiento extra (MAX(0, GB acumulados − 100) × 0.0213)
```

Con los parámetros medidos: **1.03 × 0.225 + 0.73 × 0.034 = $0.256 por
paciente**, que coincide con lo que costaron las campañas reales ($68.20 entre
266 pacientes).

La celda de una conversación se arma con estas entradas editables:

```
costo de conversación =
    cargo fijo Retell (0.015)
  + duración en segundos ÷ 60 × precio por minuto Retell (0.115)
  + CEILING(duración en segundos ÷ 60) × precio por minuto Twilio (0.012)
```

(`CEILING` redondea al minuto entero hacia arriba, que es como cobra Twilio.)

### 5.3 Ejemplos

| Pacientes | Variable (× $0.256) | Con fijo del mes (+ $37.25) | Con IVA 16 % |
| --- | --- | --- | --- |
| 100 | $25.64 | $62.89 | $72.95 |
| 300 | $76.92 | $114.17 | $132.44 |
| 500 | $128.20 | $165.45 | $191.92 |
| 1,000 | $256.40 | $293.65 | $340.63 |

### 5.4 Qué mueve el resultado

| Si cambia… | Efecto en el costo por paciente |
| --- | --- |
| Intentos por paciente (más reintentos) | Casi nada: un intento sin contestar cuesta $0. Lo que cuesta es cada contestación |
| La conversación dura 60 s en vez de 96 s | Baja ≈ 37 % (de $0.225 a $0.142 por conversación) |
| La conversación pasa de 120 s a 121 s | Sube $0.012 (otro minuto de Twilio) |
| Más buzones (menos gente contesta) | Cada buzón suma $0.034 |
| Se pasa a GPT-5.6 Terra (Vida) | Sube ≈ 17 % por minuto de Retell |

---

## 6. Qué falta confirmar

1. Que **Supabase Pro**, **Railway** y el **dominio** estén contratados, y su
   cobro real.
2. Qué fue el grupo de **138 llamadas a Monterrey del 22 de octubre** (13:37 a
   13:53, hora del Pacífico), que no es La Raza ni MTY y costó $1.80.
3. El **IVA**: ¿lo cubre Bayer? Todo lo de este documento va sin IVA.
4. Los parámetros de **Vida** y **Calidad**: sin campañas reales no hay medida.

## Fuentes

- Registro de llamadas de Twilio exportado el 27 de octubre de 2026 y factura
  de octubre (Billing → Usage).
- API `get-call` de Retell (`call_cost` de cada llamada) y tablas
  `intentos_llamada` y `campana_pacientes` de Supabase, para las campañas del
  22 de octubre.
- [Precios de Retell](https://www.retellai.com/pricing),
  [Supabase](https://supabase.com/pricing),
  [Railway](https://railway.com/pricing) y
  [Resend](https://resend.com/pricing), consultados el 14 de octubre de 2026.
