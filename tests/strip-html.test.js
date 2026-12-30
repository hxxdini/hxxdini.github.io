import assert from 'node:assert/strict';
import { stripHtml, decodeEntities } from '../src/normalize.js';

// UNGM sends French titles with numeric entities; stripHtml used to turn every
// entity except four into a space ('g n rateurs', 'R habilitation', 'l axe').
assert.equal(
  stripHtml('<span>Travaux d&#39;installation de trois (3) g&#233;n&#233;rateurs &#233;lectrog&#232;nes au Burundi</span>'),
  "Travaux d'installation de trois (3) générateurs électrogènes au Burundi",
);
assert.equal(stripHtml('R&#xE9;habilitation de l&#x27;axe routier'), "Réhabilitation de l'axe routier");

// Named accents, upper and lower case, plus ligatures.
assert.equal(stripHtml('Mat&eacute;riel &Agrave; Kinshasa, fa&ccedil;ade, na&iuml;f, &oelig;uvre, M&uuml;nchen'), 'Matériel À Kinshasa, façade, naïf, œuvre, München');
assert.equal(decodeEntities('&Eacute;tude &ecirc;tre &ocirc;ter &ucirc;r &ntilde; &aring;'), 'Étude être ôter ûr ñ å');

// Existing behaviour kept: curly quotes/en dash flattened, nbsp collapsed, unknowns become a space.
assert.equal(stripHtml('Partner&#8217;s call &ndash; 2027&nbsp;round'), "Partner's call - 2027 round");
assert.equal(stripHtml('A &bogus; B'), 'A B');
assert.equal(stripHtml('R&amp;D &amp; M&amp;E'), 'R&D & M&E');

// One pass: an escaped entity stays literal text, it isn't decoded twice.
assert.equal(decodeEntities('&amp;eacute;'), '&eacute;');

// Invalid code points don't throw or inject control characters.
assert.equal(stripHtml('a&#0;b&#x110000;c&#150;d&#xD800;e'), 'a b c d e');
// Combinations that don't exist as one letter stay unknown (space).
assert.equal(decodeEntities('x&qacute;y'), 'x y');

console.log('strip-html.test.js ok');
