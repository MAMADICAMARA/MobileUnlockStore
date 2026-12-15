'use strict';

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

// Chemins où l'identifiant suit directement le premier segment.
const ID_PATH = /^\/(?:embed|shorts|live|v|video)\/([^/]+)/;

/**
 * Extrait l'identifiant d'une vidéo depuis un lien YouTube.
 * L'hôte est comparé à une liste exacte : « youtube.com.exemple.net » est refusé.
 * @returns {string|null} identifiant de 11 caractères, ou null si le lien n'est pas reconnu
 */
const extractYoutubeId = (link) => {
  if (typeof link !== 'string') return null;
  const text = link.trim();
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

module.exports = { extractYoutubeId, VIDEO_ID };
