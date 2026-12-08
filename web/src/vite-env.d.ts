/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Token endpoint del agente de Copilot Studio. Si falta, la web llama directo al backend. */
  readonly VITE_COPILOT_TOKEN_ENDPOINT?: string;
  /** Base de Direct Line, solo si tu agente usa un dominio regional distinto */
  readonly VITE_DIRECTLINE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
