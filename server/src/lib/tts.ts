const escapeXml = (s: string): string =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/**
 * Deja solo texto locutable: sin emojis, marcas de cita ni markdown.
 * Se aplica siempre justo antes de sintetizar, venga el texto de donde venga.
 */
export function limpiarParaVoz(texto: string): string {
  return texto
    .replace(/\[CIT:[^\]]*\]/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(
      /[\p{Extended_Pictographic}\p{Emoji_Presentation}\p{Regional_Indicator}\u200d\ufe0f\u20e3]/gu,
      ""
    )
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/[*`~]+/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([!?.,])/g, "$1")
    .trim();
}

export function speechConfigured(): boolean {
  return Boolean(
    process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION
  );
}

/** Construye el SSML de Santa: voz grave, lenta y con pausas en la risa. */
export function buildSsml(texto: string): string {
  const voz = process.env.AZURE_SPEECH_VOICE || "es-ES-ArnauNeural";
  const pitch = process.env.AZURE_SPEECH_PITCH || "-30%";
  const rate = process.env.AZURE_SPEECH_RATE || "-12%";

  const cuerpo = escapeXml(limpiarParaVoz(texto))
    // "Jo, jo, jo" con pausas entre cada "jo"
    .replace(
      /¡?\s*jo,?\s*jo,?\s*jo\s*!?/i,
      '¡Jo, <break time="250ms"/> jo, <break time="250ms"/> jo!<break time="500ms"/>'
    )
    // pausa tras las frases para que suene a cuento
    .replace(/([.!?])\s+/g, '$1<break time="350ms"/> ');

  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="es-ES">
  <voice name="${voz}">
    <prosody pitch="${pitch}" rate="${rate}">${cuerpo}</prosody>
  </voice>
</speak>`;
}

/** Devuelve un Buffer MP3 con la voz de Santa. */
export async function santaSpeak(texto: string): Promise<Buffer> {
  const { AZURE_SPEECH_KEY, AZURE_SPEECH_REGION } = process.env;
  if (!AZURE_SPEECH_KEY || !AZURE_SPEECH_REGION) {
    throw new Error("Speech sin configurar");
  }

  const res = await fetch(
    `https://${AZURE_SPEECH_REGION}.tts.speech.microsoft.com/cognitiveservices/v1`,
    {
      method: "POST",
      headers: {
        "Ocp-Apim-Subscription-Key": AZURE_SPEECH_KEY,
        "Content-Type": "application/ssml+xml",
        "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
        "User-Agent": "santa-app",
      },
      body: buildSsml(texto),
    }
  );

  if (!res.ok) {
    console.error(`Speech ${res.status}: ${await res.text()}`);
    throw new Error(`Speech respondió ${res.status}`);
  }
  return Buffer.from(await res.arrayBuffer());
}
