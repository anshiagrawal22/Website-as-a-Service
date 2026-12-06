import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The API tests reset and seed a Postgres database before they start
    hookTimeout: 180_000,
    testTimeout: 60_000,
  },
});
