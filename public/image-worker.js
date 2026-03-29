self.onmessage = async (event) => {
  const { id, file, maxDim = 1920, quality = 0.7 } = event.data;

  try {
    if (!file.type.startsWith('image/')) {
      self.postMessage({ id, ok: true, file });
      return;
    }

    const bitmap = await createImageBitmap(file);
    let { width, height } = bitmap;
    const ratio = Math.min(1, maxDim / Math.max(width, height));
    width = Math.round(width * ratio);
    height = Math.round(height * ratio);

    if (typeof OffscreenCanvas === 'undefined') {
      self.postMessage({ id, ok: true, file });
      return;
    }

    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, width, height);

    const compressed = await canvas.convertToBlob({ type: 'image/jpeg', quality });
    const outFile = new File([compressed], file.name.replace(/\.[^.]+$/, '.jpg'), {
      type: 'image/jpeg',
      lastModified: Date.now()
    });

    self.postMessage({ id, ok: true, file: outFile });
  } catch (error) {
    self.postMessage({ id, ok: false, error: String(error) });
  }
};
