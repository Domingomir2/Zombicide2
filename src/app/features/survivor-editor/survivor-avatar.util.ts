export async function compressSurvivorAvatar(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const side = Math.min(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('El navegador no pudo preparar el recorte de imagen.');

    for (const size of [160, 128, 96]) {
      canvas.width = size;
      canvas.height = size;
      context.fillStyle = '#0f172a';
      context.fillRect(0, 0, size, size);
      context.drawImage(
        bitmap,
        (bitmap.width - side) / 2,
        (bitmap.height - side) / 2,
        side,
        side,
        0,
        0,
        size,
        size,
      );
      for (const type of ['image/webp', 'image/jpeg']) {
        for (const quality of [0.82, 0.70, 0.58, 0.45]) {
          const data = canvas.toDataURL(type, quality);
          if (data.startsWith(`data:${type};`) && data.length < 80_000) return data;
        }
      }
    }
    throw new Error('La imagen no se pudo comprimir por debajo de 60 KB.');
  } finally {
    bitmap.close();
  }
}
