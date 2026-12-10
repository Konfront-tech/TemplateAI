# Demo de la landing (rama `demo`)

Una página pública (`/demo`) donde una persona deja su nombre, su empresa y
su celular, y recibe en menos de un minuto una llamada de **Kai**, el
asistente de voz de Konfront, que la saluda por su nombre y menciona su
empresa. Al colgar, la llamada aparece clasificada en el panel (Campañas →
"Demo · Empresa · Nombre"), con su transcripción y grabación.

Vive en la rama `demo`, no en `main`: es una instancia aparte (su propio
Supabase, su propio servicio en Railway y su propio número). Lo que sirva se
pasa después a la plantilla como módulo.

## Qué agrega la rama

| Archivo | Qué es |
| --- | --- |
| `app/src/app/demo/` | La landing (identidad Konfront: Inter Tight, azules de marca) |
| `app/src/app/api/demo/route.ts` | Recibe el formulario, valida, limita y crea la campaña de una persona |
| `config/flujo.ts` | Flujo `demo` (variable `RETELL_AGENT_ID_DEMO`), motivo "No le interesa" y un solo reintento a los 5 minutos |
| `config/variables-retell.ts` | Variable `{{empresa}}` |
| `lib/flujos/index.ts` | El flujo `demo` clasifica con el análisis post-llamada (`clasificarPorAnalisis`) |
| `retell/agente-demo.json` | El agente de Retell listo para importar |

## Protecciones del formulario

Es la única ruta pública que hace llamadas, así que:

- solo funciona con `DEMO_ACTIVA=1` (para apagarla, se quita la variable);
- solo teléfonos de México de 10 dígitos, y la casilla de consentimiento marcada;
- una llamada por teléfono cada 24 horas;
- 3 solicitudes por IP por hora (`DEMO_MAX_POR_IP`);
- 30 demos al día en total (`DEMO_MAX_DIARIAS`);
- captcha de Cloudflare Turnstile si se ponen sus dos llaves (opcional; recomendado si la página se comparte fuera de la reunión).

## Montarla (orden recomendado)

### 1. Retell: el agente

1. En Retell, **Agents → Import** y sube `retell/agente-demo.json`.
   Si la importación falla, créalo a mano con la tabla de abajo ("El guion").
2. Revisa en el agente:
   - **Voz:** viene la misma de JIVI (`retell-Alejandro`, velocidad 0.94). Cámbiala si quieres otra para Kai.
   - **Webhook URL:** `https://<proyecto-demo>.supabase.co/functions/v1/retell-webhook` (la del Supabase del paso 2).
   - **Post-call analysis:** deben estar los campos `resultado`, `motivo`, `reintentar`, `numero_equivocado`, `numero_equivocado_frase`, `requiere_humano`, `requiere_humano_motivo` y `horario_preferido`. La app clasifica con ellos.
3. **Publica** el agente y copia su ID → `RETELL_AGENT_ID_DEMO`.
4. El número: asígnalo al agente para llamadas salientes y copia su número en formato `+52…` → `RETELL_FROM_NUMBER`.

### 2. Supabase nuevo

Igual que para un cliente nuevo (README → *Montar Supabase*):
`supabase/esquema.sql`, la función `retell-webhook` y los dos secretos de
Vault (`motor_url` con la URL de Railway del paso 3, `motor_secret`). La
función necesita el secreto `RETELL_API_KEY` (*Edge Functions → Secrets*): con
él verifica que los avisos vengan de Retell. Crea un
usuario en *Authentication* para entrar al panel.

### 3. Railway: servicio nuevo

Desde este repo, **rama `demo`**, *Root Directory* `app` (ver `DEPLOY.md`).
Variables:

| Variable | Valor |
| --- | --- |
| `RETELL_API_KEY` | la de la cuenta de Retell de Konfront |
| `RETELL_AGENT_ID_DEMO` | el del paso 1 |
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
3. En el panel (`/campanas`), la campaña "Demo · …" debe pasar a completada
   con el resultado correcto en unos segundos después de colgar.
4. Si no llama: `https://<dominio>/api/motor/tick` dice si el motor está
   activo, si encuentra el agente y si está fuera de horario.

**En la reunión:** la landing en una pestaña y el panel en otra. Alguien
llena el formulario, contesta en altavoz y, al colgar, se muestra el
resultado, la transcripción y la grabación.

## El guion

Instrucciones generales (*global prompt*): están completas en
`retell/agente-demo.json` (`conversationFlow.global_prompt`). Resumen: Kai
habla de "usted", breve y cálido; solo dice lo que sabe de la solución; si no
sabe algo o le preguntan precios, ofrece que alguien del equipo lo explique.

| Nodo | Tipo | Dice | Si… → va a |
| --- | --- | --- | --- |
| Saludo (inicio) | texto fijo | "Hola, ¿qué tal? ¿Hablo con {{nombre_hablado}}?" | es la persona → Presentación · no es / número equivocado → Número equivocado |
| Presentación | texto fijo | "¡Qué gusto saludarle! Soy Kai, el asistente de voz de Konfront. Le llamo porque acaba de pedir una demostración para {{empresa}} desde nuestra página, y esta misma llamada es la demostración: así puedo confirmar citas, entregas o pagos con cada uno de sus clientes, y en cuanto colgamos, el resultado aparece en el panel de su equipo. ¿Le gustaría que alguien de nuestro equipo le contacte para platicar cómo aplicarlo en {{empresa}}?" | sí → Horario · no / ocupado → Cierre sin interés · pregunta algo → Dudas |
| Dudas | prompt | Responde en una o dos frases con lo de las instrucciones generales y vuelve a preguntar si le gustaría que le contacten | sí → Horario · no → Cierre sin interés |
| Horario | texto fijo | "¡Excelente! ¿Qué día y en qué horario le queda mejor que le contactemos?" | dijo día u horario → Cierre: le contactamos · no → Cierre sin interés |
| Cierre: le contactamos | prompt | Repite el día y horario y dice: "Le paso el dato a nuestro equipo. Gracias por probar a Kai, {{nombre_hablado}}. ¡Que tenga excelente día!" | → Fin |
| Cierre sin interés | texto fijo | "Sin problema, {{nombre_hablado}}, gracias por probar a Kai. Si más adelante quiere platicarlo, nos encuentra en la página de Konfront. ¡Que tenga excelente día!" | → Fin |
| Número equivocado | texto fijo | "Disculpe la molestia, parece que marqué al número equivocado. ¡Que tenga buen día!" | → Fin |
| Pide una persona | texto fijo, **nodo global** | "Claro que sí. Le pido a alguien de nuestro equipo que le llame en cuanto esté disponible. Gracias por su tiempo, ¡que tenga excelente día!" | → Fin. Se activa en cualquier momento si pide un humano o se molesta |

Los nodos de cierre pasan a **Fin** sin esperar respuesta (*skip response*).

**Cómo se ve en el panel:** "sí" → Confirmada; "no" → No confirmada · No le
interesa; no es la persona → Número equivocado; pide una persona →
Requiere atención (pasa a seguimiento); se cortó antes de contestar → se
reintenta una vez a los 5 minutos.

## Pendiente si se usa más allá de la reunión

- Revisar el aviso de privacidad con quien lleve lo legal (el de la página es
  simplificado) y poner un medio de contacto real.
- Encender el captcha (Turnstile).
- El dominio propio y el logo de Konfront en la landing (hoy dice "Konfront"
  en texto).
