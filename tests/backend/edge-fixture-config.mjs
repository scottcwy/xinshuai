import crypto from 'node:crypto';

export const FIXTURE_PASSWORD =
  'EdgeTest2026!x' +
  crypto.createHash('sha256').update('edge-fixture').digest('hex').slice(0, 8);

export const FIXTURE_USERS = {
  admin: { email: 'edge-admin@fixture.test', name: 'Edge Admin' },
  admin2: { email: 'edge-admin2@fixture.test', name: 'Edge Admin2' },
  teacherA: { email: 'edge-teacher-a@fixture.test', name: 'Edge Teacher A' },
  teacherB: { email: 'edge-teacher-b@fixture.test', name: 'Edge Teacher B' },
  learner: { email: 'edge-learner@fixture.test', name: 'Edge Learner' },
};

export function fixtureEnvironment(baseUrl) {
  return {
    EDGE_TEST_BASE_URL: baseUrl,
    EDGE_TEST_ADMIN_EMAIL: FIXTURE_USERS.admin.email,
    EDGE_TEST_ADMIN_PASSWORD: FIXTURE_PASSWORD,
    EDGE_TEST_ADMIN2_EMAIL: FIXTURE_USERS.admin2.email,
    EDGE_TEST_ADMIN2_PASSWORD: FIXTURE_PASSWORD,
    EDGE_TEST_TEACHER_A_EMAIL: FIXTURE_USERS.teacherA.email,
    EDGE_TEST_TEACHER_A_PASSWORD: FIXTURE_PASSWORD,
    EDGE_TEST_TEACHER_B_EMAIL: FIXTURE_USERS.teacherB.email,
    EDGE_TEST_TEACHER_B_PASSWORD: FIXTURE_PASSWORD,
    EDGE_TEST_LEARNER_EMAIL: FIXTURE_USERS.learner.email,
    EDGE_TEST_LEARNER_PASSWORD: FIXTURE_PASSWORD,
  };
}
