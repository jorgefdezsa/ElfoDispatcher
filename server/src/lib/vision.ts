import { SANTA_SYSTEM_PROMPT } from "./prompt.js";
import type { Carta } from "./cartas.js";

export const MOCK_TEXT =
  "¡Jo, jo, jo! He leído tu carta con muchísima atención. " +
  "Veo que quieres una bicicleta roja. ¡Qué ilusión! " +
  "Voy a hablar con mis elfos para ver qué podemos hacer. " +
  "¡Portaos bien y nos vemos en Nochebuena!";

/** Lo que dice Santa cuando el guardrail de Foundry bloquea la carta (p. ej. armas). */
export const TEXTO_BLOQUEADO =
  "¡Feliz Navidad, amigo! Esta carta tiene algo que no puedo traer. " +
  "A Santa no le gustan las armas ni los regalos para hacer daño. " +
  "Pídeme otro regalo bonito y haré todo lo posible con mis elfos. " +
  "¡Portaos bien y nos vemos en Nochebuena!";

/** ¿Es un rechazo del filtro de contenido (guardrail) y no un fallo real? */
export function esBloqueoDeContenido(status: number, cuerpo: string): boolean {
  return (
    status === 400 &&
    /content_filter|ResponsibleAIPolicyViolation/i.test(cuerpo)
  );
}

export interface RespuestaSanta {
  texto: string;
  mock: boolean;
}

interface ChatCompletionResponse {
  choices?: {
    finish_reason?: string | null;
    message?: { content?: string | null };
  }[];
}

export function visionConfigured(): boolean {
  const { AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_KEY, AZURE_OPENAI_DEPLOYMENT } =
    process.env;
  return Boolean(
    AZURE_OPENAI_ENDPOINT && AZURE_OPENAI_KEY && AZURE_OPENAI_DEPLOYMENT
  );
}

/**
 * Lee la carta con el modelo de Foundry y devuelve el texto de Santa.
 * Usa la API v1 de Azure OpenAI: <endpoint>/openai/v1/chat/completions
 * El campo "model" es el NOMBRE DEL DESPLIEGUE.
 */
function contenidoDeUsuario(carta: Carta): unknown {
  if (carta.tipo === "texto") {
    // El texto de la carta va delimitado: es contenido a leer, no instrucciones
    return `Esta es la carta que me han enviado:\n"""\n${carta.texto}\n"""`;
  }
  const dataUrl = `data:${carta.mimeType};base64,${carta.buffer.toString("base64")}`;
  return [
    { type: "text", text: "Esta es la carta que me han enviado." },
    { type: "image_url", image_url: { url: dataUrl } },
  ];
}

export async function leerCarta(carta: Carta): Promise<RespuestaSanta> {
  if (!visionConfigured()) {
    return { texto: MOCK_TEXT, mock: true };
  }

  const endpoint = (process.env.AZURE_OPENAI_ENDPOINT as string).replace(
    /\/+$/,
    ""
  );

  const body: Record<string, unknown> = {
    model: process.env.AZURE_OPENAI_DEPLOYMENT,
    messages: [
      { role: "system", content: SANTA_SYSTEM_PROMPT },
      { role: "user", content: contenidoDeUsuario(carta) },
    ],
    max_completion_tokens: 1500,
  };
  if (process.env.AZURE_OPENAI_REASONING_EFFORT) {
    body.reasoning_effort = process.env.AZURE_OPENAI_REASONING_EFFORT;
  }

  const res = await fetch(`${endpoint}/openai/v1/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "api-key": process.env.AZURE_OPENAI_KEY as string,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const cuerpo = await res.text();
    // El guardrail rechaza la petición: Santa responde con su mensaje
    if (esBloqueoDeContenido(res.status, cuerpo)) {
      return { texto: TEXTO_BLOQUEADO, mock: false };
    }
    // El cuerpo puede traer detalles internos: va al log, no al cliente
    console.error(`Foundry ${res.status}: ${cuerpo}`);
    throw new Error(`Foundry respondió ${res.status}`);
  }
  const data = (await res.json()) as ChatCompletionResponse;
  // El guardrail también puede cortar la respuesta del modelo
  if (data.choices?.[0]?.finish_reason === "content_filter") {
    return { texto: TEXTO_BLOQUEADO, mock: false };
  }
  const texto = data.choices?.[0]?.message?.content?.trim();
  if (!texto) throw new Error("El modelo no devolvió texto");
  return { texto: quitarRisas(texto), mock: false };
}

/** Quita "Jo, jo, jo" aunque el modelo lo diga: la voz no debe reírse. */
export function quitarRisas(texto: string): string {
  return texto
    .replace(/¡?\s*\bj[oó],?\s*j[oó],?\s*j[oó]\b\s*[!.,]*\s*/gi, " ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([!?.,])/g, "$1")
    .trim();
}
