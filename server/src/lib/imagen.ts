/**
 * Devuelve el tipo real de la imagen según sus primeros bytes, o null si no es
 * PNG, JPEG, WEBP ni GIF. El mimetype que declara el cliente no es fiable.
 */
export function tipoDeImagen(b: Buffer): string | null {
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    return "image/jpeg";
  }
  if (b.length >= 6) {
    const cab = b.subarray(0, 6).toString("latin1");
    if (cab === "GIF87a" || cab === "GIF89a") return "image/gif";
  }
  if (
    b.length >= 12 &&
    b.subarray(0, 4).toString("latin1") === "RIFF" &&
    b.subarray(8, 12).toString("latin1") === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}
