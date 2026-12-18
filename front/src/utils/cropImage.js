// Recadrage d'une image dans un carré, sur l'appareil de l'utilisateur (avant tout envoi).
// `image` = { file, width, height } ; `view` = { x, y, zoom } : centre de la zone visible, en pixels de l'image.

export const CROP_SIZE = 1080;            // taille par défaut : l'image recadrée fait 1080 × 1080 au plus
export const SEND_MAX  = 5 * 1024 * 1024; // même limite que le serveur
const MIN_SIDE = 400;                     // plus petite zone recadrable : en dessous, le résultat serait flou

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

// Dimensions de l'image, rotation de l'appareil photo comprise.
export const readSize = (file) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    URL.revokeObjectURL(url);
    resolve({ width: img.naturalWidth, height: img.naturalHeight });
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    reject(new Error('Cette image ne s\'ouvre pas. Choisissez-en une autre.'));
  };
  img.src = url;
});

// Trop grande : recadrage obligatoire. Une bande étroite (une ligne déjà découpée) reste entière,
// car un carré en couperait l'essentiel.
export const mustCrop = ({ file, width, height }) =>
  file.size > SEND_MAX || (Math.max(width, height) > CROP_SIZE && Math.min(width, height) >= MIN_SIDE);

export const maxZoom = ({ width, height }) => Math.max(1, Math.min(width, height) / MIN_SIDE);

// Côté de la zone visible, en pixels de l'image.
export const visibleSide = ({ width, height }, zoom) => Math.min(width, height) / zoom;

// Déplace et zoome : le point de l'image placé sous `from` se retrouve sous `to` (pixels d'écran depuis
// le centre du cadre, dont le côté à l'écran est `frame`). Le cadre ne sort jamais de l'image.
export const moveView = (image, view, frame, { from = [0, 0], to = from, zoom = view.zoom }) => {
  if (!frame) return view; // cadre pas encore mesuré
  const nextZoom = clamp(zoom, 1, maxZoom(image));
  const side = visibleSide(image, nextZoom);
  const before = visibleSide(image, view.zoom) / frame;
  const after = side / frame;
  const place = (center, size, axis) =>
    clamp(center + from[axis] * before - to[axis] * after, side / 2, size - side / 2);
  return { x: place(view.x, image.width, 0), y: place(view.y, image.height, 1), zoom: nextZoom };
};

// Découpe la zone visible en JPEG. Jamais agrandie : une petite zone donne une petite image.
export const cropImage = async (img, image, view) => {
  const side = visibleSide(image, view.zoom);
  const size = Math.min(CROP_SIZE, Math.round(side));
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff'; // fond des PNG transparents, sinon noir en JPEG
  context.fillRect(0, 0, size, size);
  context.imageSmoothingQuality = 'high';
  context.drawImage(img, view.x - side / 2, view.y - side / 2, side, side, 0, 0, size, size);
  const blob = await new Promise(resolve => { canvas.toBlob(resolve, 'image/jpeg', 0.9); });
  if (!blob) throw new Error('Recadrage impossible. Essayez avec une autre image.');
  return new File([blob], 'image.jpg', { type: 'image/jpeg' });
};
