const MAX_BACKGROUND_IMAGE_DIMENSION = 1200;
const MAX_BACKGROUND_IMAGE_BYTES = 250 * 1024;
const MIN_BACKGROUND_IMAGE_DIMENSION = 256;
const BACKGROUND_IMAGE_QUALITY = 0.78;

const base64ByteLength = (dataUrl: string): number => {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return base64.length * 3 / 4 - padding;
};

export async function compressBoardBackgroundImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecciona un archivo de imagen válido.');
  }

  const objectUrl = URL.createObjectURL(file);
  const image = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
      image.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }

  if (!image.naturalWidth || !image.naturalHeight) {
    throw new Error('La imagen seleccionada no tiene dimensiones válidas.');
  }

  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No se pudo preparar la imagen para el tablero.');

  let scale = Math.min(
    1,
    MAX_BACKGROUND_IMAGE_DIMENSION / Math.max(image.naturalWidth, image.naturalHeight),
  );
  let dataUrl = '';

  while (true) {
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    dataUrl = canvas.toDataURL('image/webp', BACKGROUND_IMAGE_QUALITY);
    if (!dataUrl.startsWith('data:image/webp;')) {
      dataUrl = canvas.toDataURL('image/jpeg', BACKGROUND_IMAGE_QUALITY);
    }
    if (base64ByteLength(dataUrl) <= MAX_BACKGROUND_IMAGE_BYTES) return dataUrl;
    if (Math.max(canvas.width, canvas.height) <= MIN_BACKGROUND_IMAGE_DIMENSION) break;

    scale *= 0.85;
  }

  throw new Error('La imagen no se pudo comprimir por debajo de 250 KB.');
}
