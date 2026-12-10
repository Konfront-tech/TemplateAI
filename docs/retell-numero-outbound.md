# El número telefónico — cómo está conectado y cómo cambiarlo

> Última actualización: 2 de octubre de 2026.

Las llamadas salen de un número de Twilio conectado a Retell. Este documento
dice cómo está armado hoy, cómo se usa un solo número para los tres tipos de
campaña, y qué hay que hacer para cambiarlo (por ejemplo, al 800 de Bayer).

---

## 1. Cómo está hoy

```
   App  ──(pide la llamada)──►  Retell  ──(troncal SIP)──►  Twilio  ──►  📞
                                   │
                                   └──(al colgar)──►  Supabase (retell-webhook)
```

| | |
| --- | --- |
| Número | **+52 55 8897 3926** (Twilio) |
| Cómo está conectado a Retell | Troncal SIP de Twilio (Elastic SIP Trunking). En Retell aparece como número de tipo "custom" |
| Troncal de salida | `bayer-jivi.pstn.ashburn.twilio.com` |
| Variable en la app | `RETELL_FROM_NUMBER` (en Railway y en `app/.env.local`) |
| Llamadas nuevas por segundo | 1 (el tope del troncal; no hace falta subirlo, ver `precios.md`) |
| Llamadas simultáneas | Sin tope en Twilio; 20 en Retell para toda la cuenta |

### El webhook

Al colgar, Retell avisa a **Supabase, no a la app**. Cada agente tiene
configurada esta dirección en su campo *Webhook URL*:

```
https://<proyecto>.supabase.co/functions/v1/retell-webhook
```

Esa función guarda la llamada en la tabla `retell_calls`, y de ahí la lee el
motor. **Un agente sin esa dirección no sirve**: sus llamadas nunca llegan a
la base, el motor las da por perdidas a los 15 minutos y vuelve a marcarle al
paciente.

---

## 2. Un solo número para los tres tipos de campaña

En la pantalla de *Phone Numbers* de Retell, cada número acepta **un solo
agente de salida**. Eso no impide usar varios: ese agente es solo el que se
usa por omisión.

La app le dice a Retell qué agente usar **en cada llamada** (el campo
`override_agent_id`), según el tipo de campaña:

| Tipo de campaña | Agente en Retell | Variable en la app |
| --- | --- | --- |
| Entrega | JIVI campaña | `RETELL_AGENT_ID` |
| Calidad | JIVI calidad | `RETELL_AGENT_ID_CALIDAD` |
| Vida | JIVI vida | `RETELL_AGENT_ID_VIDA` |

Por eso no hay que tocar la configuración del número para agregar un tipo de
campaña. Lo que hace falta para un agente nuevo:

1. Crear el agente en Retell y **ponerle el webhook** de la sección 1.
2. **Publicarlo** cuando esté listo. Ojo: las llamadas usan la versión más
   reciente del agente aunque no esté publicada, así que un cambio en Retell
   llega a las llamadas reales en cuanto se guarda.
3. Agregar su variable en Railway.
4. Que la app sepa leer su resultado (ver `arquitectura.md`, sección 2.6).

Mientras falte la variable de un tipo, la pantalla lo marca "sin agente" y no
deja lanzar campañas de ese tipo.

### Llamadas entrantes

El número tiene asignado el agente de **Entrega** para llamadas entrantes. Si
un paciente devuelve la llamada, le contesta ese agente **sin saber quién
es**: no trae su nombre, su fecha ni sus frascos, así que el guion saldría
con los datos en blanco.

Hoy no hay un flujo pensado para llamadas entrantes. Las opciones son quitar
el agente de entrada del número (el paciente oye que no está disponible) o
crear un agente sencillo que tome el recado. Es una decisión pendiente.

---

## 3. Conectar otro número de Twilio

Para usar un número distinto que ya esté en la misma cuenta de Twilio.

### En Twilio

1. **console.twilio.com → Phone Numbers → Manage → Active numbers**. Anota el
   número en formato E.164, sin espacios: `+525512345678`.
2. Verifica que tenga **Voice** habilitado y que permita llamadas salientes.
3. **Voice → Settings → Geo permissions**: México habilitado para llamadas
   salientes.
4. **Elastic SIP Trunking → Trunks → (el troncal actual) → Numbers**: agrega
   el número al troncal.

### En Retell

1. **dashboard.retellai.com → Phone Numbers → Add → Connect to your number
   via SIP trunking**.
2. Captura el número (E.164) y el troncal de salida, que es el mismo de hoy:
   `bayer-jivi.pstn.ashburn.twilio.com`, con sus credenciales si las tiene.
3. Asigna un agente de salida. Cualquiera de los tres sirve: la app elige el
   agente en cada llamada.

### En la app

Cambia `RETELL_FROM_NUMBER` en Railway (y en `app/.env.local`) por el
número nuevo. Railway vuelve a desplegar solo. No hay que cambiar nada más.

### Cómo comprobarlo

Lanza una campaña de un solo paciente con tu propio teléfono y confirma que
el identificador de llamada sea el número nuevo.

> Si las llamadas quedan como "la operadora rechazó la llamada al instante"
> con duración 0, casi siempre es **saldo de Twilio**, no la app ni el número.

---

## 4. Pasar al 800 de Bayer

Es la fase pendiente: que el paciente vea el 800 de Bayer como quien le
llama. Retell no "posee" el 800; solo marca por un troncal, y es el troncal
el que decide qué número se muestra.

Pasos generales:

1. **Con quien administra el 800 de Bayer** (su proveedor de telefonía):
   pedir que el identificador de las llamadas salientes de nuestro troncal
   muestre el 800. Esto se configura del lado del proveedor, a nivel de
   operadora. Es el paso que no depende de nosotros y el que más tarda.
2. **En Twilio**, si el 800 se porta o se conecta a nuestra cuenta: agregarlo
   al troncal, como en la sección 3. Si el 800 se queda con otro proveedor,
   hay que crear en Retell un número conectado al troncal de **ese**
   proveedor (su dirección SIP y sus credenciales).
3. **En Retell**: dar de alta el número con ese troncal.
4. **En la app**: cambiar `RETELL_FROM_NUMBER`.

Cosas que conviene preguntar al proveedor del 800 antes de empezar:

- ¿Permite llamadas salientes mostrando el 800? No todos los 800 lo permiten.
- ¿Qué pasa cuando el paciente devuelve la llamada al 800? Hoy eso llega al
  centro de atención de Bayer, no a Retell, y probablemente así debe quedar.
- ¿Cuántas llamadas simultáneas y cuántas por segundo acepta su troncal?

---

## 5. Si no hubiera un número de Twilio

Retell también vende números: **Phone Numbers → Add → Buy a number**. Es lo
más rápido para una prueba, pero suele ofrecer números de Estados Unidos, y
un paciente en México contesta mucho menos a un número extranjero. No se
recomienda para campañas reales.

El número comprado se usa igual: se pone en `RETELL_FROM_NUMBER`.

---

## Referencias

- [`arquitectura.md`](arquitectura.md) — cómo viaja una llamada de principio a fin.
- [`precios.md`](precios.md) — lo que cuesta el número y el troncal.
- [`DEPLOY.md`](../DEPLOY.md) — las variables de Railway.
