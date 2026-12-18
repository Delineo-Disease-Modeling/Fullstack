// Place groups: the 80 to 160 different `top_category` names a zone's places
// carry (they are NAICS industry-group titles, such as "Offices of Physicians"
// or "Elementary and Secondary Schools") folded into a dozen broad settings, so
// that "where do infections happen" can be read at a glance.
//
// The manifest keeps only the title, not the NAICS code (Fullstack drops
// `naics_code`), so the grouping is by title. It follows the NAICS sectors,
// which means some choices are the standard's and not an epidemiologist's:
// pharmacies ("Health and Personal Care Stores") are Retail, child day care is
// Health & social care, and a bakery that makes bread is Industry. The rules
// are tried in order and the first match wins (the one place that is not a
// real setting, the "External" placeholder for work or school outside the
// zone, has a group of its own); a title that matches none (or a
// place with no category) is "Other settings". The same table is printed under
// the chart, so a reader can see what each group holds.
//
// Checked against every distinct title of four public zones (163 titles, see
// place-groups.test.mjs). Nothing here touches React, the network or the store.

export type PlaceGroupId =
  | 'industry'
  | 'schools'
  | 'health'
  | 'food'
  | 'retail'
  | 'religious'
  | 'personal'
  | 'transport'
  | 'recreation'
  | 'government'
  | 'information'
  | 'business'
  | 'external'
  | 'other';

export type PlaceGroup = {
  id: PlaceGroupId;
  label: string;
  // A few example titles, for the key under the chart.
  examples: string;
};

type Rule = PlaceGroup & { pattern: RegExp };

// Order matters: construction, manufacturing and wholesale come first so that
// "Residential Building Construction" is not read as residential care and
// "Other Transportation Equipment Manufacturing" not as transport.
const RULES: readonly Rule[] = [
  {
    id: 'industry',
    label: 'Industry & construction',
    examples: 'contractors, manufacturing, wholesale',
    pattern:
      /Construction|Contractors|Manufacturing|Wholesalers|Utilit|Electric Power|Mining|Oil and Gas|Agriculture|Forestry|Fishing|Printing|Coating, Engraving/
  },
  {
    id: 'schools',
    label: 'Schools & education',
    examples: 'schools, colleges, training',
    pattern: /Schools|Colleges|Educational/
  },
  {
    id: 'health',
    label: 'Health & social care',
    examples: 'doctors, dentists, hospitals, care homes, day care',
    pattern:
      /Offices of (Physicians|Dentists|Other Health|Mental)|Hospitals|Nursing Care|Nursing and Residential|Outpatient|Medical and Diagnostic|Home Health|Ambulatory|Residential|Continuing Care|Community Care|Child Day Care|Individual and Family|Social Assistance|Community Food|Vocational Rehab|Emergency and Other Relief/
  },
  {
    id: 'food',
    label: 'Food & drink',
    examples: 'restaurants, bars',
    pattern: /Restaurants|Drinking Places|Special Food Services/
  },
  {
    id: 'retail',
    label: 'Retail',
    examples: 'shops, grocery, pharmacies, fuel',
    pattern:
      /Stores|Dealers|Gasoline Stations|Retailers|Florists|Used Merchandise|Vending|Direct Selling|Electronic Shopping/
  },
  {
    id: 'religious',
    label: 'Religious & civic',
    examples: 'churches, civic and social organizations',
    pattern:
      /Religious|Grantmaking|Civic and Social|Social Advocacy|Professional and Similar Organizations|Business, Professional, Labor|Political/
  },
  {
    id: 'personal',
    label: 'Personal & repair services',
    examples: 'hair and beauty, car repair, laundry, funeral homes',
    pattern:
      /Personal Care|Death Care|Drycleaning|Personal and Household Goods Repair|Automotive Repair|Other Personal|Repair and Maintenance|Laundry|Parking/
  },
  {
    id: 'transport',
    label: 'Transport & lodging',
    examples: 'transit stops, couriers, hotels, trucking',
    pattern:
      /Transit|Traveler Accommodation|Couriers|Warehousing|Transportation|Postal|Taxi|Rooming|RV |Pipeline|Freight|Trucking/
  },
  {
    id: 'recreation',
    label: 'Recreation & culture',
    examples: 'amusement, museums, cinemas, gambling',
    pattern:
      /Amusement|Gambling|Recreation|Museums|Performing Arts|Spectator Sports|Fitness|Motion Picture|Independent Artists|Libraries|Promoters|Sound Recording/
  },
  {
    id: 'government',
    label: 'Government & public safety',
    examples: 'police, courts, public offices',
    pattern:
      /Justice, Public Order|Administration of|Executive, Legislative|National Security|Space Research|Public Finance|International Affairs/
  },
  {
    id: 'information',
    label: 'Information & media',
    examples: 'telecom, broadcasting, publishing',
    pattern:
      /Telecommunications|Publishing|Publishers|Broadcasting|Data Processing|Information|Internet|Programming/
  },
  {
    id: 'business',
    label: 'Finance, real estate & business services',
    examples: 'banks, insurance, real estate, accounting, rental',
    pattern:
      /Credit|Depository|Insurance|Agencies, Brokerages|Securities|Financial|Real Estate|Lessors|Rental|Leasing|Professional, Scientific|Accounting|Legal Services|Architectural|Engineering|Management of Companies|Advertising|Administrative|Employment Services|Business Support|Travel Arrangement|Services to Buildings|Management, Scientific|Investigation and Security|Specialized Design|Computer Systems|Consulting|Research and Development|Photographic|Veterinary|Waste|Remediation|Facilities Support/
  },
  {
    id: 'external',
    label: 'Outside the zone',
    examples: 'the placeholder for work or school outside the zone',
    pattern: /^External$/
  }
];

const OTHER: PlaceGroup = {
  id: 'other',
  label: 'Other settings',
  examples: 'no category, or a title this table does not know'
};

// The groups in the order they are listed, "Other settings" last.
export const PLACE_GROUPS: readonly PlaceGroup[] = [
  ...RULES.map(({ id, label, examples }) => ({ id, label, examples })),
  OTHER
];

const BY_ID = new Map<PlaceGroupId, PlaceGroup>(
  PLACE_GROUPS.map((group) => [group.id, group])
);

export function placeGroupById(id: PlaceGroupId): PlaceGroup {
  return BY_ID.get(id) ?? OTHER;
}

/**
 * The group of a place from its category title. Anything that is not a
 * non-blank string (no category, null, a number) is "Other settings".
 */
export function placeGroupOf(category: unknown): PlaceGroupId {
  if (typeof category !== 'string') return 'other';
  const title = category.trim();
  if (title === '') return 'other';
  for (const rule of RULES) {
    if (rule.pattern.test(title)) return rule.id;
  }
  return 'other';
}
