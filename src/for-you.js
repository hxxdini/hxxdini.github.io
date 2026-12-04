// Shapes one opportunities row into a for-you.json lead, plus the filter
// vocabularies the static for-you.html page needs (it can't import src/).
// Tender category comes from the same classifier as the /tenders/ pages and
// alerts, so "what you supply" matches what suppliers see elsewhere.
import { buyerType, BUYER_TYPES } from './buyer-type.js';
import { detectTenderCategory, tenderCategoryLabel, TENDER_CATEGORIES } from './normalize.js';

export function forYouLead(row) {
  const isTender = row.type === 'tender';
  return {
    id: row.id,
    title: row.title,
    source: row.source,
    buyer: buyerType(row)?.key ?? 'unknown',
    type: row.type ?? 'other',
    ...(isTender ? { category: detectTenderCategory(row.title, row.summary ?? '') } : {}),
    deadline: row.deadline,
    link: row.url,
    applicant: row.applicant_type ?? 'unknown',
    countries: JSON.parse(row.countries ?? '[]'),
    ...(row.district ? { district: row.district, region: row.region } : {}),
  };
}

// [key, label] pairs in display order; 'other' last, matching the tender pages.
export function forYouFilters() {
  return {
    buyers: Object.entries(BUYER_TYPES),
    categories: [...TENDER_CATEGORIES.map(([key]) => [key, tenderCategoryLabel(key)]), ['other', tenderCategoryLabel('other')]],
  };
}
