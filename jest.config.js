module.exports = {
  projects: [
    {
      displayName: 'unit',
      preset: 'ts-jest',
      testEnvironment: 'node',
      roots: ['<rootDir>/test/unit'],
      testRegex: '.*\\.spec\\.ts$',
    },
    {
      displayName: 'integration',
      preset: 'ts-jest',
      testEnvironment: 'node',
      roots: ['<rootDir>/test/integration'],
      testRegex: '.*\\.spec\\.ts$',
      globalSetup: '<rootDir>/test/support/global-setup.ts',
      testTimeout: 60000,
    },
  ],
  // The integration suite shares one database: run files one at a time.
  maxWorkers: 1,
};
