# Deploy en Railway

La app Next.js vive en `app/`, **no en la raíz del repo**. Railpack mira
la raíz, no encuentra con qué construir y falla con *"Railpack failed to
prepare the build"* mostrando este árbol:

```
./
├── docs/
├── app/
├── .gitignore
└── DEPLOY.md
```

## El arreglo (una sola vez por servicio)

En el servicio de Railway:

1. **Settings → Source → Root Directory** → escribe `app` → **Save**
2. **Deploy**

Con eso Railpack detecta Node y hace:

| Fase | Comando |
| --- | --- |
| Install | `npm ci` |
| Build | `npm run build` |
| Start | `npm run start` |

> Es un ajuste **del servicio**, no del repositorio: al mover el proyecto a
> otra cuenta o crear un servicio nuevo, hay que volver a ponerlo.

---

## Mudarse a otra cuenta de Railway

El código se va solo con el repositorio. Lo que **no** se va es todo lo que
vive en la configuración del servicio. Esta es la lista completa.

### 1. Root Directory

`app`. Es lo primero que falla si se olvida (ver arriba).

### 2. Variables de entorno

Ninguna viaja con el proyecto. Hay que volver a capturarlas:

| Variable | De dónde sale |
| --- | --- |
| `RETELL_API_KEY` | Retell → API Keys |
| `RETELL_AGENT_ID` | Retell → el agente del flujo. Sin ella, la campaña no se puede lanzar |
| `RETELL_FROM_NUMBER` | `+52XXXXXXXXXX` |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Settings → API |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase → Settings → API Keys (`sb_publishable_…`, antes anon) |
| `SUPABASE_SECRET_KEY` | Supabase → Settings → API Keys (`sb_secret_…`, antes service_role) |
| `MOTOR_ACTIVO` | `1` para que el motor marque |
| `MOTOR_SECRET` | la contraseña que también está en el disparador de la base |
| `MOTOR_MAX_SIMULTANEAS` | `5` |
| `MOTOR_SIMULADO` | `1` solo para probar sin llamar a nadie |
| `MOTOR_INTERVALO_SEG` | opcional, 60 por omisión |
| `MOTOR_HORARIO` | opcional, sin restricción por omisión |

**Ojo con las que empiezan por `NEXT_PUBLIC_`:** se incrustan al construir,
no al arrancar. Si se agregan después del primer build, hay que volver a
desplegar para que tomen efecto.

### 3. La dirección pública cambia

Al mudarse, Railway asigna un dominio nuevo. **Tres lugares apuntan al
anterior** y quedan rotos hasta actualizarlos:

| Dónde | Qué pasa si no se actualiza |
| --- | --- |
| Vault de Supabase → `motor_url` con la URL nueva (`vault.update_secret`, ver README → Montar Supabase) | El motor deja de despertar al colgar una llamada. No se rompe nada: el reloj sigue, pero entre llamada y llamada vuelve a pasar hasta un minuto |
| Supabase → Authentication → **Site URL** | Los correos de invitación y recuperación llevan a la dirección vieja |
| Supabase → Authentication → **Redirect URLs** | Supabase rechaza el regreso a la app |

Para los dos de Supabase:

```
Site URL:       https://<dominio-nuevo>
Redirect URLs:  https://<dominio-nuevo>/**
                http://localhost:3000/**
```

### 4. Comprobar que el aviso del motor llega

La forma rápida, sin llamarle a nadie: hay una fila de prueba vieja en
`retell_calls` que sirve para disparar el aviso a mano.

```sql
-- 1. Dispara el aviso
update retell_calls set end_timestamp = now() where call_id = 'test_call';

-- 2. Unos segundos después, mira qué contestó la app
select status_code, content::text as respuesta, created
from net._http_response
order by created desc
limit 3;

-- 3. Deja la fila como estaba
update retell_calls set end_timestamp = null where call_id = 'test_call';
```

Cómo leer el resultado del paso 2:

| Respuesta | Qué significa |
| --- | --- |
| `"corrio": true` | Todo bien: el aviso llegó, la llave coincide y el motor trabajó |
| `"corrio": false, "motivo": "Supabase no está configurado"` | Faltan `NEXT_PUBLIC_SUPABASE_URL` o `SUPABASE_SECRET_KEY` en el servicio |
| `status_code` 401 | El `MOTOR_SECRET` del disparador no coincide con el de Railway |
| `status_code` 404 | La URL del disparador quedó apuntando al dominio anterior |
| Sin filas | El disparador no existe: falta correr el SQL |

### 5. Comprobar el resto

```
https://<dominio-nuevo>/api/motor/tick
```

Debe responder con la configuración del motor. Si dice `"activo": false`,
falta `MOTOR_ACTIVO`. Si `"simulado"` sale en `true` sin querer, sobra
`MOTOR_SIMULADO`.

---

## Node

`app/package.json` fija `engines.node >= 20`. Railpack usa esa versión.
