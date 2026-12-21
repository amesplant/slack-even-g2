/// <reference types="vite/client" />

interface ImportMetaEnv {
  // Set to '1' to make fetchDay() return the sample data in src/dayMock.ts.
  readonly VITE_DAY_MOCK?: string
}
