export type ModoServicio = "configurado" | "simulado";

export interface Estado {
  foundry: ModoServicio;
  speech: ModoServicio;
}

export interface RespuestaSanta {
  texto: string;
  /** true cuando el backend devuelve un texto de ejemplo (Foundry sin configurar) */
  mock: boolean;
}

export type Paso = "reposo" | "subiendo" | "leyendo" | "voz";

/** La carta se puede subir como imagen o pegar como texto. */
export type ModoCarta = "imagen" | "texto";

export const MAX_TEXTO_CARTA = 3000;
