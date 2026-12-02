import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Las pruebas de reglas necesitan el emulador de Firestore: se ejecutan con `npm run test:rules`.
    exclude: process.env.FIRESTORE_EMULATOR_HOST ? [] : ['tests/rules/**'],
  },
});
