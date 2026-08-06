import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createdAssignmentIdFromResponse,
  createdAssignmentVersionIdFromResponse,
} from '../src/routes/admin/-assignment-form-utils';

test('created assignment response yields only a non-empty direct id', () => {
  assert.equal(
    createdAssignmentIdFromResponse({ id: 'assignment-1' }),
    'assignment-1'
  );
  assert.equal(
    createdAssignmentIdFromResponse({ id: '  assignment-1  ' }),
    'assignment-1'
  );
});

test('missing assignment id is rejected without generating an edit URL', () => {
  assert.equal(createdAssignmentIdFromResponse({}), null);
  assert.equal(
    createdAssignmentIdFromResponse({ data: { id: 'assignment-1' } }),
    null
  );
  assert.equal(createdAssignmentIdFromResponse({ id: '   ' }), null);
  assert.equal(createdAssignmentIdFromResponse(null), null);
});

test('created assignment response exposes the direct current version id', () => {
  assert.equal(
    createdAssignmentVersionIdFromResponse({ currentVersionId: 'version-1' }),
    'version-1'
  );
  assert.equal(
    createdAssignmentVersionIdFromResponse({
      current_version_id: 'version-1',
    }),
    null
  );
  assert.equal(
    createdAssignmentVersionIdFromResponse({
      data: { currentVersionId: 'version-1' },
    }),
    null
  );
});
