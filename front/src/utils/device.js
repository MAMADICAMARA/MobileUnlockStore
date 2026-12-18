// Adresse IP et appareil d'une ligne du journal, en clair. Le serveur enregistre les deux à chaque action.

const ROBOT = /headless|crawl|spider|[a-z]bot\/|\bbot\b|curl|wget|python|axios|node|postman/i;
const BROWSERS = [
  ['Edge', /\bEdg(e|A|iOS)?\//],
  ['Samsung Internet', /SamsungBrowser\//],
  ['Opera', /\b(OPR|OPiOS)\//],
  ['Firefox', /\b(Firefox|FxiOS)\//],
  ['Chrome', /\b(Chrome|CriOS)\//],
  ['Safari', /\bSafari\//],
];
const SYSTEMS = [
  ['iPhone', 'phone', /iPhone/],
  ['iPad', 'tablet', /iPad/],
  ['Android', 'phone', /Android.*Mobile/],
  ['Android', 'tablet', /Android/],
  ['Windows', 'computer', /Windows/],
  ['Mac', 'computer', /Macintosh/],
  ['Linux', 'computer', /Linux|CrOS/],
];

/** @returns {{ip:string, name:string, kind:'phone'|'tablet'|'computer'|'robot'|'server'|'unknown'}} */
export function describeDevice({ ip, userAgent } = {}) {
  const agent = String(userAgent || '');
  const address = String(ip || '').replace(/^::ffff:(?=\d)/i, ''); // IPv4 écrite à la façon IPv6
  if (!address && !agent) return { ip: '—', name: 'Serveur (aucun appareil)', kind: 'server' };

  const system = SYSTEMS.find(([, , pattern]) => pattern.test(agent));
  const isRobot = ROBOT.test(agent);
  const browser = isRobot ? 'Robot' : BROWSERS.find(([, pattern]) => pattern.test(agent))?.[0];
  const name = [browser, system?.[0]].filter(Boolean).join(' · ') || 'Appareil non reconnu';
  const isLocal = address === '::1' || address.startsWith('127.'); // navigateur et serveur sur la même machine
  return {
    ip: isLocal ? '127.0.0.1' : address || 'IP non enregistrée',
    name: isLocal ? `${name} (cet ordinateur)` : name,
    kind: isRobot ? 'robot' : system?.[1] || 'unknown',
  };
}
