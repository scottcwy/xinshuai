import assert from 'node:assert/strict';
import test from 'node:test';

import { academyCourses } from '../src/content/staraigc/academy';
import {
  filterPortfolio,
  getPortfolioCase,
  paginatePortfolio,
  portfolioCases,
} from '../src/content/staraigc/portfolio';
import { getTeamMember, teamMembers } from '../src/content/staraigc/team';

test('team data exposes four approved members and canonical role', () => {
  assert.equal(teamMembers.length, 4);
  assert.equal(getTeamMember('5')?.role, 'AIGC 讲师');
  assert.equal(getTeamMember('missing'), undefined);
});

test('portfolio lookup and four filters preserve approved ordering', () => {
  assert.deepEqual(
    portfolioCases.map((item) => item.id),
    ['5', '4', '3', '2', '1']
  );
  assert.equal(getPortfolioCase('1')?.client, '中大型销售团队');
  assert.equal(getPortfolioCase('missing'), undefined);
  assert.equal(filterPortfolio('全部').length, 5);
  assert.equal(filterPortfolio('AI 工作流').length, 3);
  assert.equal(filterPortfolio('商业影像').length, 2);
  assert.deepEqual(filterPortfolio('AIGC 培训'), []);
});

test('portfolio pagination keeps six cases per page and clamps page bounds', () => {
  const cases = Array.from({ length: 13 }, (_, index) => ({ id: `${index}` }));

  assert.deepEqual(paginatePortfolio(cases, 1), {
    items: cases.slice(0, 6),
    page: 1,
    pageCount: 3,
  });
  assert.deepEqual(paginatePortfolio(cases, 2), {
    items: cases.slice(6, 12),
    page: 2,
    pageCount: 3,
  });
  assert.deepEqual(paginatePortfolio(cases, 99), {
    items: cases.slice(12),
    page: 3,
    pageCount: 3,
  });
  assert.deepEqual(paginatePortfolio([], 4), {
    items: [],
    page: 1,
    pageCount: 0,
  });
});

test('academy courses link to the official academy site', () => {
  assert.equal(academyCourses.length, 4);
  for (const course of academyCourses) {
    assert.match(
      course.href,
      /^https:\/\/academy\.staraigc\.cn\/courses\/\d+$/
    );
  }
});
