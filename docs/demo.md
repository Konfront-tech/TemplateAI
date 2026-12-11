# Demo de la landing (rama `demo`)

Una página pública (`/demo`) donde una persona deja su nombre, su empresa y
su celular, y recibe en menos de un minuto una llamada de **Kai**, el
asistente de voz de Konfront, que la saluda por su nombre y menciona su
empresa. Sirve para conseguir prospectos: escuchan la voz, ven cómo funciona y
Konfront se queda con su nombre, empresa y teléfono para contactarlos (el
formulario y el aviso de privacidad lo dicen).

El dominio es **solo la landing**: `src/proxy.ts` manda a `/demo` cualquier
otra pantalla (inicio de sesión, dashboard, campañas…). La API sigue
funcionando (el formulario usa `/api/demo` y Supabase llama al motor en
`/api/motor/tick`). Los prospectos y los resultados se ven en Supabase (ver
*Dónde quedan los prospectos*).

Vive en la rama `demo`, no en `main`: es una instancia aparte (su propio
Supabase, su propio servicio en Railway y su propio número). Lo que sirva se
pasa después a la plantilla como módulo.

## Qué agrega la rama

| Archivo | Qué es |
| --- | --- |
| `app/src/app/demo/` | La landing (identidad Konfront: Inter Tight, azules de marca). `page.tsx`: portada con formulario y la llamada en vivo; `secciones.tsx`: barra de arriba, "Así funciona" con las llamadas salientes y entrantes (qué eventos detonan la llamada y qué resuelve cuando contesta), casos de uso, preguntas frecuentes (incluye que el caso puede pasar al número del equipo o quedar en el CRM) e invitación final |
| `app/src/components/marca.tsx`, `app/src/app/icon.svg` | El logo de Konfirma (la "o" es un globo con palomita y ondas de voz; tinta `#0B4D4D` y menta `#8FE9D4`) y el favicon. También el imagotipo de Konfront (sacado del PDF del logo primario, en azul `#2157A7` o blanco, nunca otro color) y la firma "Una solución de KONFRONT", que va en la portada y en el pie en lugar de "by Konfront" |
| `app/src/app/api/demo/route.ts` | Recibe el formulario, valida, limita y crea la campaña de una persona |
| `config/flujo.ts` | Flujo `demo` (variable `RETELL_AGENT_ID_DEMO`), motivo "No le interesa" y un solo reintento a los 5 minutos |
| `config/variables-retell.ts` | Variable `{{empresa}}` |
| `lib/flujos/index.ts` | El flujo `demo` clasifica con el análisis post-llamada (`clasificarPorAnalisis`) |
| `retell/agente-demo.json` | El agente de Retell listo para importar |

## La voz

En el formulario se elige **voz de mujer** (por omisión) o **de hombre**. Son
dos agentes en Retell con el mismo guion: `retell/agente-demo.json` (hombre) y
`retell/agente-demo-mujer.json` (mujer: dice "la asistente"; la voz se cambia
en Retell después de importar). La de mujer va en un flujo propio
(`demo_mujer` en `config/flujo.ts`, variable `RETELL_AGENT_ID_DEMO_MUJER`).

Kai dice el nombre completo solo al saludar ("¿Hablo con Ana Pérez?");
después usa `{{primer_nombre}}`, que manda la landing.

## La llamada en vivo

Al enviar el formulario, la página baja sola a la sección de Kai y el
diálogo de ejemplo se cambia por la llamada real: "Marcando a tu celular…",
luego cada turno de la conversación conforme se habla (la frase más nueva
aparece palabra por palabra) y, al colgar, el resultado como queda en el
panel.

Cómo llega: Retell manda el aviso `transcript_updated` en cada turno → la
función `retell-webhook` guarda la transcripción en `retell_calls` → la
landing pregunta cada 0.7 s a `/api/demo/estado?id=<campaña>`. Retell avisa
**al terminar cada turno**, no palabra por palabra: el texto de Kai aparece
cuando termina su frase (la animación lo escribe en ese momento). Para verlo
mientras habla haría falta el *monitor WebSocket* de Retell y un servidor que
lo retransmita; no está hecho. El id es el
que `POST /api/demo` le devolvió a ese navegador; esa ruta solo entrega esa
llamada (campañas de tipo demo de la última hora) y nada más de la base.

## Protecciones del formulario

Es la única ruta pública que hace llamadas, así que:

- solo funciona con `DEMO_ACTIVA=1` (para apagarla, se quita la variable);
- solo teléfonos de México de 10 dígitos, y la casilla de consentimiento marcada;
- llamadas por teléfono en 24 horas: **sin límite** por ahora (para probar varias veces); se enciende con `DEMO_MAX_POR_TELEFONO` (p. ej. `1`);
- 3 solicitudes por IP por hora (`DEMO_MAX_POR_IP`);
- 30 demos al día en total (`DEMO_MAX_DIARIAS`);
- captcha de Cloudflare Turnstile si se ponen sus dos llaves (opcional; recomendado si la página se comparte fuera de la reunión).

## Montarla (orden recomendado)

### 1. Retell: el agente

1. En Retell, **Agents → Import** y sube `retell/agente-demo.json`.
   Si la importación falla, créalo a mano con la tabla de abajo ("El guion").
2. Revisa en el agente:
   - **Voz:** viene la misma de JIVI (`retell-Alejandro`, velocidad 0.94). Cámbiala si quieres otra para Kai.
   - **Webhook URL:** `https://<proyecto-demo>.supabase.co/functions/v1/retell-webhook` (la del Supabase del paso 2). El JSON **no la trae**: Retell no acepta importar una dirección de ejemplo, así que se pone a mano después de importar.
   - **Eventos del webhook:** `call_started`, `call_ended`, `call_analyzed` **y `transcript_updated`** (ya vienen en el JSON, en `webhook_events`). Sin `transcript_updated` la landing no muestra la conversación en vivo: solo verá "Marcando…" y al final el resultado.
   - **Post-call analysis:** deben estar los campos `resultado`, `siguiente_paso`, `dia_contacto`, `hora_contacto`, `interes`, `motivo`, `motivo_detalle`, `reintentar`, `numero_equivocado`, `numero_equivocado_frase`, `requiere_humano` y `requiere_humano_motivo` (ver *Qué datos saca de cada llamada*). La app clasifica con ellos y la landing los muestra.
3. **Publica** el agente y copia su ID → `RETELL_AGENT_ID_DEMO`.
4. El número: asígnalo al agente para llamadas salientes y copia su número en formato `+52…` → `RETELL_FROM_NUMBER`.

### 2. Supabase nuevo

Igual que para un cliente nuevo (README → *Montar Supabase*):
`supabase/esquema.sql`, la función `retell-webhook` y los dos secretos de
Vault (`motor_url` con la URL de Railway del paso 3, `motor_secret`). La
función necesita el secreto `RETELL_API_KEY` (*Edge Functions → Secrets*): con
él verifica que los avisos vengan de Retell. No hace falta crear usuarios: el
panel no se abre en este dominio.

### 3. Railway: servicio nuevo

Desde este repo, **rama `demo`**, *Root Directory* `app` (ver `DEPLOY.md`).
Variables:

| Variable | Valor |
| --- | --- |
| `RETELL_API_KEY` | la de la cuenta de Retell de Konfront |
| `RETELL_AGENT_ID_DEMO` | el agente con voz de hombre, del paso 1 |
| `RETELL_AGENT_ID_DEMO_MUJER` | el agente con voz de mujer, del paso 1 (sin ella, la opción "voz de mujer" usa el de hombre) |
| `RETELL_FROM_NUMBER` | el del paso 1 |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_…`), `SUPABASE_SECRET_KEY` (`sb_secret_…`) | del paso 2 (Settings → API Keys) |
| `MOTOR_ACTIVO` | `1` |
| `MOTOR_SECRET` | el mismo que en Vault |
| `MOTOR_HORARIO` | `08:00-21:00/1,2,3,4,5,6,0` (o vacío: sin restricción) |
| `DEMO_ACTIVA` | `1` |

`RETELL_AGENT_ID` (el de Entrega) **no hace falta**.

### 4. Probar antes de la reunión

1. Abre `https://<dominio>/demo`, llena el formulario con tu celular.
2. Contesta: Kai debe decir tu nombre y tu empresa. Prueba un "sí" y, en otra
   prueba con otro número, un "no" y una pregunta.
3. En Supabase (*Table Editor*), en `campana_contactos` aparece la fila
   `DEMO-<tu teléfono>` con su resultado unos segundos después de colgar, y en
   `retell_calls` la transcripción y la grabación.
4. Si no llama: `https://<dominio>/api/motor/tick` dice si el motor está
   activo, si encuentra el agente y si está fuera de horario.

**En la reunión:** alguien llena el formulario y contesta en altavoz. Si se
quiere enseñar el resultado, se abre en Supabase (o se enseña el panel desde
el equipo de quien presenta, con `npm run dev` apuntando a esta base).

## Dónde quedan los prospectos

En Supabase → *Table Editor*:

- `contactos`: uno por persona, con `crm_id` = `DEMO-<teléfono>`, su nombre,
  su teléfono y la empresa en `datos`.
- `campana_contactos`: cada demo pedida (fecha en `creado_en`) con el
  resultado de la llamada; si dijo que sí quiere que la contacten, queda
  Confirmada, y el horario que prefirió va en el análisis de `retell_calls`.

## El guion

Instrucciones generales (*global prompt*): están completas en
`retell/agente-demo.json` (`conversationFlow.global_prompt`). Resumen: Kai
habla de "usted", breve y cálido; solo dice lo que sabe de la solución; si no
sabe algo o le preguntan precios, ofrece que alguien del equipo lo explique.

El prompt general incluye la fecha de hoy (`{{current_time_America/Mexico_City}}`,
variable que pone Retell) para que Kai convierta "el jueves" en "jueves 17 de
diciembre" y lo repita al cerrar; así el análisis saca el día con fecha.

| Nodo | Tipo | Dice | Si… → va a |
| --- | --- | --- | --- |
| Saludo (inicio) | texto fijo | "Buenas tardes, soy Kai, el asistente de voz de Konfront ¿Hablo con {{nombre_hablado}}?" (nombre completo: es la única vez) | es la persona → Presentación · no es / número equivocado → Número equivocado |
| Presentación | texto fijo | "¡Qué gusto saludarle! Le llamo porque acaba de pedir una demostración para {{empresa}} desde nuestra página. Puedo confirmar citas, calificar prospectos, lanzar llamadas simultáneas en segundos, y analizar resultados en tiempo real. ¿Le gustaría que alguien de nuestro equipo le contacte para platicar cómo aplicarlo en {{empresa}}?" | sí → Horario · no → Por qué no · ocupado / en otro momento → Llamar en otro momento · pregunta algo → Dudas |
| Dudas | prompt | Responde en una o dos frases con lo de las instrucciones generales y vuelve a preguntar si le gustaría que le contacten | sí → Horario · no → Por qué no · ocupado → Llamar en otro momento |
| Horario | texto fijo | "¡Excelente! ¿Qué día y a qué hora le queda mejor que le contactemos?" | dijo día u horario → Qué le interesa · no → Por qué no |
| Qué le interesa | texto fijo | "Perfecto. Y para que llegue preparado quien le contacte: ¿qué le gustaría resolver con Kai en {{empresa}}? Por ejemplo, confirmar citas, entregas, cobranza u otra cosa." | → Cierre: le contactamos |
| Cierre: le contactamos | prompt | Repite el día con fecha, el horario y lo que le interesa, y dice: "Le paso el dato a nuestro equipo. Gracias por probar a Kai, {{primer_nombre}}. ¡Que tenga excelente día!" | → Fin |
| Por qué no | texto fijo | "Entiendo, {{primer_nombre}}. Para mejorar, ¿me podría decir en una frase por qué no le interesa por ahora?" | → Cierre sin interés |
| Cierre sin interés | texto fijo | "Gracias por decírmelo, {{primer_nombre}}, y por probar a Kai. Si más adelante quiere platicarlo, nos encuentra en la página de Konfront. ¡Que tenga excelente día!" | → Fin |
| Llamar en otro momento | texto fijo | "Claro, no le quito más tiempo. ¿Qué día y a qué hora le puedo volver a llamar?" | dijo día u hora → Cierre: le volvemos a llamar · no quiere → Cierre sin interés |
| Cierre: le volvemos a llamar | prompt | Repite el día con fecha y el horario, y dice: "Ahí le llamamos. Gracias, {{primer_nombre}}, ¡que tenga excelente día!" | → Fin |
| Número equivocado | texto fijo | "Disculpe la molestia, parece que marqué al número equivocado. ¡Que tenga buen día!" | → Fin |
| Pide una persona | texto fijo, **nodo global** | "Claro que sí. Le pido a alguien de nuestro equipo que le llame en cuanto esté disponible. Gracias por su tiempo, ¡que tenga excelente día!" | → Fin. Se activa en cualquier momento si pide un humano o se molesta |

Los nodos de cierre pasan a **Fin** sin esperar respuesta (*skip response*).

## Qué datos saca de cada llamada

Los llena el análisis post-llamada de Retell (unos segundos después de
colgar). La landing los muestra en vivo y con ellos clasifica la app.

| Caso | `resultado` | `siguiente_paso` | Además | Lo que ve la persona en la página |
| --- | --- | --- | --- | --- |
| Quiere que lo contacten | `confirmada` | `contactar` | `dia_contacto` ("jueves 17 de diciembre"), `hora_contacto` ("por la mañana"), `interes` ("confirmar citas") | "Ana, te contactamos el jueves 17 de diciembre, por la mañana" · "Para platicar sobre: confirmar citas" |
| Está ocupado, pide otra llamada | `confirmada` | `volver_a_llamar` | `dia_contacto`, `hora_contacto` | "Te volvemos a llamar el …" |
| No le interesa | `no_confirmada` | `ninguno` | `motivo` (`no_le_interesa`, `ya_tiene_solucion`, `no_aplica`, `otro`) y `motivo_detalle` (en sus palabras) | "Entendido: no te vamos a contactar" · "Motivo: ya trabajan con otro proveedor" |
| Pide hablar con una persona | `requiere_humano` | `ninguno` | `requiere_humano` = sí, `requiere_humano_motivo` | "Alguien de nuestro equipo te llamará" y el porqué |
| No es la persona | `no_confirmada` | `ninguno` | `motivo` = `numero_equivocado`, `numero_equivocado` = sí, `numero_equivocado_frase` | "Número equivocado" |
| Se cortó antes de contestar | `no_confirmada` | `ninguno` | `motivo` = `colgo`, `reintentar` = sí | "No contestaste: Kai lo vuelve a intentar a las …" (un reintento a los 5 min) |

Siempre vienen también los de Retell: `call_summary` (resumen),
`call_successful` y `user_sentiment`.

En el panel: `confirmada` → Confirmada; `no_confirmada` → No confirmada con su
motivo (`config/flujo.ts`, sección de motivos); `requiere_humano` → Requiere
atención (pasa a seguimiento).

## Pendiente si se usa más allá de la reunión

- Revisar el aviso de privacidad con quien lleve lo legal (el de la página es
  simplificado) y poner un medio de contacto real.
- Encender el captcha (Turnstile).
- El dominio propio y el logo de Konfront en la landing (hoy dice "Konfront"
  en texto).
