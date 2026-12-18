'use strict';
// Règles de construction du projet. Chaque test correspond à une faille de la revue du 16/12/2026
// qui venait d'un oubli entre deux fichiers : il échoue dès que l'oubli se reproduit.

const fs = require('fs');
const path = require('path');
const { BACK, FRONT, SRC, filesOf, astOf, traverse, at, nameOf, textOf, classesOf, loadFront } = require('../helpers/source');

const backFiles = filesOf(BACK, { skip: ['node_modules', 'tests', '__mocks__', 'coverage'] });
const frontFiles = filesOf(SRC);
const read = (file) => fs.readFileSync(file, 'utf8');
const json = (file) => JSON.parse(read(file));
const none = (problems) => expect(problems).toEqual([]);

describe('argent', () => {
  test('seul services/wallet.js modifie un solde', () => {
    const problems = [];
    const isBalance = (key) => key && (key.name === 'balance' || key.value === 'balance');
    for (const file of backFiles.filter((f) => !f.endsWith(path.join('services', 'wallet.js')))) {
      traverse(astOf(file), {
        AssignmentExpression({ node }) {
          if (node.left.type === 'MemberExpression' && isBalance(node.left.property)) problems.push(at(file, node));
        },
        ObjectProperty({ node }) {
          const operator = node.key.name || node.key.value;
          if (!['$inc', '$set', '$mul'].includes(operator) || node.value.type !== 'ObjectExpression') return;
          if (node.value.properties.some((p) => isBalance(p.key))) problems.push(at(file, node));
        },
      });
    }
    none(problems);
  });

  test('seul services/wallet.js écrit dans le journal des mouvements', () => {
    // walletRecovery.js note seulement qu'une ligne a été contrôlée.
    none(backFiles.filter((f) => !/services[\\/]wallet(Recovery)?\.js$/.test(f))
      .filter((f) => /BalanceMovement\.(create|insertMany|update\w*|delete\w*|findOneAnd\w*|bulkWrite)|new BalanceMovement/.test(read(f))).map(nameOf));
  });

  test('un statut « Remboursé » ou « Annulé » ne s\'écrit que dans services/refunds.js', () => {
    const problems = [];
    for (const file of backFiles.filter((f) => !/services[\\/]refunds\.js$|[\\/]scripts[\\/]/.test(f))) {
      traverse(astOf(file), {
        ObjectProperty({ node }) {
          if ((node.key.name || node.key.value) !== '$set' || node.value.type !== 'ObjectExpression') return;
          const status = node.value.properties.find((p) => p.key && p.key.name === 'status');
          const value = status && (status.value.value || (status.value.property && status.value.property.name));
          if (['Remboursé', 'Annulé', 'REFUNDED', 'CANCELLED'].includes(value)) problems.push(at(file, node));
        },
      });
    }
    none(problems);
  });

  test('la page de commande et la recharge admin envoient une clé contre les doublons', () => {
    for (const page of ['components/ServiceModal.jsx', 'pages/admin/AdminRechargeUserPage.jsx']) {
      expect(read(path.join(SRC, page))).toMatch(/idempotencyKey/);
    }
  });
});

describe('le site et le serveur parlent la même langue', () => {
  const { TRANSITIONS } = require('../../services/orderStatus');
  const { ENGINE_STATES, LOCAL_STATUS } = require('../../services/providers/core/states');

  test('les statuts proposés à l\'admin sont ceux que le serveur accepte', () => {
    const { NEXT_STATUSES } = loadFront('utils/orderDecision');
    expect(Object.keys(NEXT_STATUSES).sort()).toEqual(Object.keys(TRANSITIONS).sort());
    for (const [from, to] of Object.entries(TRANSITIONS)) expect([...NEXT_STATUSES[from]].sort()).toEqual([...to].sort());
  });

  test('chaque statut enregistré a son affichage', () => {
    const { ORDER_STATUSES, orderStatus } = loadFront('utils/orderStatus');
    expect([...ORDER_STATUSES].sort()).toEqual(Object.values(LOCAL_STATUS).sort());
    for (const status of Object.values(LOCAL_STATUS)) expect(orderStatus({ status }).label).toBe(status);
    expect(orderStatus({ status: 'Nouveau statut' }).label).toBe('Nouveau statut');
  });

  test('aucune action fournisseur sur une commande terminée, annulée ou remboursée', () => {
    const { providerActions } = loadFront('utils/providerActions');
    for (const status of ['Terminé', 'Annulé', 'Remboursé']) {
      for (const providerState of ENGINE_STATES) expect(Object.values(providerActions({ status, providerState }))).not.toContain(true);
    }
    expect(providerActions({ status: 'En cours', providerState: 'unknown' })).toMatchObject({ check: true, retry: false, refund: false });
    expect(providerActions({ status: 'Rejeté', providerState: 'rejected' })).toMatchObject({ retry: false, refund: true });
  });

  test('le formulaire de commande suit les règles de contrôle du serveur', () => {
    const { orderForm, initialValues, formError } = loadFront('utils/orderForm');
    const { catalogRules, serviceRules, fieldsOfService, readOrderInput } = require('../../services/orderInput');
    const products = [
      { source: 'catalog', fields: [{ name: 'IMEI', type: 'text', required: true }], quantity: { enabled: true, min: 2, max: 50 }, maxQuantity: 20 },
      { source: 'catalog', fields: [{ name: 'Quantity', type: 'number', required: true, min: 5 }, { name: 'PASSWORD', type: 'text', required: true }] },
      { source: 'catalog', fields: [] },
      ...['IMEI', 'Server', 'Credit', 'Rental'].map((category) => ({ source: 'service', category, minQuantity: 1, maxQuantity: 0, fieldsRequired: fieldsOfService({ category }) })),
    ];
    for (const product of products) {
      const rules = product.source === 'catalog' ? catalogRules(product) : serviceRules(product);
      const form = orderForm(product);
      expect(Boolean(form.quantity)).toBe(rules.hasQuantity);
      if (form.quantity) expect([form.quantity.min, form.quantity.max]).toEqual([rules.minQuantity, rules.maxQuantity]);
      const sample = (f) => (f.type === 'email' ? 'a@b.co' : f.type === 'url' ? 'https://a.co/x.jpg' : '123456789012345');
      const values = { ...initialValues(form), ...Object.fromEntries(form.fields.map((f) => [f.name, sample(f)])) };
      const quantity = form.quantity ? form.quantity.min : 1;
      expect(formError(form, values, quantity)).toBe('');
      expect(() => readOrderInput(rules, values, quantity)).not.toThrow();
    }
  });

  test('tout ce que le formulaire de service envoie est enregistré', () => {
    const { WRITABLE } = require('../../routes/admin/services');
    const schema = require('../../models/Service').schema;
    for (const key of WRITABLE) expect([key, Boolean(schema.path(key) || schema.nested[key])]).toEqual([key, true]);
    const sent = [];
    traverse(astOf(path.join(SRC, 'components/admin/ServiceForm.jsx')), {
      CallExpression({ node }) {
        if (node.callee.name !== 'onSubmit' || !node.arguments[0] || node.arguments[0].type !== 'ObjectExpression') return;
        sent.push(...node.arguments[0].properties.map((p) => p.key && p.key.name).filter(Boolean));
      },
    });
    expect(sent.length).toBeGreaterThan(5);
    none(sent.filter((key) => !WRITABLE.includes(key)));
  });

  test('chaque appel du site correspond à une adresse du serveur', () => {
    const routes = serverRoutes(require('../../app'));
    const problems = [];
    let calls = 0;
    for (const file of frontFiles) {
      traverse(astOf(file), {
        CallExpression({ node }) {
          const { callee } = node;
          if (callee.type !== 'MemberExpression' || callee.object.name !== 'api') return;
          const method = callee.property.name;
          if (!['get', 'post', 'put', 'patch', 'delete'].includes(method)) return;
          const url = textOf(node.arguments[0]);
          if (url === null) return;
          calls += 1;
          const address = url.replace(/([^/]):x$/, '$1').split('?')[0]; // « …/orders${query} »
          if (!routes.some((r) => r.method === method && r.match(address))) problems.push(`${at(file, node)} ${method.toUpperCase()} ${address}`);
        },
      });
    }
    expect(calls).toBeGreaterThan(80);
    none(problems);
  });
});

/** Adresses déclarées par Express, routeurs imbriqués compris. */
function serverRoutes(app) {
  const list = [];
  const walk = (stack, mounts) => stack.forEach((layer) => {
    if (layer.route) {
      for (const method of Object.keys(layer.route.methods)) list.push({ method, match: (url) => matches(mounts, layer.regexp, url) });
    } else if (layer.handle && layer.handle.stack) {
      walk(layer.handle.stack, [...mounts, layer.regexp]);
    }
  });
  const matches = (mounts, last, url) => {
    let rest = url;
    for (const regexp of mounts) {
      if (regexp.fast_slash) continue;
      const found = regexp.exec(rest);
      if (!found) return false;
      rest = rest.slice(found[0].replace(/\/$/, '').length) || '/';
    }
    return last.test(rest);
  };
  walk(app._router.stack, []);
  return list;
}

describe('pages du site', () => {
  /** Adresses déclarées dans App.jsx, emboîtements compris, plus les anciennes adresses redirigées. */
  function sitePages() {
    const pages = [];
    const attribute = (element, name) => element.openingElement.attributes.find((a) => a.name && a.name.name === name);
    const walk = (node, base) => {
      if (!node || node.type !== 'JSXElement') return;
      const isRoute = node.openingElement.name.name === 'Route';
      const own = isRoute ? textOf((attribute(node, 'path') || {}).value) : null;
      const full = own === null ? base : own.startsWith('/') ? own : `${base.replace(/\/$/, '')}/${own}`;
      if (isRoute && own !== '*') pages.push(full || '/');
      node.children.forEach((child) => walk(child, full));
    };
    traverse(astOf(path.join(SRC, 'App.jsx')), {
      JSXElement(p) {
        if (p.node.openingElement.name.name !== 'Routes') return;
        p.node.children.forEach((child) => walk(child, ''));
        p.skip();
      },
      VariableDeclarator({ node }) {
        if (node.id.name === 'MOVED') pages.push(...node.init.properties.map((x) => x.key.value));
      },
    });
    return pages.map((page) => new RegExp(`^${page.replace(/\/:[^/]+\?/g, '(/[^/]+)?').replace(/\/:[^/]+/g, '/[^/]+').replace(/\/$/, '') || '/'}$`));
  }
  const pages = sitePages();
  // « ${base} » vaut /client ou /employee : les deux doivent exister.
  const exists = (url) => {
    const address = url.split(/[?#]/)[0].replace(/(.)\/$/, '$1');
    const all = address.startsWith(':x/') ? ['/client', '/employee'].map((base) => address.replace(':x', base)) : [address];
    return all.every((one) => pages.some((page) => page.test(one)));
  };

  test('chaque lien interne mène à une page', () => {
    expect(pages.length).toBeGreaterThan(40);
    const problems = [];
    let links = 0;
    const check = (file, node, value) => {
      const url = textOf(value);
      if (url === null || !/^(\/|:x\/)/.test(url) || /^\/(images|favicon|assets)/.test(url) || url.startsWith('//')) return;
      links += 1;
      if (!exists(url)) problems.push(`${at(file, node)} ${url}`);
    };
    for (const file of frontFiles) {
      traverse(astOf(file), {
        JSXAttribute({ node }) { if (['to', 'href'].includes(node.name.name)) check(file, node, node.value); },
        CallExpression({ node }) { if (node.callee.name === 'navigate') check(file, node, node.arguments[0]); },
        ObjectProperty({ node }) { if (['to', 'path', 'href', 'link'].includes(node.key.name)) check(file, node, node.value); },
      });
    }
    expect(links).toBeGreaterThan(60);
    none(problems);
  });

  test('chaque lien des e-mails mène à une page', () => {
    const links = [...read(path.join(BACK, 'utils/sendEmail.js')).matchAll(/(?:siteUrl|link|url)\(\s*[`'"](\/[^`'"]*)[`'"]/gi)].map((m) => m[1].replace(/\$\{[^}]+\}/g, 'x'));
    expect(links.length).toBeGreaterThan(0);
    none(links.filter((url) => !exists(url)));
  });

  test('aucune page ni composant n\'utilise un nom qui n\'existe pas', () => {
    const known = new Set([...Object.getOwnPropertyNames(globalThis), 'window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'location', 'history',
      'alert', 'confirm', 'prompt', 'requestAnimationFrame', 'cancelAnimationFrame', 'Image', 'IntersectionObserver', 'ResizeObserver', 'FileReader', 'File',
      'HTMLElement', 'Audio', 'createImageBitmap', 'matchMedia', 'getComputedStyle', 'CustomEvent', 'crypto', 'undefined', 'arguments']);
    const problems = [];
    for (const file of frontFiles) {
      traverse(astOf(file), {
        Program({ scope }) {
          for (const [name, node] of Object.entries(scope.globals)) {
            if (!known.has(name) && !(node.type === 'JSXIdentifier' && /^[a-z]/.test(name))) problems.push(`${at(file, node)} ${name}`);
          }
        },
      });
    }
    none(problems);
  });

  test('chaque texte traduit existe en français et en anglais', () => {
    const [fr, en] = ['fr', 'en'].map((lang) => json(path.join(SRC, `locales/${lang}.json`)));
    const keysOf = (value, base = '') => Object.entries(value).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? keysOf(v, `${base}${k}.`) : [`${base}${k}`]));
    const [inFr, inEn] = [new Set(keysOf(fr)), new Set(keysOf(en))];
    none([...inFr].filter((k) => !inEn.has(k)).concat([...inEn].filter((k) => !inFr.has(k))));
    const problems = [];
    const known = (key) => inFr.has(key) || inFr.has(`${key}_one`) || inFr.has(`${key}_other`) || [...inFr].some((k) => k.startsWith(`${key}.`));
    for (const file of frontFiles) {
      traverse(astOf(file), {
        CallExpression({ node }) {
          const [first, fallback] = node.arguments;
          if (node.callee.name !== 't' || !first || first.type !== 'StringLiteral' || (fallback && fallback.type === 'StringLiteral')) return;
          if (!known(first.value)) problems.push(`${at(file, node)} ${first.value}`);
        },
      });
    }
    none(problems);
  });

  test('chaque espace a sa barrière d\'erreur', () => {
    for (const layout of ['PublicLayout', 'ClientLayout', 'AdminLayout']) expect(read(path.join(SRC, `components/layout/${layout}.jsx`))).toMatch(/<ErrorBoundary/);
  });

  // Faille n° 18 : texte blanc sur fond blanc. La paire par défaut est dans index.css ; une classe ne doit pas la casser.
  describe('textes lisibles dans les deux thèmes', () => {
    const attribute = (element, name) => element.attributes.find((a) => a.name && a.name.name === name);
    const shades = '(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|pink|rose)';
    const any = (pattern) => new RegExp(`(?:^|\\s)${pattern}(?=\\s|$)`);
    const TEXT = any(`text-(?:white|black|transparent|${shades}-\\d{2,3})(?:/\\d+)?`);
    const DARK_TEXT = any(`text-(?:black|${shades}-[6-9]\\d{2})`);
    const BACKGROUND = any('(?:bg-(?!clip|opacity)|from-)\\S+');
    const LIGHT_BACKGROUND = any(`bg-(?:white|${shades}-(?:50|100|200))`);

    test('un champ sans couleur a un texte et un fond assortis, en clair comme en sombre', () => {
      const css = read(path.join(SRC, 'index.css'));
      const base = css.slice(css.indexOf('@layer base'));
      for (const pair of [/input:where\([^{]*textarea \{\s*color: #111827;\s*background-color: #fff;/, /:where\(\.dark\) textarea \{\s*color: #f8fafc;\s*background-color: #1e293b;/]) expect(base).toMatch(pair);
    });

    test('un champ qui choisit son fond choisit aussi son texte', () => {
      const problems = [];
      for (const file of frontFiles) {
        traverse(astOf(file), {
          JSXOpeningElement({ node, scope }) {
            const type = attribute(node, 'type');
            if (!['input', 'select', 'textarea'].includes(node.name.name) || attribute(node, 'style')) return;
            if (type && type.value && ['checkbox', 'radio', 'file', 'hidden', 'range', 'color', 'submit', 'button'].includes(type.value.value)) return;
            const classes = classesOf(attribute(node, 'className')?.value, scope);
            if (classes.includes('?')) return;
            const paired = LIGHT_BACKGROUND.test(classes) && /(?:^|\s)dark:bg-/.test(classes);
            if (BACKGROUND.test(classes) && !TEXT.test(classes) && !paired) problems.push(`${at(file, node)} fond sans texte`);
            if (TEXT.test(classes) && !BACKGROUND.test(classes)) problems.push(`${at(file, node)} texte sans fond`);
          },
        });
      }
      none(problems);
    });

    test('un titre posé directement sur le fond sombre des espaces admin, client et employé est clair', () => {
      const problems = [];
      for (const file of frontFiles.filter((f) => /[\\/]pages[\\/](admin|client|employee)[\\/]/.test(f))) {
        traverse(astOf(file), {
          JSXElement(element) {
            if (!['h1', 'h2'].includes(element.node.openingElement.name.name)) return;
            let color = null;
            for (let up = element; up; up = up.parentPath) {
              if (!up.isJSXElement()) continue;
              const opening = up.node.openingElement;
              const classes = classesOf(attribute(opening, 'className')?.value, up.scope);
              if (color === null && TEXT.test(classes)) color = classes;
              if (BACKGROUND.test(classes) || attribute(opening, 'style') || /^[A-Z]/.test(opening.name.name || 'X')) return; // posé sur une carte
            }
            if (color && DARK_TEXT.test(color)) problems.push(at(file, element.node));
          },
        });
      }
      none(problems);
    });
  });

  test('rien n\'est écrit dans la console du client', () => {
    const problems = [];
    for (const file of frontFiles) {
      traverse(astOf(file), {
        CallExpression({ node }) {
          if (node.callee.object && node.callee.object.name === 'console' && ['log', 'info', 'debug', 'table'].includes(node.callee.property.name)) problems.push(at(file, node));
        },
      });
    }
    none(problems);
  });
});

describe('journal de l\'espace admin : l\'adresse IP de chaque appareil', () => {
  test('chaque écriture du journal donne l\'adresse et l\'appareil', () => {
    const problems = [];
    const has = (node, name) => node && node.type === 'ObjectExpression' && node.properties.some((p) => p.key && p.key.name === name);
    for (const file of backFiles) {
      traverse(astOf(file), {
        CallExpression({ node }) {
          const [data] = node.arguments;
          if (node.callee.name === 'logActivity' && !has(data, 'req')) problems.push(at(file, node));
          const writes = node.callee.type === 'MemberExpression' && node.callee.object.name === 'ActivityLog' && /^(create|insertMany|insertOne)$/.test(node.callee.property.name);
          if (writes && !(has(data, 'ip') && has(data, 'userAgent'))) problems.push(at(file, node));
        },
      });
    }
    none(problems);
    expect(read(path.join(BACK, 'app.js'))).toMatch(/TRUST_PROXY_HOPS \?\? \(process\.env\.RENDER \? 2 : 1\)/); // sinon : l'adresse de Cloudflare pour tous
  });

  test('l\'adresse et l\'appareil s\'affichent en clair', () => {
    const { describeDevice } = loadFront('utils/device');
    const show = (ip, userAgent) => Object.values(describeDevice({ ip, userAgent })).join(' | ');
    const webkit = 'AppleWebKit/537.36 (KHTML, like Gecko)';
    expect(show('203.0.113.7', `Mozilla/5.0 (Linux; Android 10; K) ${webkit} Chrome/158.0.0.0 Mobile Safari/537.36`)).toBe('203.0.113.7 | Chrome · Android | phone');
    expect(show('2001:db8::7', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1')).toBe('2001:db8::7 | Safari · iPhone | phone');
    expect(show('::ffff:203.0.113.8', `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${webkit} Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0`)).toBe('203.0.113.8 | Edge · Windows | computer');
    expect(show('::1', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:162.0) Gecko/20100101 Firefox/162.0')).toBe('127.0.0.1 | Firefox · Windows (cet ordinateur) | computer');
    expect(show('203.0.113.9', `Mozilla/5.0 (X11; Linux x86_64) ${webkit} HeadlessChrome/159.0.0.0 Safari/537.36`)).toBe('203.0.113.9 | Robot · Linux | robot');
    expect(show('203.0.113.9', '')).toBe('203.0.113.9 | Appareil non reconnu | unknown');
    expect(show('', '')).toBe('— | Serveur (aucun appareil) | server');
  });

  test('les deux pages de journal montrent cette adresse', () => {
    for (const page of ['AdminSystemLogsPage', 'AdminActivityPage']) expect(read(path.join(SRC, `pages/admin/${page}.jsx`))).toMatch(/<DeviceIp log=\{log\}/);
  });
});

describe('protections générales', () => {
  test('le contrôle TLS n\'est jamais coupé sur un serveur en ligne', () => {
    const mailer = path.join(BACK, 'utils/mailer.js'); // assoupli sur un poste de développement seulement
    expect(read(mailer)).toMatch(/isHosted\(\) \? \{\} : \{ tls: \{ rejectUnauthorized: false \} \}/);
    none(backFiles.filter((f) => f !== mailer).filter((f) => /rejectUnauthorized\s*:(?!\s*true)|NODE_TLS_REJECT_UNAUTHORIZED/.test(read(f))).map(nameOf));
  });

  test('un jeton de session n\'est signé et lu que dans utils/session.js', () => {
    none(backFiles.filter((f) => !f.endsWith(path.join('utils', 'session.js'))).filter((f) => /\bjwt\.(sign|verify|decode)\(/.test(read(f))).map(nameOf));
    expect(read(path.join(BACK, 'utils/session.js'))).toMatch(/algorithms/);
  });

  test('le site est servi avec ses en-têtes de sécurité', () => {
    const headers = Object.fromEntries(json(path.join(FRONT, 'vercel.json')).headers[0].headers.map((h) => [h.key, h.value]));
    expect(headers['Content-Security-Policy']).toMatch(/script-src 'self';/);
    expect(headers['Content-Security-Policy']).toMatch(/frame-ancestors 'none'/);
    expect(headers).toMatchObject({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY' });
    expect(headers).toHaveProperty('Referrer-Policy');
    expect(headers).toHaveProperty('Strict-Transport-Security');
  });

  test('un script qui écrit en base attend --confirmer', () => {
    const { confirmedUri } = require('../../scripts/guard');
    const env = { MONGO_URI: 'mongodb+srv://compte:motdepasse@serveur.exemple/boutique' };
    expect(() => confirmedUri(['node', 's.js'], env)).toThrow(/« boutique » sur serveur\.exemple/);
    expect(() => confirmedUri(['node', 's.js'], env)).not.toThrow(/motdepasse/);
    expect(confirmedUri(['node', 's.js', '--confirmer'], env)).toBe(env.MONGO_URI);

    const writes = /\.(save|updateOne|updateMany|findOneAndUpdate|findByIdAndUpdate|insertMany|insertOne|bulkWrite|deleteOne|deleteMany|create|dropDatabase)\(/;
    const scripts = [...filesOf(path.join(BACK, 'scripts')), ...fs.readdirSync(BACK).filter((f) => f.endsWith('.js') && !['app.js', 'server.js', 'EMERGENCY_unblock.js'].includes(f)).map((f) => path.join(BACK, f))];
    none(scripts.filter((f) => writes.test(read(f)) && !/connect\(confirmedUri\(\)\)/.test(read(f))).map(nameOf));
    expect(Object.keys(json(path.join(BACK, 'package.json')).scripts).filter((name) => /^data:/.test(name))).toEqual([]);
  });
});
