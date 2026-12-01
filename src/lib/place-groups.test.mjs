import assert from 'node:assert/strict';
import { test } from 'node:test';

const { PLACE_GROUPS, placeGroupById, placeGroupOf } = await import(
  './place-groups.ts'
);

// Every distinct top_category title of four public zones (runs 150, 155, 170
// and 178: Havre MT, Des Moines IA, Brooklyn MD, Barnsdall OK), each with the
// group chosen for it. The expected groups come from a separate Python script
// that applies the same ordered rules, then read through by hand.
const PUBLIC_TITLES = {
  'Accounting, Tax Preparation, Bookkeeping, and Payroll Services': 'business',
  'Activities Related to Credit Intermediation': 'business',
  'Activities Related to Real Estate': 'business',
  'Administration of Economic Programs': 'government',
  'Administration of Human Resource Programs': 'government',
  'Advertising, Public Relations, and Related Services': 'business',
  'Agencies, Brokerages, and Other Insurance Related Activities': 'business',
  'Amusement Parks and Arcades': 'recreation',
  'Apparel Accessories and Other Apparel Manufacturing': 'industry',
  'Architectural, Engineering, and Related Services': 'business',
  'Automobile Dealers': 'retail',
  'Automotive Equipment Rental and Leasing': 'business',
  'Automotive Parts, Accessories, and Tire Stores': 'retail',
  'Automotive Repair and Maintenance': 'personal',
  'Bakeries and Tortilla Manufacturing': 'industry',
  'Beer, Wine, and Liquor Stores': 'retail',
  'Beverage Manufacturing': 'industry',
  'Book Stores and News Dealers': 'retail',
  'Building Equipment Contractors': 'industry',
  'Building Finishing Contractors': 'industry',
  'Building Material and Supplies Dealers': 'retail',
  'Business Schools and Computer and Management Training': 'schools',
  'Business Support Services': 'business',
  'Cable and Other Subscription Programming': 'information',
  'Chemical and Allied Products Merchant Wholesalers': 'industry',
  'Child Day Care Services': 'health',
  'Civic and Social Organizations': 'religious',
  'Clay Product and Refractory Manufacturing': 'industry',
  'Clothing Stores': 'retail',
  'Coating, Engraving, Heat Treating, and Allied Activities': 'industry',
  'Colleges, Universities, and Professional Schools': 'schools',
  'Commercial and Industrial Machinery and Equipment Rental and Leasing':
    'business',
  'Community Food and Housing, and Emergency and Other Relief Services':
    'health',
  'Consumer Goods Rental': 'business',
  'Continuing Care Retirement Communities and Assisted Living Facilities for the Elderly':
    'health',
  'Couriers and Express Delivery Services': 'transport',
  'Data Processing, Hosting, and Related Services': 'information',
  'Death Care Services': 'personal',
  'Department Stores': 'retail',
  'Depository Credit Intermediation': 'business',
  'Direct Selling Establishments': 'retail',
  'Drinking Places (Alcoholic Beverages)': 'food',
  "Drugs and Druggists' Sundries Merchant Wholesalers": 'industry',
  'Drycleaning and Laundry Services': 'personal',
  'Educational Support Services': 'schools',
  'Electric Power Generation, Transmission and Distribution': 'industry',
  'Electrical Equipment Manufacturing': 'industry',
  'Electronic and Precision Equipment Repair and Maintenance': 'personal',
  'Electronics and Appliance Stores': 'retail',
  'Elementary and Secondary Schools': 'schools',
  'Employment Services': 'business',
  Florists: 'retail',
  'Foundation, Structure, and Building Exterior Contractors': 'industry',
  'Furniture Stores': 'retail',
  'Gambling Industries': 'recreation',
  'Gasoline Stations': 'retail',
  'General Medical and Surgical Hospitals': 'health',
  'General Merchandise Stores, including Warehouse Clubs and Supercenters':
    'retail',
  'General Rental Centers': 'business',
  'Glass and Glass Product Manufacturing': 'industry',
  'Grantmaking and Giving Services': 'religious',
  'Grocery Stores': 'retail',
  'Grocery and Related Product Merchant Wholesalers': 'industry',
  'Hardware, and Plumbing and Heating Equipment and Supplies Merchant Wholesalers':
    'industry',
  'Health and Personal Care Stores': 'retail',
  'Home Furnishings Stores': 'retail',
  'Home Health Care Services': 'health',
  'Household Appliance Manufacturing': 'industry',
  'Household Appliances and Electrical and Electronic Goods Merchant Wholesalers':
    'industry',
  'Individual and Family Services': 'health',
  'Insurance Carriers': 'business',
  'Interurban and Rural Bus Transportation': 'transport',
  'Investigation and Security Services': 'business',
  'Jewelry, Luggage, and Leather Goods Stores': 'retail',
  'Junior Colleges': 'schools',
  'Justice, Public Order, and Safety Activities': 'government',
  'Lawn and Garden Equipment and Supplies Stores': 'retail',
  'Legal Services': 'business',
  'Lessors of Real Estate': 'business',
  'Lumber and Other Construction Materials Merchant Wholesalers': 'industry',
  'Machinery, Equipment, and Supplies Merchant Wholesalers': 'industry',
  'Management of Companies and Enterprises': 'business',
  'Management, Scientific, and Technical Consulting Services': 'business',
  'Medical and Diagnostic Laboratories': 'health',
  'Metalworking Machinery Manufacturing': 'industry',
  'Motion Picture and Video Industries': 'recreation',
  'Motor Vehicle and Motor Vehicle Parts and Supplies Merchant Wholesalers':
    'industry',
  'Museums, Historical Sites, and Similar Institutions': 'recreation',
  'National Security and International Affairs': 'government',
  'Newspaper, Periodical, Book, and Directory Publishers': 'information',
  'Nondepository Credit Intermediation': 'business',
  'Nursing Care Facilities (Skilled Nursing Facilities)': 'health',
  'Nursing and Residential Care Facilities': 'health',
  'Office Supplies, Stationery, and Gift Stores': 'retail',
  'Offices of Dentists': 'health',
  'Offices of Other Health Practitioners': 'health',
  'Offices of Physicians': 'health',
  'Offices of Real Estate Agents and Brokers': 'business',
  'Other Ambulatory Health Care Services': 'health',
  'Other Amusement and Recreation Industries': 'recreation',
  'Other Financial Investment Activities': 'business',
  'Other Information Services': 'information',
  'Other Miscellaneous Manufacturing': 'industry',
  'Other Miscellaneous Store Retailers': 'retail',
  'Other Motor Vehicle Dealers': 'retail',
  'Other Personal Services': 'personal',
  'Other Professional, Scientific, and Technical Services': 'business',
  'Other Schools and Instruction': 'schools',
  'Other Specialty Trade Contractors': 'industry',
  'Other Telecommunications': 'information',
  'Other Transit and Ground Passenger Transportation': 'transport',
  'Other Transportation Equipment Manufacturing': 'industry',
  'Other Wood Product Manufacturing': 'industry',
  'Outpatient Care Centers': 'health',
  'Performing Arts Companies': 'recreation',
  'Personal Care Services': 'personal',
  'Personal and Household Goods Repair and Maintenance': 'personal',
  'Postal Service': 'transport',
  'Printing and Related Support Activities': 'industry',
  'Professional and Commercial Equipment and Supplies Merchant Wholesalers':
    'industry',
  'Promoters of Performing Arts, Sports, and Similar Events': 'recreation',
  'Psychiatric and Substance Abuse Hospitals': 'health',
  'RV (Recreational Vehicle) Parks and Recreational Camps': 'transport',
  'Radio and Television Broadcasting': 'information',
  'Rail Transportation': 'transport',
  'Religious Organizations': 'religious',
  'Remediation and Other Waste Management Services': 'business',
  'Residential Building Construction': 'industry',
  'Residential Intellectual and Developmental Disability, Mental Health, and Substance Abuse Facilities':
    'health',
  'Restaurants and Other Eating Places': 'food',
  'Scenic and Sightseeing Transportation': 'transport',
  'Scenic and Sightseeing Transportation, Land': 'transport',
  'Scheduled Air Transportation': 'transport',
  'Securities and Commodity Contracts Intermediation and Brokerage': 'business',
  'Services to Buildings and Dwellings': 'business',
  'Shoe Stores': 'retail',
  'Social Advocacy Organizations': 'religious',
  'Social Assistance': 'health',
  'Sound Recording Industries': 'recreation',
  'Special Food Services': 'food',
  'Specialized Design Services': 'business',
  'Specialized Freight Trucking': 'transport',
  'Specialty (except Psychiatric and Substance Abuse) Hospitals': 'health',
  'Specialty Food Stores': 'retail',
  'Spectator Sports': 'recreation',
  'Sporting Goods, Hobby, and Musical Instrument Stores': 'retail',
  'Steel Product Manufacturing from Purchased Steel': 'industry',
  'Support Activities for Air Transportation': 'transport',
  'Support Activities for Road Transportation': 'transport',
  'Support Activities for Water Transportation': 'transport',
  'Taxi and Limousine Service': 'transport',
  'Technical and Trade Schools': 'schools',
  'Transit and Ground Passenger Transportation': 'transport',
  'Travel Arrangement and Reservation Services': 'business',
  'Traveler Accommodation': 'transport',
  'Urban Transit Systems': 'transport',
  'Used Merchandise Stores': 'retail',
  'Utility System Construction': 'industry',
  'Warehousing and Storage': 'transport',
  'Waste Collection': 'business',
  'Waste Management and Remediation Services': 'business',
  'Waste Treatment and Disposal': 'business',
  'Wired and Wireless Telecommunications Carriers': 'information'
};

test('the 163 titles of four public zones all land in the group chosen for them', () => {
  const entries = Object.entries(PUBLIC_TITLES);
  assert.equal(entries.length, 163);
  for (const [title, expected] of entries) {
    assert.equal(placeGroupOf(title), expected, title);
  }
});

test('none of those titles falls through to "other"', () => {
  for (const title of Object.keys(PUBLIC_TITLES)) {
    assert.notEqual(placeGroupOf(title), 'other', title);
  }
});

test('the order of the rules keeps look-alike titles apart', () => {
  assert.equal(placeGroupOf('Residential Building Construction'), 'industry');
  assert.equal(
    placeGroupOf('Other Transportation Equipment Manufacturing'),
    'industry'
  );
  assert.equal(
    placeGroupOf('Nursing and Residential Care Facilities'),
    'health'
  );
  assert.equal(
    placeGroupOf('Grocery and Related Product Merchant Wholesalers'),
    'industry'
  );
  assert.equal(placeGroupOf('Grocery Stores'), 'retail');
  assert.equal(
    placeGroupOf('Automotive Equipment Rental and Leasing'),
    'business'
  );
  assert.equal(placeGroupOf('Automotive Repair and Maintenance'), 'personal');
  assert.equal(
    placeGroupOf('Business Schools and Computer and Management Training'),
    'schools'
  );
  assert.equal(placeGroupOf('Business Support Services'), 'business');
});

test('the placeholder for places outside the zone has a group of its own', () => {
  assert.equal(placeGroupOf('External'), 'external');
  assert.equal(placeGroupOf(' External '), 'external');
  // Only that exact title: a real title that merely contains the word is not it.
  assert.notEqual(placeGroupOf('External Affairs Office'), 'external');
});

test('a missing, blank or unknown category is "other"', () => {
  for (const value of [
    undefined,
    null,
    '',
    '   ',
    42,
    {},
    [],
    'Uncategorized',
    '?'
  ]) {
    assert.equal(placeGroupOf(value), 'other', String(value));
  }
  assert.equal(placeGroupOf('Some Industry Nobody Listed'), 'other');
});

test('surrounding spaces in a title do not matter', () => {
  assert.equal(
    placeGroupOf('  Restaurants and Other Eating Places \n'),
    'food'
  );
});

test('the group table is consistent', () => {
  const ids = PLACE_GROUPS.map((group) => group.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids.at(-1), 'other');
  assert.equal(
    new Set(PLACE_GROUPS.map((group) => group.label)).size,
    ids.length
  );
  for (const group of PLACE_GROUPS) {
    assert.ok(group.label.length > 0 && group.examples.length > 0);
    assert.equal(placeGroupById(group.id), group);
  }
  assert.equal(placeGroupById('no-such-group').id, 'other');
});
