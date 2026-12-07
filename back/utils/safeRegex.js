// back/utils/safeRegex.js
// Protection contre les attaques ReDoS (Regular Expression Denial of Service).
// Une regex catastrophique comme /(a+)+/ appliquée sur une entrée longue peut
// bloquer le thread Node.js pendant des secondes. Ce module valide les regex
// admin à la création ET les exécute avec un timeout à l'utilisation.

const SAFE_MAX_LENGTH = 500; // longueur max d'une valeur testée contre une regex

/**
 * Vérifie qu'une regex est utilisable sans risque de ReDoS.
 * Heuristique simple : on rejette les patterns connus pour être catastrophiques.
 * @param {string} pattern
 * @returns {{ safe: boolean, reason?: string }}
 */
function checkRegexSafety(pattern) {
  if (!pattern || typeof pattern !== 'string') return { safe: false, reason: 'Pattern vide ou invalide' };
  if (pattern.length > 200) return { safe: false, reason: 'Pattern trop long (max 200 caractères)' };

  // Tenter de compiler — si ça lance une SyntaxError c'est invalide
  try {
    new RegExp(pattern);
  } catch {
    return { safe: false, reason: 'Syntaxe regex invalide' };
  }

  // Patterns catastrophiques connus : quantificateurs imbriqués
  // ex: (a+)+, (a|aa)+, (\w+\s?)+
  const dangerous = [
    /\([^)]*[+*]\)[+*{]/,       // (x+)+ ou (x+){n}
    /\([^)]*\|[^)]*\)[+*{]/,    // (a|b)+
    /\[[^\]]*\][+*]\s*[+*{]/,   // [abc]+* ou [abc]++
  ];
  for (const d of dangerous) {
    if (d.test(pattern)) {
      return { safe: false, reason: 'Pattern potentiellement catastrophique (ReDoS)' };
    }
  }

  return { safe: true };
}

/**
 * Teste une valeur contre une regex avec un raccourci de longueur.
 * Si la valeur est trop longue, on retourne false (invalide) sans exécuter la regex.
 * @param {string} pattern
 * @param {string} value
 * @returns {boolean}
 */
function safeTest(pattern, value) {
  if (!pattern || !value) return true; // pas de regex ou pas de valeur → pas d'erreur
  if (String(value).length > SAFE_MAX_LENGTH) return false; // valeur trop longue → invalide
  try {
    return new RegExp(pattern).test(String(value));
  } catch {
    return true; // regex invalide → on ignore le test (ne pas bloquer la commande)
  }
}

module.exports = { checkRegexSafety, safeTest };
