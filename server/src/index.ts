import "dotenv/config";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import multer from "multer";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import crypto from "node:crypto";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

import {
  CartasLlenas,
  cartaLeida,
  guardarCarta,
  marcarLeida,
  obtenerCarta,
} from "./lib/cartas.js";
import { tipoDeImagen } from "./lib/imagen.js";
import { leerCarta, visionConfigured } from "./lib/vision.js";
import { santaSpeak, speechConfigured } from "./lib/tts.js";
import { manejarMcp, metodoNoPermitido } from "./mcp.js";

// Tanto src/ como dist/ cuelgan de server/, así que las rutas relativas valen en ambos
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3001;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 }, // 8 MB
  fileFilter: (_req, file, cb) => {
    if (/^image\/(png|jpe?g|webp|gif)$/.test(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Solo se admiten imágenes PNG, JPG, WEBP o GIF"));
    }
  },
});

// Detrás de un proxy (Azure Container Apps, nginx…) define TRUST_PROXY=1 para
// que el rate limit use la IP real del cliente y no la del proxy.
if (process.env.TRUST_PROXY) {
  const n = Number(process.env.TRUST_PROXY);
  app.set("trust proxy", Number.isNaN(n) ? process.env.TRUST_PROXY : n);
}

app.disable("x-powered-by");
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        // El navegador habla con Direct Line y con el token endpoint (https)
        connectSrc: ["'self'", "https:"],
        mediaSrc: ["'self'", "blob:", "data:"],
        imgSrc: ["'self'", "data:", "blob:"],
        // En local se sirve por http: no se fuerza el salto a https
        upgradeInsecureRequests:
          process.env.NODE_ENV === "production" ? [] : null,
      },
    },
  })
);

app.use(express.json({ limit: "100kb" }));

const limitar = (max: number) =>
  rateLimit({
    windowMs: 60 * 1000,
    limit: max,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Demasiadas peticiones, espera un momento" },
  });

/**
 * Protección opcional: si defines SANTA_API_KEY, la herramienta
 * /api/santa/leer (la que llama Copilot Studio y gasta Foundry) exige la
 * cabecera "x-api-key". Las rutas que usa el navegador no la llevan.
 */
function claveValida(recibida: string | undefined, esperada: string): boolean {
  if (!recibida) return false;
  // Se comparan hashes: misma longitud siempre y tiempo constante
  const h = (v: string) => crypto.createHash("sha256").update(v).digest();
  return crypto.timingSafeEqual(h(recibida), h(esperada));
}

function requireApiKey(req: Request, res: Response, next: NextFunction): void {
  const key = process.env.SANTA_API_KEY;
  if (!key) {
    // En producción nunca se deja abierta por olvido (el arranque ya lo impide)
    next();
    return;
  }
  if (claveValida(req.get("x-api-key"), key)) {
    next();
    return;
  }
  res.status(401).json({ error: "API key no válida" });
}

app.get("/api/estado", (_req, res) => {
  res.json({
    foundry: visionConfigured() ? "configurado" : "simulado",
    speech: speechConfigured() ? "configurado" : "simulado",
  });
});

const MAX_TEXTO_CARTA = 3000;

// 1) Enviar la carta -> cartaId (solo en memoria, 10 min). Dos formas:
//    - multipart con el campo "carta" (imagen)
//    - JSON { "texto": "..." } (carta pegada como texto)
app.post("/api/cartas", limitar(20), upload.single("carta"), (req, res) => {
  try {
    if (req.file) {
      // Se usa el tipo real (por los bytes), no el que declara el cliente
      const mimeType = tipoDeImagen(req.file.buffer);
      if (!mimeType) {
        res.status(400).json({ error: "El archivo no es una imagen válida" });
        return;
      }
      const cartaId = guardarCarta({
        tipo: "imagen",
        buffer: req.file.buffer,
        mimeType,
      });
      res.json({ cartaId });
      return;
    }
  } catch (err) {
    if (err instanceof CartasLlenas) {
      res.status(503).json({ error: "Santa está muy ocupado, inténtalo en unos minutos" });
      return;
    }
    throw err;
  }

  const texto = typeof req.body?.texto === "string" ? req.body.texto.trim() : "";
  if (!texto) {
    res.status(400).json({ error: "Envía una imagen ('carta') o un 'texto'" });
    return;
  }
  if (texto.length > MAX_TEXTO_CARTA) {
    res
      .status(400)
      .json({ error: `La carta es demasiado larga (máximo ${MAX_TEXTO_CARTA} caracteres)` });
    return;
  }
  try {
    res.json({ cartaId: guardarCarta({ tipo: "texto", texto }) });
  } catch (err) {
    if (err instanceof CartasLlenas) {
      res.status(503).json({ error: "Santa está muy ocupado, inténtalo en unos minutos" });
      return;
    }
    throw err;
  }
});

// 1b) ¿Ha ejecutado ya alguien "leer_carta" para esta carta? (solo un booleano)
app.get("/api/cartas/:id/estado", (req, res) => {
  res.json({ leida: cartaLeida(req.params.id) });
});

// 2) Leer la carta -> texto de Santa  (esta es la herramienta "leer_carta")
app.post("/api/santa/leer", limitar(30), requireApiKey, async (req, res) => {
  try {
    const carta = obtenerCarta(req.body?.cartaId);
    if (!carta) {
      res
        .status(404)
        .json({ error: "Carta no encontrada o caducada. Súbela otra vez." });
      return;
    }
    const { texto, mock } = await leerCarta(carta);
    marcarLeida(req.body?.cartaId);
    res.json({ texto, mock });
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: "No se pudo leer la carta, inténtalo de nuevo" });
  }
});

// 3) Texto -> voz de Santa (MP3)
// (la llama el navegador, así que no lleva API key)
app.post("/api/santa/voz", limitar(20), async (req, res) => {
  const texto = String(req.body?.texto ?? "").trim();
  if (!texto) {
    res.status(400).json({ error: "Falta 'texto'" });
    return;
  }
  if (texto.length > 2000) {
    res.status(400).json({ error: "Texto demasiado largo" });
    return;
  }
  if (!speechConfigured()) {
    // El front usa la voz del navegador como sustituto
    res.status(503).json({ error: "Speech sin configurar", mock: true });
    return;
  }
  try {
    const mp3 = await santaSpeak(texto);
    res.type("audio/mpeg").send(mp3);
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: "No se pudo generar la voz, inténtalo de nuevo" });
  }
});

// Servidor MCP para Copilot Studio (Agregar → Model Context Protocol).
// Protegido con la misma x-api-key que /api/santa/leer.
app.post("/mcp", limitar(60), requireApiKey, manejarMcp);
app.get("/mcp", requireApiKey, metodoNoPermitido);
app.delete("/mcp", requireApiKey, metodoNoPermitido);

// Descripción OpenAPI para el conector de Copilot Studio
app.get("/openapi.yaml", (_req, res) => {
  res.type("text/yaml").sendFile(path.join(__dirname, "..", "openapi.yaml"));
});

// En producción sirve también la web compilada
const dist = path.join(__dirname, "..", "..", "web", "dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get("*", (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

// Errores (p. ej. archivo no válido o demasiado grande)
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  res.status(400).json({ error: mensajeDe(err) });
});

function mensajeDe(err: unknown): string {
  return err instanceof Error ? err.message : "Error desconocido";
}

if (process.env.NODE_ENV === "production" && !process.env.SANTA_API_KEY) {
  console.error("Falta SANTA_API_KEY: en producción /mcp y /api/santa/leer no pueden quedar abiertas");
  process.exit(1);
}

app.listen(PORT, () => {
  console.log(`Santa backend en http://localhost:${PORT}`);
  console.log(`  Foundry: ${visionConfigured() ? "configurado" : "SIMULADO"}`);
  console.log(`  Speech:  ${speechConfigured() ? "configurado" : "SIMULADO"}`);
});
