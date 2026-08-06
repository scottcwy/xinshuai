import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  QueryClient,
  QueryObserver,
  type QueryKey,
} from '@tanstack/react-query';

import * as adminEditState from '../src/routes/admin/-admin-edit-state';
import { parseAdminBrand } from '../src/routes/admin/-brand-types';
import { portfolioSchema } from '../src/routes/admin/-cases-shared';
import { sortOrderInputSchema } from '../src/routes/admin/-content-editing-validation';
import { parseAdminPortfolioCase } from '../src/routes/admin/-portfolio-types';
import { parseAdminSocialAccount } from '../src/routes/admin/-social-account-types';
import { teamSchema } from '../src/routes/admin/-team-shared';
import { parseAdminTeamMember } from '../src/routes/admin/-team-types';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');
const { shouldHydrateEditForm } = adminEditState;

function requireAdminEditStateExport<T>(name: string): T {
  const value = Reflect.get(adminEditState, name);
  assert.equal(typeof value, 'function', `${name} must be exported`);
  return value as T;
}

const editPages = [
  'src/routes/admin/team.tsx',
  'src/routes/admin/brand.tsx',
  'src/routes/admin/social-links.tsx',
  'src/routes/admin/cases.tsx',
] as const;

test('structured content editors load a detail record before rendering or saving', async () => {
  for (const path of editPages) {
    const source = await read(path);

    assert.match(source, /const editDetailQuery = useQuery/);
    assert.match(source, /editDetailQuery\.data/);
    assert.match(source, /editForm\.reset\(/);
    assert.match(source, /const editReady =/);
    assert.match(source, /const editFormReady = isEditFormReady/);
    assert.match(source, /hydratedEditId/);
    assert.match(source, /if \(!editFormReady\) return/);
    assert.match(source, /editForm\.reset\((?:emptyForm|EMPTY_FORM)\)/);
    assert.match(source, /!editReady/);
    assert.match(source, /shouldHydrateEditForm/);
    assert.match(source, /editForm\.state\.isDirty/);
    assert.match(source, /setQueryData\(/);
    assert.doesNotMatch(source, /!editDetailQuery\.isFetching/);
  }

  const cases = await read('src/routes/admin/cases.tsx');
  assert.match(cases, /editForm\.reset\(toFormValue\(portfolioCase\)\)/);
});

test('structured content detail routes provide a read-protected full record', async () => {
  const routes = [
    ['portfolio/$caseId.ts', 'getAdminPortfolio'],
    ['team/$memberId.ts', 'getAdminTeam'],
    ['brands/$brandId.ts', 'getAdminBrand'],
    ['social-accounts/$accountId.ts', 'getAdminSocialAccount'],
  ] as const;

  for (const [route, getter] of routes) {
    const source = await read(`src/routes/api/admin/${route}`);
    assert.match(source, /async function GET/);
    assert.match(source, /requirePermission\(request, 'site-content\.read'\)/);
    assert.match(source, new RegExp(`respData\\(await ${getter}\\(`));
  }
});

test('team and social status mutations reconcile selected rows and toast with the returned state', async () => {
  const team = await read('src/routes/admin/team.tsx');
  const social = await read('src/routes/admin/social-links.tsx');

  for (const source of [team, social]) {
    assert.match(
      source,
      /onSuccess: \(updated: Admin(?:TeamMember|SocialAccount)\) =>/
    );
    assert.match(source, /setEditing(?:Member|Account)\(\(current\) =>/);
    assert.match(source, /updated\.isActive/);
  }
  assert.match(
    team,
    /updated\.isActive \? '团队成员已启用' : '团队成员已停用'/
  );
  assert.match(
    social,
    /updated\.isActive \? '社交账号已启用' : '社交账号已停用'/
  );
});

test('case save exposes both validation and request failure feedback', async () => {
  const source = await read('src/routes/admin/cases.tsx');

  assert.match(source, /onSubmitInvalid:/);
  assert.match(source, /function handleCaseSaveError/);
  assert.match(source, /toast\.error\('案例保存失败/);
  assert.match(source, /handleCaseSaveError\(error/);
  assert.match(source, /toast\.success\('案例已更新'\)/);
});

test('structured content Select controls always provide a valid controlled value', async () => {
  const casesFields = await read('src/routes/admin/-cases-form-fields.tsx');
  const brand = await read('src/routes/admin/brand.tsx');

  assert.match(
    casesFields,
    /value=\{field\.state\.value \|\| CATEGORIES\[0\]\}/
  );
  assert.match(
    brand,
    /value=\{field\.state\.value === true \? 'true' : 'false'\}/
  );
});

test('numeric edit schemas accept TextField strings and reject invalid sort values', () => {
  const team = {
    name: '成员',
    role: '职位',
    location: '',
    experience: '',
    education: '',
    honors: '',
    bio: '',
    experienceItems: [],
    portraitImageAssetId: '',
    portfolioCaseIds: [],
    sortOrder: '12',
  };
  const portfolio = {
    category: 'AI 工作流',
    classification: '分类',
    title: '案例',
    client: '',
    completedMonth: '2026-01',
    lead: '',
    coverImageAssetId: '',
    videoAssetId: '',
    overview: '',
    sections: [],
    sortOrder: '12',
  };

  assert.equal(teamSchema.safeParse(team).success, true);
  assert.equal(portfolioSchema.safeParse(portfolio).success, true);
  assert.equal(sortOrderInputSchema.safeParse('12').success, true);
  assert.equal(
    teamSchema.safeParse({ ...team, sortOrder: 'not-a-number' }).success,
    false
  );
  assert.equal(
    portfolioSchema.safeParse({ ...portfolio, sortOrder: '100001' }).success,
    false
  );
  assert.equal(sortOrderInputSchema.safeParse('1.5').success, false);
});

test('edit detail adapters reject incomplete records before form hydration', () => {
  const team = {
    id: 'team-1',
    name: '成员',
    role: '职位',
    location: '',
    experience: '',
    education: '',
    honors: '',
    bio: '',
    experienceItems: [],
    portraitImageAssetId: null,
    portfolioCaseIds: [],
    sortOrder: 0,
    isActive: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  const portfolio = {
    id: 'case-1',
    category: 'AI 工作流',
    classification: '分类',
    title: '案例',
    client: '',
    completedMonth: '2026-01',
    lead: '',
    coverImageAssetId: null,
    videoAssetId: null,
    overview: '',
    sections: [],
    sortOrder: 0,
    isActive: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  const brand = {
    id: 'brand-1',
    name: '品牌',
    logoImageAssetId: null,
    websiteUrl: null,
    sortOrder: 0,
    isActive: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  const social = {
    id: 'social-1',
    name: '社交账号',
    logoImageAssetId: null,
    url: null,
    sortOrder: 0,
    isActive: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  assert.equal(parseAdminTeamMember(team).id, 'team-1');
  assert.equal(parseAdminPortfolioCase(portfolio).id, 'case-1');
  assert.equal(parseAdminBrand(brand).id, 'brand-1');
  assert.equal(parseAdminSocialAccount(social).id, 'social-1');
  assert.throws(() =>
    parseAdminTeamMember({ ...team, experienceItems: 'malformed' })
  );
  assert.throws(() =>
    parseAdminPortfolioCase({ ...portfolio, sections: null })
  );
  assert.throws(() =>
    parseAdminPortfolioCase({ ...portfolio, category: 'unknown-category' })
  );
  assert.throws(() => parseAdminBrand({ ...brand, isActive: 'false' }));
  assert.throws(() => parseAdminSocialAccount({ ...social, sortOrder: '0' }));
});

test('edit hydration resets only when the record matches and the form is safe to replace', () => {
  assert.equal(
    shouldHydrateEditForm({
      editingId: 'record-1',
      detailId: 'record-1',
      hydratedId: null,
      isDirty: false,
    }),
    true
  );
  assert.equal(
    shouldHydrateEditForm({
      editingId: 'record-1',
      detailId: 'record-1',
      hydratedId: 'record-1',
      isDirty: true,
    }),
    false
  );
  assert.equal(
    shouldHydrateEditForm({
      editingId: 'record-1',
      detailId: 'record-1',
      hydratedId: 'record-1',
      isDirty: false,
    }),
    true
  );
  assert.equal(
    shouldHydrateEditForm({
      editingId: 'record-1',
      detailId: 'record-2',
      hydratedId: null,
      isDirty: false,
    }),
    false
  );
});

test('cached detail cannot enable saving before the current form is hydrated', () => {
  const isEditFormReady =
    requireAdminEditStateExport<
      (input: {
        detailReady: boolean;
        editingId: string | null;
        hydratedId: string | null;
      }) => boolean
    >('isEditFormReady');

  assert.equal(
    isEditFormReady({
      detailReady: true,
      editingId: 'record-1',
      hydratedId: null,
    }),
    false
  );
  assert.equal(
    isEditFormReady({
      detailReady: true,
      editingId: 'record-1',
      hydratedId: 'record-1',
    }),
    true
  );
  assert.equal(
    isEditFormReady({
      detailReady: false,
      editingId: 'record-1',
      hydratedId: 'record-1',
    }),
    false
  );
});

test('detail validation remains blocked across network errors until a valid response succeeds', () => {
  const resolveDetailValidationBlock = requireAdminEditStateExport<
    (input: {
      blockedId: string | null;
      detailId: string | null;
      editingId: string | null;
      error: unknown;
      isSuccess: boolean;
    }) => string | null
  >('resolveDetailValidationBlock');
  const DetailValidationError = requireAdminEditStateExport<
    new (message: string) => Error
  >('AdminDetailValidationError');

  let blockedId = resolveDetailValidationBlock({
    blockedId: null,
    detailId: 'record-1',
    editingId: 'record-1',
    error: new DetailValidationError('malformed'),
    isSuccess: false,
  });
  assert.equal(blockedId, 'record-1');

  blockedId = resolveDetailValidationBlock({
    blockedId,
    detailId: 'record-1',
    editingId: 'record-1',
    error: new Error('offline'),
    isSuccess: false,
  });
  assert.equal(blockedId, 'record-1');

  blockedId = resolveDetailValidationBlock({
    blockedId,
    detailId: 'record-1',
    editingId: 'record-1',
    error: null,
    isSuccess: true,
  });
  assert.equal(blockedId, null);
});

test('a committed write with an invalid response is not retryable', () => {
  const parseAdminMutationResponse = requireAdminEditStateExport<
    <T>(input: unknown, parse: (value: unknown) => T) => T
  >('parseAdminMutationResponse');
  const canRetryAdminMutation = requireAdminEditStateExport<
    (error: unknown) => boolean
  >('canRetryAdminMutation');
  const MutationResponseValidationError = requireAdminEditStateExport<
    new (...args: never[]) => Error
  >('AdminMutationResponseValidationError');

  let error: unknown;
  try {
    parseAdminMutationResponse({ id: 'record-1' }, parseAdminBrand);
  } catch (caught) {
    error = caught;
  }

  assert.ok(error instanceof MutationResponseValidationError);
  assert.equal(canRetryAdminMutation(error), false);
  assert.equal(canRetryAdminMutation(new Error('offline')), true);
});

test('validated detail survives a network refetch error but fails closed on malformed data', async () => {
  const isEditDetailReady =
    requireAdminEditStateExport<
      (input: {
        editingId: string | null;
        detailId: string | null;
        error: unknown;
      }) => boolean
    >('isEditDetailReady');
  const DetailValidationError = requireAdminEditStateExport<
    new (...args: never[]) => Error
  >('AdminDetailValidationError');
  const detail = {
    id: 'brand-1',
    name: '品牌',
    logoImageAssetId: null,
    websiteUrl: null,
    sortOrder: 0,
    isActive: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  let response: unknown = detail;
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const observer = new QueryObserver(queryClient, {
    queryKey: ['admin-brand-detail', detail.id],
    queryFn: async () => {
      if (response instanceof Error) throw response;
      return parseAdminBrand(response);
    },
  });

  let result = await observer.refetch();
  assert.equal(result.isSuccess, true);
  assert.equal(
    isEditDetailReady({
      editingId: detail.id,
      detailId: result.data?.id ?? null,
      error: result.error,
    }),
    true
  );

  response = new Error('offline');
  result = await observer.refetch();
  assert.equal(result.isError, true);
  assert.equal(result.data?.id, detail.id);
  assert.equal(
    isEditDetailReady({
      editingId: detail.id,
      detailId: result.data?.id ?? null,
      error: result.error,
    }),
    true
  );

  response = { ...detail, isActive: 'false' };
  result = await observer.refetch();
  assert.equal(result.isError, true);
  assert.equal(result.data?.id, detail.id);
  assert.ok(result.error instanceof DetailValidationError);
  assert.equal(
    isEditDetailReady({
      editingId: detail.id,
      detailId: result.data?.id ?? null,
      error: result.error,
    }),
    false
  );

  observer.destroy();
});

type ReconcileActiveListCaches = (
  queryClient: QueryClient,
  queryKey: QueryKey,
  updated: { id: string; isActive: boolean },
  previousIsActive: boolean
) => void;

test('active to inactive status writes remove stale filtered rows and update totals', () => {
  const reconcileActiveListCaches =
    requireAdminEditStateExport<ReconcileActiveListCaches>(
      'reconcileActiveListCaches'
    );
  const queryClient = new QueryClient();
  const record = { id: 'record-1', isActive: true };
  queryClient.setQueryData(['admin-team', 1, 'all'], {
    items: [record],
    total: 1,
    page: 1,
    pageSize: 10,
  });
  queryClient.setQueryData(['admin-team', 1, 'active'], {
    items: [record],
    total: 1,
    page: 1,
    pageSize: 10,
  });
  queryClient.setQueryData(['admin-team', 1, 'inactive'], {
    items: [],
    total: 0,
    page: 1,
    pageSize: 10,
  });

  reconcileActiveListCaches(
    queryClient,
    ['admin-team'],
    { ...record, isActive: false },
    true
  );

  assert.deepEqual(
    queryClient.getQueryData<{ items: (typeof record)[]; total: number }>([
      'admin-team',
      1,
      'active',
    ]),
    { items: [], total: 0, page: 1, pageSize: 10 }
  );
  assert.equal(
    queryClient.getQueryData<{ total: number }>(['admin-team', 1, 'inactive'])
      ?.total,
    1
  );
  assert.equal(
    queryClient.getQueryData<{ items: (typeof record)[] }>([
      'admin-team',
      1,
      'all',
    ])?.items[0]?.isActive,
    false
  );
});

test('inactive to active status writes remove stale filtered rows and update totals', () => {
  const reconcileActiveListCaches =
    requireAdminEditStateExport<ReconcileActiveListCaches>(
      'reconcileActiveListCaches'
    );
  const queryClient = new QueryClient();
  const record = { id: 'record-1', isActive: false };
  queryClient.setQueryData(['admin-social-accounts', 1, 'active'], {
    items: [],
    total: 0,
    page: 1,
    pageSize: 10,
  });
  queryClient.setQueryData(['admin-social-accounts', 1, 'inactive'], {
    items: [record],
    total: 1,
    page: 1,
    pageSize: 10,
  });

  reconcileActiveListCaches(
    queryClient,
    ['admin-social-accounts'],
    { ...record, isActive: true },
    false
  );

  assert.equal(
    queryClient.getQueryData<{ total: number }>([
      'admin-social-accounts',
      1,
      'active',
    ])?.total,
    1
  );
  assert.deepEqual(
    queryClient.getQueryData<{ items: (typeof record)[]; total: number }>([
      'admin-social-accounts',
      1,
      'inactive',
    ]),
    { items: [], total: 0, page: 1, pageSize: 10 }
  );
});

test('cache-writing PATCH responses pass through runtime adapters', async () => {
  const pages = [
    ['src/routes/admin/team.tsx', 'parseAdminTeamMember'],
    ['src/routes/admin/brand.tsx', 'parseAdminBrand'],
    ['src/routes/admin/social-links.tsx', 'parseAdminSocialAccount'],
    ['src/routes/admin/cases.tsx', 'parseAdminPortfolioCase'],
  ] as const;

  for (const [path, parser] of pages) {
    const source = await read(path);
    assert.match(source, /apiPatch<unknown>/);
    assert.doesNotMatch(source, /apiPatch<Admin/);
    assert.match(source, /parseAdminMutationResponse/);
    assert.match(source, /canRetryAdminMutation/);
    assert.ok(
      (source.match(
        new RegExp(`parseAdminMutationResponse\\(response, ${parser}\\)`, 'g')
      )?.length ?? 0) >= 2,
      `${path} must validate edit and toggle PATCH responses`
    );
  }
});

test('edit dialogs surface failures from both field saves and status toggles', async () => {
  const team = await read('src/routes/admin/team.tsx');
  const social = await read('src/routes/admin/social-links.tsx');
  const cases = await read('src/routes/admin/cases.tsx');

  assert.match(
    team,
    /renderWriteState\(\[editMutation, toggleActiveMutation\]\)/
  );
  assert.match(
    social,
    /renderWriteState\(\[editMutation, toggleActiveMutation\]\)/
  );
  assert.match(team, /retryWrite\(\[[\s\S]*toggleActiveMutation[\s\S]*\]\)/);
  assert.match(
    social,
    /toggleActiveMutation\.mutate\(toggleActiveMutation\.variables\)/
  );
  assert.match(
    cases,
    /renderWriteState\(\[editMutation, toggleActiveMutation\]\)/
  );
});
