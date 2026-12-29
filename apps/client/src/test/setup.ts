import '@testing-library/jest-dom/vitest';
import { friendlyErrors } from '@sims/contracts';
import { cleanup, configure } from '@testing-library/react';
import { z } from 'zod';

z.config({ customError: friendlyErrors });

// Screens load on demand; under a full parallel run the first render of a
// screen can take several seconds on a busy machine, so allow findBy*
// queries up to 10 seconds, inside each test's 15 (vite.config.ts).
configure({ asyncUtilTimeout: 10_000 });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
