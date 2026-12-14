import assert from 'node:assert/strict';
import { buyerType, classifyBuyerName, BUYER_TYPES, buyerPagesForRow } from '../src/buyer-type.js';

// Single-buyer sources are labelled by source, whatever the funder says.
assert.deepEqual(buyerType({ source: 'Uganda eGP (PPDA)', funder: 'Arua City Council' }), { key: 'government', label: 'Government' });
assert.deepEqual(buyerType({ source: 'Tanzania NeST (PPRA)', funder: null }), { key: 'government', label: 'Government' });
assert.deepEqual(buyerType({ source: 'World Bank Procurement', funder: 'World Bank' }), { key: 'government', label: 'Government (World Bank-financed)' });
assert.equal(buyerType({ source: 'UNGM (UN agencies)', funder: 'UNICEF' }).key, 'donor');
assert.equal(buyerType({ source: 'African Union Commission', funder: '' }).key, 'regional');
assert.equal(buyerType({ source: 'Welthungerhilfe', funder: 'Welthungerhilfe' }).label, 'NGO');

// Mixed sources fall back to the buyer's name (real funders from the DB, 2026-11-28).
const cases = [
  ['Federal Government Of Somalia', 'government'],
  ['Government Of Somaliland (GoSL)', 'government'],
  ['Dept of the Army -- Materiel Command', 'government'],
  ['UNHCR', 'donor'],
  ['GIZ', 'donor'],
  ['United Nations Population Fund', 'donor'],
  ['United Nations Development Programme (UNDP) and Tencent Charity Foundation', 'donor'],
  ['European Commission', 'donor'],
  ['High Commission of Canada in Australia', 'donor'],
  ['UK Foreign, Commonwealth & Development Office (FCDO)', 'donor'],
  ['Save The Childrens International', 'ngo'],
  ['Nordic International Support Foundation (NIS)', 'ngo'],
  ['WARDI Relief &Amp; Development Initiatives', 'ngo'],
  ['Somaliland National Youth Organizations (SONYO)', 'ngo'],
  ['Refugee Consortium of Kenya', 'ngo'],
  ['Norwegian Refugee Council', 'ngo'],
  ['World Vision International (WVI)', 'ngo'],
  ['Central Bank Of Somalia', 'government'],
  ['Kampala Breweries Limited', 'private'],
  ['Acme Supplies Ltd', 'private'],
];
for (const [name, key] of cases) assert.equal(classifyBuyerName(name), key, name);

// Unknown or empty names get no label rather than a guess.
for (const name of [null, '', 'Tiko', 'Media in Cooperation and Transition', 'Screenwest', 'CORE Group', 'Global Emergency Group']) assert.equal(classifyBuyerName(name), null, String(name));
assert.equal(buyerType({ source: 'Web Radar (unverified lead)', funder: null }), null);
assert.equal(buyerType({ source: 'SomaliJobs tenders', funder: 'UNHCR' }).key, 'donor');

// "UN" must be a word, not a prefix of another word.
assert.equal(classifyBuyerName('Universal Builders'), null);
assert.equal(Object.keys(BUYER_TYPES).length, 5);
// Tenderyetu (mixed Kenya newspaper adverts) falls back to buyer names.
assert.equal(buyerType({ source: 'Tenderyetu (Kenya newspaper tenders)', funder: 'DIAMOND TRUST BANK (DTB)' }).label, 'Private company');
assert.equal(buyerType({ source: 'Tenderyetu (Kenya newspaper tenders)', funder: 'NG-CDF TURKANA SOUTH CONSTITUENCY' }).label, 'Government');
assert.equal(buyerType({ source: 'Tenderyetu (Kenya newspaper tenders)', funder: 'GOVERNMENT OF MAKUENI COUNTY' }).label, 'Government');
console.log('buyer-type: ok');

// Buyer × country page groups.
{
  const { buyerCountryGroups, buyerPageSlug } = await import('../src/buyer-type.js');
  const t = (source, funder, countries, type = 'tender') => ({ source, funder, countries, type });
  const rows = [
    t('Job in Rwanda tenders', 'SOS Children Villages Foundation', ['Rwanda']),
    t('Job in Rwanda tenders', 'Rwanda Relief Association', ['Rwanda']),
    t('Welthungerhilfe', 'Welthungerhilfe', ['Rwanda', 'Uganda']),
    t('Welthungerhilfe', 'Welthungerhilfe', ['Rwanda'], 'grant'), // not a tender
    t('Job in Rwanda tenders', 'Somebody', ['Rwanda']), // unknown buyer: skipped
    t('Uganda eGP (PPDA)', 'Arua City Council', ['Uganda']),
    t('Uganda eGP (PPDA)', 'Gulu City Council', ['Uganda']),
    t('Uganda eGP (PPDA)', 'MoH', ['Uganda', 'Africa']),
    t('Tenderyetu', 'Diamond Trust Bank Ltd', ['Kenya']),
  ];
  const groups = buyerCountryGroups(rows, (r) => r.countries);
  assert.deepEqual(groups.map((g) => [g.title, g.rows.length]), [
    ['NGO tenders in Rwanda', 3],
    ['Government tenders in Uganda', 3],
  ]);
  assert.equal(groups[0].key, 'ngo');
  assert.equal(buyerCountryGroups(rows, (r) => r.countries, 1).find((g) => g.country === 'Kenya').title, 'Private company tenders in Kenya');
  assert.equal(buyerPageSlug('ngo', 'rwanda'), 'tenders/buyer-ngo-rwanda.html');
}

// Lead pages link to the buyer pages that list them.
{
  const a = { id: 'a', type: 'tender' }, b = { id: 'b', type: 'tender' }, c = { id: 'c', type: 'tender' };
  const groups = [
    { key: 'ngo', country: 'Uganda', title: 'NGO tenders in Uganda', rows: [a, b, c] },
    { key: 'private', country: 'Kenya', title: 'Private company tenders in Kenya', rows: [a, c, b] },
    { key: 'donor', country: 'DR Congo', title: 'UN and donor tenders in DR Congo', rows: [b, c] },
  ];
  const slugOf = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  assert.deepEqual(buyerPagesForRow(a, groups, slugOf), [
    { path: 'tenders/buyer-ngo-uganda.html', title: 'More NGO tenders in Uganda', count: 3 },
    { path: 'tenders/buyer-private-kenya.html', title: 'More private company tenders in Kenya', count: 3 },
  ]);
  assert.equal(buyerPagesForRow(b, groups, slugOf)[2].title, 'More UN and donor tenders in DR Congo');
  assert.deepEqual(buyerPagesForRow({ id: 'a', type: 'grant' }, groups, slugOf), []);
  assert.deepEqual(buyerPagesForRow({ id: 'z', type: 'tender' }, groups, slugOf), []);
  assert.deepEqual(buyerPagesForRow(a, [{ key: 'ngo', country: 'Rwanda', title: 'NGO tenders in Rwanda', rows: [a] }], slugOf), []);
}

// Mediacongo (DR Congo): French project-unit acronyms, ONG/ASBL, banks. Live names from 2026-12-15.
{
  const mc = (funder) => buyerType({ source: 'Mediacongo tenders (DR Congo)', funder })?.key ?? null;
  for (const f of ['UCP-TRANSFORME', 'STAR-Est', 'PFCIGL', 'UG-PDSS - PMNS', 'Cellule Infrastructures / MITP', 'CEP-O / PAAEPA', 'CGP-PRODAN', 'Projet AVENIR', 'BCC', 'RVA S.A', 'FONER', 'MINAGRI / CGPMP', 'COFED', 'Ministère de la Santé']) {
    assert.equal(mc(f), 'government', f);
  }
  for (const f of ['ONG Bon Dieu dans la Rue (BDRint)', 'ASBL Maman Bobokoli', 'WWF RDC', 'FHI360', 'Solidarités International (SI)', 'Handicap International', 'CORDAID', 'Christian Aid']) {
    assert.equal(mc(f), 'ngo', f);
  }
  assert.equal(mc('Equity BCDC S.A'), 'private');
  assert.equal(mc('BDEGL'), 'regional');
  assert.equal(mc('Expertise France'), 'donor');
  assert.equal(mc('GIZ'), 'donor');
  // Unknown acronyms stay unlabelled.
  for (const f of ['PAAF', 'FOMIN', 'ASF', 'ENGIP-RDC SA', '']) assert.equal(mc(f), null, f);
  // DRC acronym rules don't leak to other mixed sources.
  assert.equal(buyerType({ source: 'ReliefWeb', funder: 'UC Berkeley' }), null);
  assert.equal(buyerType({ source: 'ReliefWeb', funder: 'BCC' }), null);
  assert.equal(classifyBuyerName('ONG Espoir'), 'ngo');
  assert.equal(classifyBuyerName('Expertise France'), 'donor');
}
console.log('buyer-type mediacongo cases ok');
