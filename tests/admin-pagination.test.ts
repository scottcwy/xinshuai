import assert from 'node:assert/strict';
import test from 'node:test';

type FetchAllPages = <T>(
  fetchPage: (
    page: number,
    pageSize: number
  ) => Promise<{
    items: T[];
    total: number;
  }>,
  pageSize: number
) => Promise<{ items: T[]; total: number }>;

async function loadFetchAllPages() {
  const module =
    (await import('../src/lib/api-client')) as typeof import('../src/lib/api-client') & {
      fetchAllPages?: FetchAllPages;
    };
  assert.equal(typeof module.fetchAllPages, 'function');
  return module.fetchAllPages as FetchAllPages;
}

test('fetchAllPages reads every page required by the frozen total', async () => {
  const fetchAllPages = await loadFetchAllPages();
  const calls: Array<{ page: number; pageSize: number }> = [];
  const result = await fetchAllPages(async (page, pageSize) => {
    calls.push({ page, pageSize });
    const pages: Record<number, string[]> = {
      1: ['one', 'two'],
      2: ['three', 'four'],
      3: ['five'],
    };
    return {
      items: pages[page] ?? [],
      total: 5,
    };
  }, 2);

  assert.deepEqual(result, {
    items: ['one', 'two', 'three', 'four', 'five'],
    total: 5,
  });
  assert.deepEqual(calls, [
    { page: 1, pageSize: 2 },
    { page: 2, pageSize: 2 },
    { page: 3, pageSize: 2 },
  ]);
});

test('fetchAllPages stops on an empty page even when total is stale', async () => {
  const fetchAllPages = await loadFetchAllPages();
  const calls: number[] = [];
  const result = await fetchAllPages(async (page) => {
    calls.push(page);
    return { items: page === 1 ? ['only'] : [], total: 3 };
  }, 2);

  assert.deepEqual(result, { items: ['only'], total: 3 });
  assert.deepEqual(calls, [1, 2]);
});
