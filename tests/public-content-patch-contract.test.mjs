import assert from 'node:assert/strict';
import test from 'node:test';

import {
  parseBrandPatch,
  parsePortfolioCreate,
  parsePortfolioPatch,
  parseSocialAccountPatch,
  parseTeamPatch,
} from '../src/modules/public-content/policy.ts';

// PATCH must be partial: omitted fields stay unchanged, never reset by
// create-schema defaults (isActive=false, cover/video=null, sections=[]).

test('portfolio PATCH omitting fields keeps them undefined', () => {
  assert.deepEqual(parsePortfolioPatch({}), {});
  assert.deepEqual(parsePortfolioPatch({ title: 'x' }), { title: 'x' });
  const parsed = parsePortfolioPatch({
    title: 'x',
    coverImageAssetId: null,
    videoAssetId: null,
    sections: [],
    isActive: true,
  });
  assert.equal(parsed.isActive, true);
  assert.equal(parsed.coverImageAssetId, null);
  assert.equal(parsed.videoAssetId, null);
  assert.deepEqual(parsed.sections, []);
  assert.equal(parsePortfolioPatch({ isActive: false }).isActive, false);
});

test('team/brand/social PATCH omitting fields keeps them undefined', () => {
  assert.deepEqual(parseTeamPatch({}), {});
  assert.deepEqual(parseBrandPatch({}), {});
  assert.deepEqual(parseSocialAccountPatch({}), {});
  assert.equal(parseTeamPatch({ isActive: true }).isActive, true);
  assert.equal(parseBrandPatch({ websiteUrl: null }).websiteUrl, null);
  assert.equal(
    parseSocialAccountPatch({ logoImageAssetId: null }).logoImageAssetId,
    null
  );
});

test('create schema still defaults isActive to false', () => {
  const created = parsePortfolioCreate({
    category: '商业影像',
    classification: 'c',
    title: 't',
    client: '',
    completedMonth: '2026-05',
    lead: '',
    overview: '',
    sections: [],
    sortOrder: 0,
  });
  assert.equal(created.isActive, false);
  assert.equal(created.coverImageAssetId, null);
});

test('patch schemas reject unknown keys', () => {
  assert.throws(
    () => parsePortfolioPatch({ nope: 1 }),
    (error) => error.code === 'PORTFOLIO_INVALID'
  );
  assert.throws(
    () => parseTeamPatch({ nope: 1 }),
    (error) => error.code === 'TEAM_MEMBER_INVALID'
  );
  assert.throws(
    () => parseBrandPatch({ nope: 1 }),
    (error) => error.code === 'BRAND_INVALID'
  );
  assert.throws(
    () => parseSocialAccountPatch({ nope: 1 }),
    (error) => error.code === 'SOCIAL_ACCOUNT_INVALID'
  );
});

const validPortfolioCreate = (overview = '基于 AI 工作流的商业影像案例') => ({
  category: '商业影像',
  classification: 'c',
  title: 't',
  client: '',
  completedMonth: '2026-05',
  lead: '',
  overview,
  sections: [],
  sortOrder: 0,
});

test('overview quality gate: create rejects pure-digit / placeholder text', () => {
  assert.throws(
    () => parsePortfolioCreate(validPortfolioCreate('11111111')),
    (error) => error.code === 'PORTFOLIO_INVALID'
  );
  assert.throws(
    () => parsePortfolioCreate(validPortfolioCreate('1234 5678')),
    (error) => error.code === 'PORTFOLIO_INVALID'
  );
  assert.throws(
    () => parsePortfolioCreate(validPortfolioCreate('占位')),
    (error) => error.code === 'PORTFOLIO_INVALID'
  );
});

test('overview quality gate: patch rejects pure-digit / placeholder text', () => {
  assert.throws(
    () => parsePortfolioPatch({ overview: '11111111' }),
    (error) => error.code === 'PORTFOLIO_INVALID'
  );
  assert.throws(
    () => parsePortfolioPatch({ overview: 'test' }),
    (error) => error.code === 'PORTFOLIO_INVALID'
  );
});

test('overview quality gate: real / empty overview saves, client and lead stay nullable', () => {
  const created = parsePortfolioCreate(validPortfolioCreate());
  assert.equal(created.overview, '基于 AI 工作流的商业影像案例');
  assert.equal(created.client, '');
  assert.equal(created.lead, '');
  assert.equal(parsePortfolioCreate(validPortfolioCreate('')).overview, '');
  assert.equal(
    parsePortfolioPatch({ overview: '真实概述文本' }).overview,
    '真实概述文本'
  );
  assert.equal(parsePortfolioPatch({ overview: '' }).overview, '');
  assert.equal(
    parsePortfolioPatch({ overview: undefined }).overview,
    undefined
  );
});
