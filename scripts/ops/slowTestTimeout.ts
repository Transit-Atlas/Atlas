/** The time a test gets where vitest's 5 s default is too short on a busy Mac or runner: the pipeline tests (CIV-5076)
    and the guard tests (CIV-7390). */
export const SLOW_TEST_TIMEOUT_MS = 30_000;
