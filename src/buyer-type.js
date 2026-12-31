// Buyer type: who is buying (tenders) or funding (grants). Suppliers filter on
// this ("only government tenders", "only NGO work"), so a wrong label costs
// trust: when we can't tell, return null and show nothing.
//
// Most sources have one kind of buyer, so the source decides. Mixed sources
// (job boards, aggregators) fall back to the funder / procuring entity name.

export const BUYER_TYPES = {
  government: 'Government',
  donor: 'UN / donor',
  regional: 'Regional body',
  ngo: 'NGO',
  private: 'Private company',
};

const BY_SOURCE = {
  'Uganda eGP (PPDA)': 'government',
  'Uganda GPP (PPDA)': 'government',
  'Rwanda Umucyo (e-Procurement)': 'government',
  'Ethiopia e-GP (PPA)': 'government',
  'Kenya PPIP (tenders.go.ke)': 'government',
  'Kenya e-GP (Treasury)': 'government',
  'Kenya Wildlife Service (KWS) tenders': 'government',
  'Kenya Rural Roads Authority (KeRRA) tenders': 'government',
  'Tanzania NeST (PPRA)': 'government',
  // World Bank notices are issued by the borrowing government's project unit.
  'World Bank Procurement': 'government',
  // AfDB notices too: the borrower's project unit (TANROADS, TANESCO, HASDEC PIU...).
  'AfDB (African Development Bank) procurement notices': 'government',
  'UNGM (UN agencies)': 'donor',
  'EU Funding & Tenders': 'donor',
  'Enabel (Belgian development agency)': 'donor',
  'AECF (Africa Enterprise Challenge Fund)': 'donor',
  'UK International Development Funding Finder': 'donor',
  'Grants.gov': 'donor',
  'IGAD (Intergovernmental Authority on Development)': 'regional',
  'African Union Commission': 'regional',
  'Danish Refugee Council (DRC)': 'ngo',
  'Kenya Red Cross Society': 'ngo',
  'Prosper Global (formerly Mercy Corps)': 'ngo',
  'GOAL Global': 'ngo',
  'Amref Health Africa': 'ngo',
  'Welthungerhilfe': 'ngo',
  'Norwegian Refugee Council (NRC)': 'ngo',
  'AVSI Foundation': 'ngo',
  // Non-profit CGIAR research centre.
  'ILRI (International Livestock Research Institute)': 'ngo',
  // IGAD's regional climate centre (Nairobi).
  'ICPAC (IGAD Climate Prediction and Applications Centre)': 'regional',
  // Luxembourg's bilateral aid agency buying for its own programmes (Rwanda).
  'LuxDev (Luxembourg Development Cooperation Agency)': 'donor',
  // German development agency's own international tenders (ausschreibungen.giz.de).
  'GIZ (German development agency) tenders': 'donor',
  // TED: European public buyers (EEAS, EU missions, Expertise France, agencies' procurement agents) working in EA.
  'TED (EU tenders for East Africa)': 'donor',
  // UN migration agency's country-office tenders (iom.int, browser relay).
  'IOM (International Organization for Migration)': 'donor',
  // UN agencies' calls for NGO implementing partners (UNICEF, UNHCR, WFP, UNFPA...).
  'UN Partner Portal (UN calls for NGO partners)': 'donor',
  // Conservation union (members are states + NGOs); its secretariat/ESARO buy like an international NGO.
  'IUCN procurement portal': 'ngo',
};

const SOURCE_LABELS = {
  'World Bank Procurement': 'Government (World Bank-financed)',
  'AfDB (African Development Bank) procurement notices': 'Government (AfDB-financed)',
};

// "Group" and plain "Bank" are left out: CORE Group is an NGO network and
// central banks are government.
// Checked in order: donor names often contain "Commission"/"Agency", so donor
// and regional patterns run before the generic government words.
const NAME_RULES = [
  ['donor', /\b(United Nations|UN|UNICEF|UNDP|UNHCR|UNFPA|UNOPS|UNESCO|UNEP|UN[- ]Women|UN[- ]Habitat|WFP|FAO|WHO|IOM|ILO|IFAD|World Bank|IFC|African Development Bank|AfDB|European (Union|Commission)|EU|GIZ|KfW|USAID|FCDO|JICA|KOICA|AFD|Sida|Enabel|Embassy|High Commission|Global Fund|Expertise France)\b/i],
  ['regional', /\b(IGAD|African Union|East African Community|EAC|COMESA|SADC)\b/i],
  ['government', /\b(NG-CDF|Constituency|Government|Central Bank|Reserve Bank|Revenue Authority|Ministry|Minist[eè]re|District (Local Government|Council)|City Council|Municipal(ity)?|County|Federal|Authority|Dept|Department|Bureau)\b/i],
  // Banks named "... Trust Bank" (Diamond Trust Bank) are companies, not trusts.
  ['private', /\bTrust Bank\b/i],
  ['ngo', /\b(NGO|Foundation|Trust|Charit(y|able)|Relief|Refugee|Red Cross|Red Crescent|Save the Child\w*|World Vision|Oxfam|Plan International|Sightsavers|Mercy Corps|Trocaire|Hilfe|Initiatives?|Organi[sz]ations?|Association|Consortium|Society|Forum|ONG|ASBL|WWF|FHI ?360|Solidarit[eé]s International|Handicap International|Christian Aid|Cordaid)\b/i],
  ['private', /\b(Ltd|Limited|PLC|Inc|LLC|Company|Corporation)\b/i],
];

export function classifyBuyerName(name) {
  const s = String(name || '').replace(/&amp;/gi, '&').trim();
  if (!s) return null;
  for (const [key, re] of NAME_RULES) if (re.test(s)) return key;
  return null;
}

// AFD dgMarket notices are issued by the borrower's agencies (NWSC, TANESCO,
// Rwanda Polytechnic...), like World Bank ones; when AFD buys for itself the
// funder is AFD and it's a donor tender.
const AFD_SOURCE = 'AFD (French Development Agency) tenders';
function afdBuyerType(row) {
  if (/Agence Fran[cç]aise de D[eé]veloppement|\bAFD\b/i.test(row?.funder ?? '')) return { key: 'donor', label: BUYER_TYPES.donor };
  return { key: 'government', label: 'Government (AFD-financed)' };
}

// Mediacongo (DR Congo) buyers are mostly French acronyms for government
// project units (World Bank/AfDB-financed): UCP/UGP/CEP-O/CGP/Cellule
// Infrastructures, project names (STAR-Est, PFCIGL, Projet AVENIR) and state
// bodies (ministries, BCC central bank, RVA airports, road/reparations funds).
// Only names known to be government are listed; an unknown acronym stays null.
// Applied to Mediacongo only, so short acronyms (UC, UG) can't misfire elsewhere.
const MEDIACONGO_SOURCE = 'Mediacongo tenders (DR Congo)';
const MEDIACONGO_RULES = [
  ['regional', /\bBDEGL\b/],
  ['private', /\bEquity (BCDC|Bank)\b/i],
  ['government', /^(UCP|UCM|UGP|UG|UC|CEP|CGP|CFEF|CTR|Cellule|Projet|COFED|CICOCS)\b/i],
  ['government', /\b(MINAGRI|MITP|BCC|RVA|R[eé]gie|FONAREV|FONER|STAR-Est|PFCIGL|PEQIP|PDSS)\b/i],
];
function mediacongoBuyerName(name) {
  const generic = classifyBuyerName(name);
  if (generic) return generic;
  const s = String(name || '').trim();
  for (const [key, re] of MEDIACONGO_RULES) if (re.test(s)) return key;
  return null;
}

// row needs { source, funder }. Returns { key, label } or null.
export function buyerType(row) {
  if (row?.source === AFD_SOURCE) return afdBuyerType(row);
  const key = BY_SOURCE[row?.source]
    ?? (row?.source === MEDIACONGO_SOURCE ? mediacongoBuyerName(row?.funder) : classifyBuyerName(row?.funder));
  if (!key) return null;
  return { key, label: SOURCE_LABELS[row.source] ?? BUYER_TYPES[key] };
}

// Buyer × country tender pages ("NGO tenders in Uganda"). Suppliers search by
// who is buying, and NGO/private work is what the government portals miss.
export const BUYER_PAGE_TITLES = {
  government: 'Government tenders',
  donor: 'UN and donor tenders',
  regional: 'Regional body tenders',
  ngo: 'NGO tenders',
  private: 'Private company tenders',
};
// Fewer open tenders than this makes a thin page; it stays unwritten (and an
// old copy is noindexed by the tenders cleanup).
export const BUYER_PAGE_MIN = 3;

export function buyerPageSlug(key, countrySlug) {
  return `tenders/buyer-${key}-${countrySlug}.html`;
}

// rows: open leads; countriesOf(row) -> canonical country names.
// Returns [{ key, country, title, rows }] for tenders only, unknown buyers
// skipped, groups below BUYER_PAGE_MIN dropped. Sorted by country, then the
// BUYER_TYPES order.
export function buyerCountryGroups(rows, countriesOf, min = BUYER_PAGE_MIN) {
  const groups = new Map();
  for (const row of rows) {
    if (row.type !== 'tender') continue;
    const buyer = buyerType(row);
    if (!buyer) continue;
    for (const country of new Set(countriesOf(row))) {
      if (!country || country === 'Africa') continue;
      const id = `${buyer.key}|${country}`;
      if (!groups.has(id)) groups.set(id, { key: buyer.key, country, title: `${BUYER_PAGE_TITLES[buyer.key]} in ${country}`, rows: [] });
      groups.get(id).rows.push(row);
    }
  }
  const order = Object.keys(BUYER_TYPES);
  return [...groups.values()].filter((g) => g.rows.length >= min)
    .sort((a, b) => a.country.localeCompare(b.country) || order.indexOf(a.key) - order.indexOf(b.key));
}

// Lead page → the buyer × country pages that list it ("More NGO tenders in
// Uganda"), so lead pages pass link weight to the buyer pages. groups come from
// buyerCountryGroups; slugOf(country) -> URL slug. Only pages with at least one
// other open tender are returned (a page holding just this lead adds nothing).
export function buyerPagesForRow(row, groups, slugOf) {
  if (row?.type !== 'tender') return [];
  return groups.filter((g) => g.rows.length > 1 && g.rows.some((r) => r.id === row.id))
    .map((g) => ({ path: buyerPageSlug(g.key, slugOf(g.country)), title: `More ${/^[A-Z][a-z]/.test(g.title) ? g.title.charAt(0).toLowerCase() + g.title.slice(1) : g.title}`, count: g.rows.length }));
}
