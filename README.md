# Dyzen

Herramienta personal: conseguir clientes, pasar fotos del iPhone a la compu y programar desde el celu.

## Arrancar

```powershell
npm install
npm run dev
```

Abrí http://localhost:5173. El servidor corre en http://127.0.0.1:4317 y solo acepta conexiones desde esta compu.
Los datos quedan en `data/dyzen.db`.

## Claves (opcional)

Copiá `.env.example` como `.env`:

- `BRAVE_API_KEY`: busca perfiles de Instagram, Facebook y TikTok. Sin clave, Dyzen te arma los links para buscar a mano.
- `GOOGLE_PLACES_KEY`: busca en Google Maps, con teléfono y web de cada negocio.

"Mapa libre" (OpenStreetMap) no necesita clave, pero sus servidores públicos a veces están saturados y casi no tienen teléfonos.

## Clientes

1. **Buscar**: elegí red, rubro y ciudad. Por defecto oculta los que ya tienen web propia.
2. **Prospectos**: cada ficha arma el mensaje y abre WhatsApp con el texto listo, o lo copia y abre el chat de Instagram, Messenger o TikTok. Vos tocás enviar.
3. A los 3 días te avisa a quién volver a escribir.

Dyzen nunca manda mensajes solo: WhatsApp e Instagram bloquean las cuentas que lo hacen.

## Fotos (iPhone → compu)

1. Con `npm run dev` corriendo, abrí Dyzen en la compu → **Fotos**.
2. Escaneá el QR con la cámara del iPhone (mismo Wi-Fi). Queda vinculado: la próxima vez entrás directo.
3. Tocá **Elegir fotos**. Se guardan en `Imágenes\Dyzen\<fecha>` (se puede cambiar), con la fecha original y sin duplicar las que ya pasaste.

Solo entran esta compu y los celulares que escanearon el código. Para desvincular todos: Fotos → Carpeta → "generá un código nuevo".

## Desde cualquier lado (Tailscale)

- Dyzen → ícono del celular arriba a la derecha → **Conexión**. Ahí está el QR, el estado de Tailscale y los ajustes de la compu.
- Tailscale tiene que estar en la compu y en el iPhone, con la misma cuenta. Dyzen se publica solo adentro de tu red privada (`https://<compu>.<tailnet>.ts.net`): nadie más lo ve.
- La primera vez Tailscale pide activar "Serve/HTTPS" en tu cuenta: botón **Activar HTTPS en Tailscale** y después **Ya lo activé**.
- **Avisos:** con Dyzen abierto por Tailscale en el iPhone, Compartir → Agregar a inicio, abrilo desde el ícono → Conexión → Activar avisos.
- **Reposo:** Dyzen evita que Windows se suspenda mientras está abierto. El botón de encendido y la tecla de reposo ahora solo apagan la pantalla. Si suspendés desde Inicio → Suspender, la compu queda inalcanzable hasta que la prendas.
  Para volver al comportamiento anterior: `powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS PBUTTONACTION 1` (y lo mismo con `SBUTTONACTION`), después `powercfg /setactive SCHEME_CURRENT`.
- **Arranque con Windows:** se prende/apaga desde Conexión. Usa `npm start` (sin ventana) y anota en `data/dyzen.log`. En la compu abrilo en http://127.0.0.1:4317.

## App en Vercel

La pantalla de Dyzen puede vivir en Vercel (por ejemplo `dyzen.vercel.app`), pero
el trabajo lo sigue haciendo esta compu: Vercel le pasa cada pedido de `/api` por
Tailscale Funnel. La compu tiene que estar prendida con Dyzen abierto.

- `vercel.json` manda `/api/*` y `/manifest.webmanifest` a la dirección de Funnel
  de esta compu. Si cambia el nombre de la compu en Tailscale, cambiala ahí.
- Las fotos y videos van directo del celu a la compu (Vercel deja pasar como
  mucho 4,5 MB por pedido).
- Cada pedido necesita la llave de vinculación: el celu la guarda al escanear el QR
  de Conexión y la manda en el encabezado `x-dyzen-key`.
- `data/` (base de datos, sesiones de Instagram, TikTok y Facebook) y `.env` nunca
  se suben: están en `.gitignore`.

Configuración en Vercel: importar el repositorio, Framework Preset "Other". El
resto lo toma de `vercel.json` (instala con `npm install`, compila con
`npm run build`, publica `dist/`). No hace falta ninguna variable de entorno.
