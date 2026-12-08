# 🎅 Santa lee tu carta

Subes la foto de una carta con regalos, o pegas su texto, y un modelo de **Foundry** la lee y **Santa responde con voz** (Azure Speech).

![Pantalla principal de Santa lee tu carta, en móvil](docs/screenshot.png)

```
React + TypeScript (web/)  ──►  Backend Node + TypeScript (server/)  ──►  Foundry (lee la carta)
                          └──────────────────►  Azure Speech (voz de Santa, MP3)
```

## Arrancar

```bash
npm run install:all        # instala server/ y web/
cp .env.example server/.env   # y rellénalo (ver abajo)

npm run dev:server         # terminal 1 → http://localhost:3001
npm run dev:web            # terminal 2 → http://localhost:5173
```

Comprobar tipos de todo el proyecto: `npm run typecheck`.

Producción: `npm run build` y luego `npm start`. El backend compilado (`server/dist`) sirve también la web compilada en `http://localhost:3001`.

Sin claves en `server/.env` funciona en **modo simulado**: texto de ejemplo y voz del navegador. Así puedes probar la interfaz antes de conectar Azure.

## Configuración (`server/.env`)

| Variable | Qué es |
|---|---|
| `AZURE_OPENAI_ENDPOINT` | Endpoint del recurso, p. ej. `https://xxx.openai.azure.com` |
| `AZURE_OPENAI_KEY` | Clave del recurso |
| `AZURE_OPENAI_DEPLOYMENT` | **Nombre del despliegue** de `gpt-6-luna` (no el id del catálogo) |
| `AZURE_OPENAI_REASONING_EFFORT` | Opcional: `minimal`/`low`… para que responda más rápido |
| `AZURE_SPEECH_KEY` / `AZURE_SPEECH_REGION` | Clave y región de Speech |
| `AZURE_SPEECH_VOICE` / `_PITCH` / `_RATE` | Voz y ajuste (por defecto `es-ES-ArnauNeural`, `-30%`, `-12%`) |
| `SANTA_API_KEY` | Opcional: protege `/api/santa/leer`, la herramienta que llama Copilot Studio |

## API

| Método | Ruta | Qué hace |
|---|---|---|
| `GET` | `/api/estado` | Indica si Foundry y Speech están configurados o simulados |
| `POST` | `/api/cartas` | Envía la carta → `{ cartaId }`. Como imagen (multipart, campo `carta`) o como texto (JSON `{ "texto": "..." }`, máx. 3000 caracteres). Solo en memoria, caduca a los 10 min |
| `GET` | `/api/cartas/:id/estado` | `{ leida }`: si ya se ejecutó `leer_carta` para esa carta |
| `POST` | `/api/santa/leer` | `{ cartaId }` → `{ texto }`. **Es la herramienta `leer_carta`** |
| `POST` | `/api/santa/voz` | `{ texto }` → audio MP3 con la voz de Santa |
| `POST` | `/mcp` | Servidor MCP (Streamable HTTP, sin estado) con la herramienta `leer_carta`. Mismo `x-api-key` |
| `GET` | `/openapi.yaml` | Descripción para el conector de Copilot Studio |

## Fase A: Santa a través de Copilot Studio

```
React ──► Copilot Studio (agente) ──► herramienta leer_carta ──► Backend ──► Foundry
  │              ▲                                                  │
  │              └──────────── texto de Santa ◄─────────────────────┘
  └──► /api/santa/voz ──► Azure Speech ──► audio
```

La web sube la carta al backend (`cartaId`), le manda al agente `Carta cartaId=<id>`, el agente llama a `leer_carta` y devuelve el texto. La voz sigue generándola tu backend.

### 1. Hacer público el backend
Copilot Studio no llega a `localhost`. Para desarrollo, un túnel:

```bash
devtunnel user login
devtunnel host -p 3001 --allow-anonymous
```

Apunta la URL `https://xxxx.devtunnels.ms`. Para algo estable, despliégalo (App Service / Container Apps).

### 2. Proteger la herramienta
Genera una clave y ponla en `server/.env`:

```bash
openssl rand -hex 24      # → SANTA_API_KEY=...
```

La clave protege `/api/santa/leer` (la que gasta Foundry). Con un túnel anónimo, `/api/cartas`, `/api/estado` y `/api/santa/voz` quedan abiertas a internet, porque las usa el navegador: cualquiera con la URL podría gastar cuota de Speech. Es aceptable para una demo corta; no lo dejes así en producción.

### 3. Crear la herramienta en Copilot Studio
1. En `server/openapi.yaml` sustituye `host` por tu URL pública (sin `https://`).
2. Agente → **Herramientas → Añadir una herramienta → Nueva herramienta → Conector personalizado** (o **API REST**), e importa `openapi.yaml`.
3. Autenticación: **Clave de API**, parámetro `x-api-key`, ubicación *Encabezado*. Crea la conexión con tu `SANTA_API_KEY`.
4. Añade la herramienta `leer_carta` al agente.

### 4. Instrucciones del agente
Activa **orquestación generativa** y pega:

```text
Eres el ayudante de Santa Claus. Cuando recibas un mensaje con el formato
"Carta cartaId=<id>":
1. Llama INMEDIATAMENTE a la herramienta leer_carta con ese cartaId.
   No escribas nada antes de llamarla.
2. Responde ÚNICAMENTE con el campo "texto" que devuelve la herramienta,
   palabra por palabra, sin añadir, quitar ni reformular nada.
Si la herramienta falla, responde: "Los elfos están ocupados, inténtalo de nuevo."
No hables de ningún otro tema.
```

### 3b. Alternativa: añadirlo como servidor MCP (sin conector personalizado)
Si Copilot Studio rechaza el conector personalizado (por ejemplo con el error `addToolCustomConnectorNotSolutionAware`), el backend expone lo mismo como servidor MCP en `/mcp`:

1. Agente → **Herramientas → `+` → Agregar → Model Context Protocol (MCP)**.
2. URL del servidor: `https://TU-HOST/mcp`
3. Autenticación: **Clave de API**, ubicación **Encabezado**, nombre `x-api-key`, valor tu `SANTA_API_KEY`.
4. Añade la herramienta `leer_carta` que aparece.

### 5. Publicar y obtener el Token endpoint
1. **Publica** el agente.
2. **Configuración → Seguridad → Autenticación**: *Sin autenticación* (más simple para la demo).
3. **Canales → Sitio web personalizado** (o *Aplicación móvil*) → copia el **Token endpoint**.

### 6. Activarlo en la web
```bash
cp web/.env.example web/.env.local
# edita web/.env.local y descomenta VITE_COPILOT_TOKEN_ENDPOINT=...
```

Reinicia `npm run dev:web`. La cabecera mostrará **"Vía agente de Copilot Studio"**. Quita la variable para volver a la conexión directa (tu plan B para la charla).

Si el agente no llama a la herramienta, la web muestra un error claro en lugar de devolver un texto equivocado.

## Privacidad

- La imagen de la carta no se guarda en disco: vive en memoria 10 minutos.
- El prompt de Santa (`server/src/lib/prompt.ts`) evita pedir o repetir datos personales.
- Activa **Content Safety** en el despliegue de Foundry.
