'use strict';
// Lecture du code source pour les règles qu'aucun test d'exécution ne voit (pages du site, fichiers oubliés).

const fs = require('fs');
const path = require('path');
const { parse } = require('@babel/parser');
const traverse = require('@babel/traverse').default;

const BACK = path.resolve(__dirname, '../..');
const FRONT = path.resolve(BACK, '../front');
const SRC = path.join(FRONT, 'src');

function filesOf(dir, { skip = [], ext = /\.jsx?$/ } = {}) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return skip.includes(entry.name) ? [] : filesOf(full, { skip, ext });
    return ext.test(entry.name) ? [full] : [];
  });
}

const cache = new Map();
function astOf(file) {
  if (!cache.has(file)) {
    cache.set(file, parse(fs.readFileSync(file, 'utf8'), { sourceType: 'unambiguous', plugins: ['jsx'], errorRecovery: false }));
  }
  return cache.get(file);
}

const nameOf = (file) => path.relative(path.resolve(BACK, '..'), file).replace(/\\/g, '/');
const at = (file, node) => `${nameOf(file)}:${node.loc.start.line}`;

/** Texte d'une chaîne ou d'un modèle ; chaque ${…} devient « :x ». null si ce n'est pas un texte. */
function textOf(node) {
  if (!node) return null;
  if (node.type === 'JSXExpressionContainer') return textOf(node.expression);
  if (node.type === 'StringLiteral') return node.value;
  if (node.type === 'TemplateLiteral') return node.quasis.map((q, i) => q.value.cooked + (i < node.expressions.length ? ':x' : '')).join('');
  return null;
}

/** Classes CSS possibles d'un attribut className : toutes les branches, constantes du fichier comprises. « ? » = valeur inconnue. */
function classesOf(node, scope, seen = new Set()) {
  if (!node || seen.has(node)) return '';
  seen.add(node);
  const read = (child) => classesOf(child, scope, seen);
  switch (node.type) {
    case 'StringLiteral': return node.value;
    case 'JSXExpressionContainer': return read(node.expression);
    case 'TemplateLiteral': return [...node.quasis.map((q) => q.value.cooked), ...node.expressions.map(read)].join(' ');
    case 'ConditionalExpression': return `${read(node.consequent)} ${read(node.alternate)}`;
    case 'LogicalExpression':
    case 'BinaryExpression': return `${read(node.left)} ${read(node.right)}`;
    case 'Identifier': {
      const binding = scope.getBinding(node.name);
      return binding && binding.path.node.init ? read(binding.path.node.init) : ' ?';
    }
    default: return ' ?';
  }
}

/** Charge un petit module du site (sans interface) pour comparer ses règles à celles du serveur. */
function loadFront(relative) {
  const file = path.resolve(SRC, relative.endsWith('.js') ? relative : `${relative}.js`);
  const names = [];
  const code = fs.readFileSync(file, 'utf8')
    .replace(/^import \{([^}]+)\} from '([^']+)';?$/gm, (_, list, from) => (from.startsWith('.')
      ? `const {${list}} = __load(${JSON.stringify(path.resolve(path.dirname(file), from))});`
      : `const {${list}} = __icons;`))
    .replace(/^export (async function|function|const) (\w+)/gm, (_, kind, name) => { names.push(name); return `${kind} ${name}`; });
  const load = (target) => loadFront(path.relative(SRC, target));
  const icons = new Proxy({}, { get: (_, name) => String(name) });
  // Sans danger : n'exécute que les fichiers du projet, jamais une donnée reçue.
  return new Function('__load', '__icons', `${code}\nreturn { ${names.join(', ')} };`)(load, icons);
}

module.exports = { BACK, FRONT, SRC, filesOf, astOf, traverse, nameOf, at, textOf, classesOf, loadFront };
