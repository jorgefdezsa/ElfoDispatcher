import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, DragEvent } from "react";
import {
  estado,
  pedirRespuestaSanta,
  pedirVoz,
  subirCarta,
  subirTexto,
  usaCopilot,
} from "./api";
import { MAX_TEXTO_CARTA } from "./types";
import type { Estado, ModoCarta, Paso } from "./types";

const MENSAJES: Record<Paso, string> = {
  reposo: "",
  subiendo: "Mandando la carta al Polo Norte…",
  leyendo: "Santa está leyendo tu carta…",
  voz: "Santa se aclara la garganta…",
};

// Voz del navegador, por si Azure Speech no está configurado
function hablarConNavegador(texto: string): void {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(texto);
  u.lang = "es-ES";
  u.pitch = 0.4;
  u.rate = 0.85;
  window.speechSynthesis.speak(u);
}

export default function App() {
  const [modo, setModo] = useState<ModoCarta>("imagen");
  const [cartaTexto, setCartaTexto] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [paso, setPaso] = useState<Paso>("reposo");
  const [texto, setTexto] = useState("");
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [info, setInfo] = useState<Estado | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    estado()
      .then(setInfo)
      .catch(() => setInfo(null));
  }, []);

  // Vista previa de la imagen (se libera la URL al cambiar o desmontar)
  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // Reproduce el audio al llegar y libera la URL anterior
  useEffect(() => {
    if (!audioUrl) return;
    void audioRef.current?.play().catch(() => {});
    return () => URL.revokeObjectURL(audioUrl);
  }, [audioUrl]);

  function elegir(f: File | undefined): void {
    if (!f) return;
    window.speechSynthesis?.cancel();
    setFile(f);
    setTexto("");
    setAudioUrl(null);
    setError("");
  }

  const listo =
    modo === "imagen" ? file !== null : cartaTexto.trim().length > 0;

  async function enviar(): Promise<void> {
    if (!listo) return;
    window.speechSynthesis?.cancel();
    setError("");
    setTexto("");
    setAudioUrl(null);
    try {
      setPaso("subiendo");
      const cartaId =
        modo === "imagen" && file
          ? await subirCarta(file)
          : await subirTexto(cartaTexto.trim());

      setPaso("leyendo");
      // En modo Copilot, el agente es quien llama al backend para leer la carta
      const { texto: respuesta } = await pedirRespuestaSanta(cartaId);
      setTexto(respuesta);

      setPaso("voz");
      const url = await pedirVoz(respuesta);
      if (url) setAudioUrl(url);
      else hablarConNavegador(respuesta);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Algo ha fallado");
    } finally {
      setPaso("reposo");
    }
  }

  function repetir(): void {
    const audio = audioRef.current;
    if (audioUrl && audio) {
      audio.currentTime = 0;
      void audio.play();
    } else if (texto) {
      hablarConNavegador(texto);
    }
  }

  const ocupado = paso !== "reposo";
  const simulado =
    info !== null && (info.foundry === "simulado" || info.speech === "simulado");

  return (
    <main className="app">
      <header>
        <h1>🎅 Santa lee tu carta</h1>
        <p>Sube una foto de tu carta y Santa te responderá con su voz.</p>
        <small className="modo">
          {usaCopilot ? "Vía agente de Copilot Studio" : "Conexión directa a Foundry"}
        </small>
      </header>

      {simulado && (
        <p className="aviso" role="status">
          Modo de pruebas:{" "}
          {info.foundry === "simulado" &&
            "respuesta de ejemplo (Foundry sin configurar). "}
          {info.speech === "simulado" &&
            "voz del navegador (Speech sin configurar)."}
        </p>
      )}

      <div className="pestanas" role="tablist" aria-label="Cómo enviar la carta">
        {(["imagen", "texto"] as const).map((m) => (
          <button
            key={m}
            role="tab"
            aria-selected={modo === m}
            className={modo === m ? "pestana activa" : "pestana"}
            onClick={() => setModo(m)}
            disabled={ocupado}
          >
            {m === "imagen" ? "📷 Subir imagen" : "✏️ Pegar texto"}
          </button>
        ))}
      </div>

      {modo === "imagen" ? (
        <label
          className="zona"
          onDragOver={(e: DragEvent<HTMLLabelElement>) => e.preventDefault()}
          onDrop={(e: DragEvent<HTMLLabelElement>) => {
            e.preventDefault();
            elegir(e.dataTransfer.files[0]);
          }}
        >
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            onChange={(e: ChangeEvent<HTMLInputElement>) =>
              elegir(e.target.files?.[0])
            }
            disabled={ocupado}
          />
          {preview ? (
            <img src={preview} alt="Vista previa de tu carta" />
          ) : (
            <span>Arrastra aquí tu carta o pulsa para elegir una imagen</span>
          )}
        </label>
      ) : (
        <div className="texto-carta">
          <textarea
            value={cartaTexto}
            onChange={(e: ChangeEvent<HTMLTextAreaElement>) =>
              setCartaTexto(e.target.value)
            }
            maxLength={MAX_TEXTO_CARTA}
            rows={8}
            placeholder="Querido Santa: este año me he portado muy bien y me gustaría…"
            aria-label="Texto de la carta"
            disabled={ocupado}
          />
          <small>
            {cartaTexto.length}/{MAX_TEXTO_CARTA}
          </small>
        </div>
      )}

      <button className="boton" onClick={enviar} disabled={!listo || ocupado}>
        {ocupado ? MENSAJES[paso] : "Enviar a Santa"}
      </button>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {texto && (
        <section className="respuesta" aria-live="polite">
          <h2>Santa dice:</h2>
          <p>{texto}</p>
          {audioUrl && <audio ref={audioRef} src={audioUrl} controls />}
          <button className="secundario" onClick={repetir}>
            🔁 Volver a escuchar
          </button>
        </section>
      )}
    <img
      className={`reno${texto ? " reno--oculto" : ""}`}
      src="/reno.gif"
      alt=""
      aria-hidden="true"
    />
    </main>
  );
}
