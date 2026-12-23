module.exports = {
  testEnvironment: "node",
  roots: ["<rootDir>/test"],
  testMatch: ["**/{pay-rules,cors-contract,hardening}.test.js"],
  collectCoverageFrom: [
    "src/**/*.js",
    "!**/node_modules/**",
  ],
  coverageDirectory: "<rootDir>/coverage",
};
