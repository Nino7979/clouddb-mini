# DBaaS Mini QA Report

## Summary

- **Final checks:** 83 passed, 0 failing after fixes.
- **Bugs found:** 5 fixed; 1 medium security finding remains open.
- **Demo readiness:** Suitable for a controlled local course demo using test data. Not ready for public deployment until the open CSV export finding is fixed and the unverified operational scenarios are tested.
- **Test account/data safety:** All test accounts and databases were disposable and removed after testing. No existing user data or Docker volume was deleted or intentionally modified.

The totals combine the final 37-check API/MySQL integration run, 7 authentication input checks, and 39 browser/runtime checks. The browser checks were performed manually; there is no configured `npm test` script or checked-in automated integration suite.

## Environment and project checks

| Area | Result |
|---|---|
| Dependencies | `npm ls --depth=0` passed; installed top-level dependencies match the manifests. |
| Prisma | `npx prisma validate` passed. The system database is local SQLite. |
| MySQL/Docker | Shared MySQL container was RUNNING on host port `49987`; its data directory was mounted to the existing named volume. |
| API inventory | 16 API route files were reviewed. |
| Environment | Required session secret was configured; secret values were not printed or included here. |
| TypeScript | `npx tsc --noEmit` passed after the fixes. |
| Lint | `npm run lint` passed. |
| Build | `npm run build` passed with Next.js 16.4.6. |
| Diff hygiene | `git diff --check` passed; Git emitted only an existing README line-ending warning. |
| Test runner | No `test` script or automated test framework is configured. |

## Test results

### API and MySQL — 37/37 passed

The disposable fixtures exercised:

- SQL endpoint origin/content-type enforcement, same-origin JSON execution, and rejection of unauthorized requests.
- Per-user database creation, duplicate-name rejection for the same owner, and distinct schemas for different owners using the same logical name.
- Cross-user instance/schema isolation and scoped MySQL grants.
- Table and column CRUD, data insert/update/delete, NULL versus empty string versus zero, and NOT NULL enforcement.
- Browse pagination, filtering, sorting, and empty-table behavior.
- Primary, unique, regular, and foreign-key structures; column add/alter/drop.
- SQL SELECT/INSERT/UPDATE/DELETE, CREATE/ALTER/DROP, SHOW/DESCRIBE, multi-statement execution, and syntax-error reporting.
- SQL import and SQL/CSV export responses.

Five concurrent `SELECT 1` requests also succeeded.

### Authentication input handling — 7/7 passed

- Malformed JSON for register and login returns HTTP 400.
- Non-object JSON for register and login returns HTTP 400.
- Invalid registration password returns HTTP 400.
- Duplicate registration email returns HTTP 409.
- Incorrect password returns HTTP 401.

### Browser/runtime — 33/33 passed

- Registered disposable users and created disposable databases through the UI.
- Created a two-column table; Browse insert/update worked.
- Nullable-column NULL selection disabled its input and saved SQL NULL; unchecking re-enabled input and a subsequent edit saved normally.
- Sidebar expansion loaded columns directly under the table; selecting a column opened Structure, which showed the columns and primary index.
- The Structure **+ Add column** button opens the shared column form; submitting a test column persisted it through the API and refreshed Structure without leaving the tab.
- Ran `SELECT 1 AS qa_probe` in the SQL editor and saw the result.
- Import/Export controls rendered; SQL and CSV export actions displayed success notifications. The browser automation harness did not capture the file-download event itself; the API export responses were verified in the integration suite.
- Database deletion required confirmation and removed the disposable database from the console.
- Repeated navigation between two disposable databases loaded each table list without manual refresh; expanding one database collapsed the other.
- Switching between a disposable database with a table and an empty database showed the correct table/empty states; selecting a sidebar column loaded Structure.
- Wrong-password login was rejected; correct login succeeded; logout returned to the login page.
- Unauthenticated `/console` navigation redirected to login. A USER request to `/admin` received HTTP 403 from admin APIs and was redirected away.
- Responsive layout was measured at mobile (375 px), tablet (768 px), and desktop (1365 px). All had no document-level horizontal overflow after the fix.
- An invalid integer edit was rejected with HTTP 400 and an explicit error; the valid value was then restored.

## Bugs fixed

1. **SQL endpoint CSRF exposure:** Added strict Origin matching and required `application/json` for SQL POST requests. Same-origin JSON execution remains functional.
2. **Malformed authentication payloads:** Register and login now return HTTP 400 for malformed JSON and non-object JSON instead of returning a server error.
3. **Mobile horizontal overflow:** The database manager sidebar now stacks above the content on narrow screens and is height-limited/scrollable. The prior 360 px viewport overflow (448 px document width) is resolved.
4. **Local development HMR origin:** Added `127.0.0.1` to `allowedDevOrigins`, so browser testing through the loopback address no longer blocks Next.js HMR.
5. **Stale loading state on database switches:** Cross-database navigation could restore a cached manager stuck on “Loading Tables.” Switching to another database now performs a full document navigation, and table/schema loading flags are cleared when a request cannot start or initialization fails. A↔B navigation, empty-table state, and Structure loading were verified in the browser.

## Security review findings

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🟡 MEDIUM | `app/api/databases/[id]/sql/route.ts` | 19-43 | **Fixed:** SQL POST previously lacked Origin and JSON Content-Type checks, permitting cross-origin simple-request attempts. | 8/10 |
| 2 | 🟡 MEDIUM | `lib/mysql-web.ts` | 945-960 | **Open:** CSV export does not neutralize spreadsheet formula prefixes in untrusted cell values; opening such a CSV in spreadsheet software can interpret values as formulas. | 8/10 |

The CSV export finding remains open in accordance with the prior decision to fix only the SQL endpoint issue. Authentication, API ownership checks, cross-user access, and the SQL endpoint’s CSRF/content-type handling were exercised with disposable accounts. This was not a full penetration test; comprehensive XSS, CSRF coverage for every route, and resource-exhaustion testing were not performed.

## Multi-user authorization

- Same logical database names for separate users produced isolated schemas.
- Same-owner duplicate database creation was rejected.
- Requests for another user's instance/schema were denied (404/403 in the tested routes).
- User-role access to admin APIs returned 403; admin-only operations were tested using a disposable account and its role was restored before that account was removed.
- MySQL users were scoped to their generated schema in the tested fixtures.

## Not verified / limitations

- The shared MySQL container was not restarted: doing so could disrupt existing users. Volume persistence was checked by inspecting the running container's named-volume mount, not by restart-and-recovery testing.
- Large-volume performance, resource limits, connection-pool behavior under sustained load, and server-outage recovery were not tested.
- Full UI coverage of every modal, every data type, and all import-file failure/size/encoding cases was not performed. API tests covered representative CRUD, SQL, import, and export paths.
- A production deployment and real public-network security test were not performed.

## Overall assessment

The main local-demo flows—registration/login, role and ownership enforcement, shared MySQL database isolation, table/row management, SQL execution, basic import/export, and responsive database-manager layout—passed their stated checks. Before public exposure, fix the open CSV formula-injection finding and perform controlled restart/persistence and broader security testing.
