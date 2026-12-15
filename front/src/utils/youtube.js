// Même règle que back/utils/youtube.js. Sert uniquement à l'aperçu du formulaire admin :
// c'est le serveur qui valide le lien à l'enregistrement.
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'studio.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

const ID_PATH = /^\/(?:embed|shorts|live|v|video)\/([^/]+)/;

export const extractYoutubeId = (link) => {
  const text = (link || '').trim();
  if (!text || text.length > 2048) return null;

  let url;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }

  let id = null;
  if (url.hostname === 'youtu.be') {
    id = url.pathname.split('/')[1];
  } else if (YOUTUBE_HOSTS.has(url.hostname)) {
    id = url.searchParams.get('v') || url.pathname.match(ID_PATH)?.[1];
  }

  return VIDEO_ID.test(id || '') ? id : null;
};

export const youtubeThumbnail = (id) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
// Miniature choisie par l'admin, sinon celle de YouTube.
export const tutorialThumbnail = ({ thumbnailUrl, youtubeId }) => thumbnailUrl || youtubeThumbnail(youtubeId);
export const youtubeWatchUrl = (id) => `https://www.youtube.com/watch?v=${id}`;
export const youtubeEmbedUrl = (id) => `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;
