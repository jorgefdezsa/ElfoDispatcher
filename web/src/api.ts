import { pedirAlAgente } from "./copilot";
import type { Estado, RespuestaSanta } from "./types";

interface ErrorApi {
  error?: string;
}

async function jsonOrThrow<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & ErrorApi;
  if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
  return data;
}

/** 1) Sube la carta. Devuelve el cartaId. */
export async function subirCarta(file: File): Promise<string> {
  const form = new FormData();
  form.append("carta", file);
  const data = await jsonOrThrow<{ cartaId: string }>(
    await fetch("/api/cartas", { method: "POST", body: form })
  );
  return data.cartaId;
}

/** 1b) Envía la carta pegada como texto. Devuelve el cartaId. */
export async function subirTexto(texto: string): Promise<string> {
  const data = await jsonOrThrow<{ cartaId: string }>(
    await fetch("/api/cartas", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ texto }),
    })
  );
  return data.cartaId;
}

const TOKEN_ENDPOINT = import.meta.env.VITE_COPILOT_TOKEN_ENDPOINT?.trim();

/** true si la web está configurada para pasar por Copilot Studio */
export const usaCopilot = Boolean(TOKEN_ENDPOINT);

/**
 * 2) Pide el texto de Santa para esa carta.
 *
 * - Con VITE_COPILOT_TOKEN_ENDPOINT definido: habla con el agente de
 *   Copilot Studio, que llama a la herramienta leer_carta del backend.
 * - Sin él: llama directo al backend (modo directo).
 */
export async function pedirRespuestaSanta(
  cartaId: string
): Promise<RespuestaSanta> {
  if (TOKEN_ENDPOINT) {
    const texto = await pedirAlAgente(cartaId, {
      tokenEndpoint: TOKEN_ENDPOINT,
      directLineUrl: import.meta.env.VITE_DIRECTLINE_URL,
      herramientaEjecutada: async () =>
        (
          await jsonOrThrow<{ leida: boolean }>(
            await fetch(`/api/cartas/${encodeURIComponent(cartaId)}/estado`)
          )
        ).leida,
    });
    return { texto, mock: false };
  }
  return jsonOrThrow<RespuestaSanta>(
    await fetch("/api/santa/leer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cartaId }),
    })
  );
}

/**
 * 3) Convierte el texto en voz. Devuelve una URL de audio, o null si el
 * backend no tiene Speech configurado (entonces se usa la voz del navegador).
 */
export async function pedirVoz(texto: string): Promise<string | null> {
  const res = await fetch("/api/santa/voz", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ texto }),
  });
  if (res.status === 503) return null;
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as ErrorApi;
    throw new Error(data.error ?? `Error ${res.status}`);
  }
  return URL.createObjectURL(await res.blob());
}

export async function estado(): Promise<Estado> {
  return jsonOrThrow<Estado>(await fetch("/api/estado"));
}
