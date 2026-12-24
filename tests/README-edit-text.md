# Edit Text tests (v2.0.1)

    cd tests
    npm install
    npm run fixtures          # writes fixtures for the browser test
    npm test                  # engine suites, including edit-text-deep.mjs
    npm run test:edit-ui      # browser test of the Edit Text panel (Pro gate switched off for the test)
    npm run test:security     # shipped configuration: an invented license key must not unlock Pro

Notes:
- edit-text-ui.mjs serves the Studio with PRO_GATING_ENABLED set to false, so the locked tool can be tested.
- redact-test.mjs in this archive crashes at its final visual step on Node (canvas factory). The
  asserting version used in VaultPDF 1.x does not, and passes against this archive's engine.
