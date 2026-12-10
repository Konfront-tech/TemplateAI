# Plantilla JIVI

Este repo es la **plantilla de producto** que sale de JIVI (el panel de campañas
de llamadas con agentes de voz que Konfront construyó para Bayer). La meta es
estandarizarlo para venderlo a otras empresas: lo que sirve a cualquier cliente
se queda, lo que es de Bayer se vuelve configuración, y lo que es historia de
JIVI se va.

Hoy está **en la fase 2** (`docs/plantilla/fase-2.md`): la base ya es un solo
esquema, Calidad, Vida y los frascos ya se quitaron (solo queda el flujo de
Entrega) y la app vive en `app/`. Lo que todavía dice "Bayer" o "pacientes"
está pendiente de convertir en las siguientes etapas. Viene de JIVI hasta su
commit `cae3972`. Cómo funciona todo: `docs/arquitectura.md`, que es el punto
de partida (describe el estado actual, no una lista de cambios).

**Si se corrige algo en JIVI que sirva a cualquier cliente, se trae aquí** con
un parche de JIVI (en JIVI la app está en `jivi-app/` y aquí en `app/`, y la
base ya es distinta, así que el parche se adapta a mano;
`git diff <desde>..<hasta> -- . ':(exclude)supabase/functions'`
aplicado con `git apply -3`), cuidando lo que la plantilla ya cambió.

> Este archivo lo leen las dos partes: Claude lo carga solo al abrir el repo, y
> es un documento normal para quien trabaja en él. El contexto vive **en el
> repo**, no en la memoria de Claude ni en conversaciones.

## Dónde está cada cosa

| Necesito… | Voy a |
| --- | --- |
| Saber qué falta estandarizar y en qué va cada pieza | [`docs/plantilla/estandarizacion.md`](docs/plantilla/estandarizacion.md) |
| El plan de la fase actual (plantilla mínima y módulos) | [`docs/plantilla/fase-2.md`](docs/plantilla/fase-2.md) |
| Saber qué se decidió y por qué | [`docs/plantilla/decisiones.md`](docs/plantilla/decisiones.md) |
| Evitar errores que ya nos costaron en JIVI | [`docs/plantilla/lecciones.md`](docs/plantilla/lecciones.md) |
| Entender cómo funciona el sistema por dentro | [`docs/arquitectura.md`](docs/arquitectura.md) (describe JIVI; se irá adaptando) |
| La app (Next.js) | [`app/`](app/) |
| La función que recibe los avisos de Retell | [`supabase/functions/retell-webhook/index.ts`](supabase/functions/retell-webhook/index.ts) |
| El agente de voz exportado de Retell | [`retell/`](retell/) (por ahora solo el flujo de Entrega, v51) |
| El esquema de base de datos | [`supabase/esquema.sql`](supabase/esquema.sql) (uno solo; monta una base nueva completa) |

## Reglas de trabajo

1. **JIVI no se toca.** El proyecto de Bayer vive en `C:\Users\Sabrina\JIVI` y
   sigue en producción. Nada de este repo se sube ni se despliega ahí.
2. **Solo lo pedido.** Se construye exactamente lo que se pidió. Si surge una
   idea relacionada, se propone en una línea, no se construye.
3. **Si una frase se puede leer como falla o como instrucción** ("ya no se puede
   X"), se dice cómo se entendió antes de construir.
4. **Cada cambio se documenta en el mismo commit**: el estado en
   `estandarizacion.md`, la decisión en `decisiones.md` si hubo una, y
   `arquitectura.md` si cambia el funcionamiento.
5. **Cero datos de clientes en la plantilla**: ni nombres, teléfonos, IDs de
   agentes, dominios, proyectos de Supabase ni claves. Los ejemplos usan datos
   ficticios.
6. **Lo que se aprende va al repo.** Una lección nueva va a `lecciones.md`; una
   decisión, a `decisiones.md`. Así no depende de quién estuvo en la
   conversación.

## Estado del repo

- Remoto: `github.com/Konfront-tech/TemplateAI` (**privado**). Ramas `main`
  (la plantilla) y `demo` (la landing de demostración, `docs/demo.md`).
- El historial se reinició al subirlo (10 de diciembre de 2026): cada rama
  arrancó con un solo commit. El historial anterior traía datos de Bayer
  (proyecto de Supabase, dominio, teléfonos, IDs de Retell) y **no se sube**;
  quedó respaldado fuera del repo, solo en la máquina de quien lo subió.
- **No subir etiquetas ni ramas con el historial viejo** (`git push --tags`,
  `--all` o `--mirror` desde una copia que lo tenga).
- `main` todavía tiene restos de Bayer en archivos (logo e ícono, el guion de
  `retell/agente-base-v51.json`, los correos y menciones en la
  documentación); se quitan en la etapa 4.
