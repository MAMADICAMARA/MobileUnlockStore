'use strict';
// HTML des e-mails : tout ce qui est inséré dans un gabarit `h` est échappé, sauf un morceau déjà
// produit par `h`. Le nom d'un client ou d'un produit ne peut donc jamais devenir du code HTML.

class Html {
  constructor(value) { this.value = value; }
  toString() { return this.value; }
}

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (value) => String(value).replace(/[&<>"']/g, (c) => ENTITIES[c]);

function render(value) {
  if (value === null || value === undefined || value === false) return '';
  if (value instanceof Html) return value.value;
  return Array.isArray(value) ? value.map(render).join('') : escape(value);
}

const h = (strings, ...values) => new Html(strings.reduce((out, part, i) => out + render(values[i - 1]) + part));

/** Texte sur plusieurs lignes : échappé, retours à la ligne conservés. */
const multiline = (value) => new Html(escape(value).replace(/\r?\n/g, '<br>'));

module.exports = { h, multiline };
