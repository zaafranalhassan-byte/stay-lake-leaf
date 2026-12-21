# Same-day bookings

- [x] Update date validation, admin form, and both calendars without restoring MCP.
- [ ] Apply and verify the date constraint and reserved-range migration (blocked: connected database is unreachable).
- [x] Run 22 regression tests, including all six noon-to-noon examples and mocked Sheets output; browser-check actual date controls without a test user.
- [x] Implement Asia/Dhaka noon-to-noon day counts and calendar blocking.
- [x] Show Dhaka day counts and dd/mm/yyyy dates in booking lists, dialog, users and Sheets.
- [x] Replace dialog date fields with Calendar/Popover and separate time inputs.
- [ ] Apply pending migration, verify constraint, then remove the pending SQL and this roadmap (blocked: database unreachable).
- [ ] Verify saving bookings and live Sheets sync against the connected database (blocked: database unreachable; no test user created).