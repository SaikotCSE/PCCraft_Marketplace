// shrinkImage — a photo small enough to send.
//
// Phones take pictures of 5 MB and more, which takes long to upload on a
// mobile connection, and the shop shows them at 1600 pixels anyway.
const MAX_SIDE = 2000;
const SMALL = 500_000; // bytes; not worth the effort

const draw = (bitmap) => {
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
};

/**
 * @param {File} file
 * @returns {Promise<File>} a smaller file, or the same one if that isn't possible
 */
export const shrinkImage = async (file) => {
  if (file.size < SMALL) return file;
  try {
    const bitmap = await createImageBitmap(file); // turned upright
    const canvas = draw(bitmap);
    bitmap.close();
    // JPEG has no transparency.
    const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
    const blob = await new Promise((done) => canvas.toBlob(done, type, 0.9));
    // Browsers that can't write WebP answer with a PNG.
    if (blob?.type !== type || blob.size >= file.size) return file;
    const extension = type === 'image/jpeg' ? '.jpg' : '.webp';
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + extension, { type });
  } catch {
    return file; // the API says what is wrong with it
  }
};

export default shrinkImage;
