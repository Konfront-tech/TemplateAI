# Correos del inicio de sesión

Los correos los manda **Supabase**, no la app. Aquí están sus plantillas con
la identidad del panel (logo de Bayer, azul Bayer, textos en español).

| Correo | Cuándo llega | Plantilla en Supabase | Archivo |
| --- | --- | --- | --- |
| Invitación | Al crear un usuario desde Supabase (Authentication → Users → Invite user) | **Invite user** | [`invitacion.html`](invitacion.html) |
| Recuperar contraseña | Al usar "¿Olvidaste tu contraseña?" en el inicio de sesión | **Reset Password** | [`recuperar-contrasena.html`](recuperar-contrasena.html) |

Los demás correos de Supabase (confirmar registro, enlace mágico, cambiar
correo) no se usan: la app no permite registrarse sola.

## Cómo se configuran

En Supabase → proyecto `<proyecto>` → **Authentication → Emails**
(en algunas versiones: **Email Templates**). Para cada uno:

1. Elige la plantilla (**Invite user** o **Reset Password**).
2. **Subject** (asunto):
   - Invite user: `Te dieron acceso al panel JIVI`
   - Reset Password: `Recupera tu contraseña del panel JIVI`
3. **Message body**: borra lo que hay y pega **todo** el contenido del
   archivo `.html` correspondiente.
4. **Save**.
5. Pruébalo: invítate con otro correo tuyo, o usa "¿Olvidaste tu
   contraseña?".

## Qué no cambiar

- **`{{ .ConfirmationURL }}`** es el enlace que pone Supabase. Si se borra o
  se cambia, el botón deja de funcionar.
- **`{{ .Email }}`** se reemplaza por el correo de la persona.
- **La dirección del logo** apunta a la app en producción
  (`https://<dominio-de-la-app>/bayer.png`). Si la app cambia
  de dominio, hay que cambiarla en los dos archivos y volver a pegarlos.

La app ya sabe qué hacer con los dos enlaces: el de la invitación lleva a
elegir contraseña por primera vez, y el de recuperación a elegir una nueva.
Las plantillas solo cambian cómo se ve el correo.

## Límites mientras no haya dominio propio

- **El remitente sigue siendo de Supabase** (`noreply@mail.app.supabase.io`).
  Para que llegue desde una dirección propia (por ejemplo
  `avisos@<dominio>`) hace falta configurar un servidor de correo propio
  (SMTP) en Supabase, y eso requiere un dominio.
- **Supabase manda muy pocos correos por hora** con su servidor de prueba. Si
  se invita a varias personas seguidas, algunos correos llegan hasta la hora
  siguiente. Con un SMTP propio desaparece ese límite.
- **Pueden caer en spam**, por venir de un remitente genérico. Conviene
  avisar a quien se invita que revise esa carpeta.
- **El logo pesa 600 KB.** Funciona, pero es pesado para un correo. Una
  versión de unos 300 px de ancho cargaría más rápido.
