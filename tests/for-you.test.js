import assert from 'node:assert/strict';
import fs from 'node:fs';
import { forYouLead, forYouFilters } from '../src/for-you.js';

// Tenders carry a supply category (same classifier as /tenders/ pages); other types don't.
const tender = forYouLead({
  id: 'ug-1', title: 'Construction of a 2-classroom block at Arua P/S', summary: 'Arua City Council — Works',
  type: 'tender', source: 'Uganda eGP (PPDA)', funder: 'Arua City Council', deadline: '2026-12-20',
  url: 'https://example.org/t/1', applicant_type: 'firm/consultancy', countries: '["Uganda"]', district: 'Arua', region: 'West Nile',
});
assert.equal(tender.type, 'tender');
assert.equal(tender.category, 'construction');
assert.equal(tender.buyer, 'government');
assert.equal(tender.link, 'https://example.org/t/1');
assert.deepEqual(tender.countries, ['Uganda']);
assert.equal(tender.district, 'Arua');

// Category comes from the summary when the title names nothing.
assert.equal(forYouLead({ id: 'k', title: 'RFQ 12/2026', summary: 'Supply of laptops and printers', type: 'tender', source: 'Tenderyetu', funder: 'Strathmore University', countries: '["Kenya"]' }).category, 'ict');

const grant = forYouLead({ id: 'g', title: 'Youth innovation grant', type: 'grant', source: 'fundsforNGOs', funder: null, countries: null, applicant_type: null });
assert.equal(grant.category, undefined);
assert.equal(grant.buyer, 'unknown');
assert.equal(grant.applicant, 'unknown');
assert.deepEqual(grant.countries, []);
assert.equal('district' in grant, false);
assert.equal(forYouLead({ id: 'x', title: 't', source: 's' }).type, 'other');

// Filter vocabularies: every buyer key the page can see has a label, 'other' category last.
const { buyers, categories } = forYouFilters();
assert.deepEqual(buyers.map(([k]) => k), ['government', 'donor', 'regional', 'ngo', 'private']);
assert.equal(categories.at(-1)[0], 'other');
assert.ok(categories.some(([k, label]) => k === 'construction' && /Construction/.test(label)));
assert.equal(new Set(categories.map(([k]) => k)).size, categories.length);

// The static page wires both pickers to these keys.
const page = fs.readFileSync(new URL('../docs/for-you.html', import.meta.url), 'utf8');
for (const id of ['buyer-filter', 'category-filter', 'filters.buyers', 'filters.categories', 'extraFiltersMatch']) assert.ok(page.includes(id), id);

console.log('for-you tests passed');
