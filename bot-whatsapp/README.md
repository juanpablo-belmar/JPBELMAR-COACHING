# Bot de WhatsApp en modo borrador

Cada vez que un lead escribe, el bot busca quién es en la planilla, sugiere si es de CNL o de JPB y deja una respuesta escrita. **Nunca envía nada solo:** JPB la revisa en un panel privado y aprieta Enviar.

```
WhatsApp → /webhook (Netlify) → puente en Google (planilla y calendario) → Claude → panel → JPB envía
```

## Qué hace y qué no

- Etiquetas: CNL, JPB o Por confirmar, más el estado (Nuevo, Interesado, etc.). Se guardan en "Base de contactos JPB v2" al apretar **Guardar en mi planilla**. Lo que la planilla ya dice, el bot no lo cambia.
- Las etiquetas se ven en el panel y en la planilla. WhatsApp no permite que un programa externo cambie las etiquetas de su app.
- Propone horas libres del calendario, pero no agenda.
- No lee audios, fotos ni videos: avisa para que JPB los mire en WhatsApp.
- Pasadas 24 horas desde el último mensaje del lead, hay que responder desde la app (regla de WhatsApp).

## Privacidad

- Los números que están en la agenda sin clasificar (pestaña "Agenda sin clasificar") y los que JPB marca como personales se apartan. Su mensaje no llega a Claude; el primero se borra apenas el bot los reconoce y los siguientes no se guardan.
- Una persona nueva que no está en la agenda sí pasa por Claude, aunque no sea un lead. Se aparta con **Es personal, apartar**.
- Con Cliente y Equipo CNL no se redacta solo, únicamente a pedido. Con No contactar, nunca.
- A Claude no se le manda el número de teléfono. El modelo usado conserva los datos 30 días.
- Las conversaciones se borran del panel tras 90 días sin movimiento.

## Instalación

### 1. Google (10 minutos)
1. En la planilla: **Extensiones → Apps Script**. Pega el contenido de `google/Codigo.gs` y guarda.
2. Elige la función `configurar`, aprieta **Ejecutar** y acepta los permisos. Copia la clave que aparece en el registro.
3. **Implementar → Nueva implementación → Aplicación web**. Ejecutar como: *yo*. Acceso: *cualquier persona* (la clave es la que protege). Copia la URL.
4. Completa la pestaña **Conocimiento del bot**. Lo que diga COMPLETAR no se usa.

El horario para proponer reuniones está arriba en `Codigo.gs` (`HORARIO`). Si cambias el código, crea una versión nueva de la implementación.

### 2. Netlify
Crea un sitio desde este repositorio con **directorio base** `bot-whatsapp` y agrega estas variables como secretas:

| Variable | Qué es |
|---|---|
| `ANTHROPIC_API_KEY` | Clave de la API de Claude (platform.claude.com). Es una cuenta de pago por uso, distinta de claude.ai |
| `GOOGLE_PUENTE_URL`, `GOOGLE_PUENTE_CLAVE` | Lo que copiaste en el paso 1 |
| `PANEL_CLAVE` | Clave para entrar al panel, de 12 caracteres o más |
| `SESION_SECRETO` | Texto largo al azar |
| `WEBHOOK_CLAVE` | Otro texto largo al azar |

### 3. WhatsApp

**Antes de conectar, respalda los chats y confirma que la conexión sea en modo "coexistencia"** (app y API con el mismo número). Registrar el número en la API sin ese modo lo saca de la app del teléfono.

| | Meta directo | 360dialog (proveedor oficial) |
|---|---|---|
| `WHATSAPP_PROVEEDOR` | (vacío) | `360dialog` |
| Variables | `META_TOKEN`, `META_APP_SECRET`, `META_PHONE_NUMBER_ID` | `D360_API_KEY`, `META_PHONE_NUMBER_ID` |
| Webhook | `https://TU-SITIO/webhook`, token de verificación = `WEBHOOK_CLAVE` | `https://TU-SITIO/webhook`, con el encabezado `x-webhook-clave` = `WEBHOOK_CLAVE` |

En ambos casos, suscribe `messages` y `smb_message_echoes`. El segundo avisa al bot cuando JPB ya respondió desde el teléfono.

### 4. Prueba
Escribe desde otro teléfono, abre el panel, corrige el borrador y envía. Después responde un mensaje desde la app y revisa que el borrador desaparezca.

## Desarrollo

```
npm ci
npm test
npm run typecheck
```
Necesita Node 22.18 o superior. Las pruebas usan dobles de Google, WhatsApp y Claude; no llaman a servicios reales.
