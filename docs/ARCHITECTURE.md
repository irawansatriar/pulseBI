# Architecture and UI standards

Current implementation notes, amended 2026-12-26.

## Runtime and build

PulseBI Studio is a vanilla JavaScript browser application using ES modules. Vite resolves dependencies and emits static assets into `dist/`. SheetJS 0.20.3 is installed from its official distribution and dynamically imported from a local build chunk when Excel is needed. There are no runtime CDN scripts, service workers, accounts, or data APIs in the application itself.

The store is the source of workspace state. Query results are derived from preserved source rows plus an ordered list of reversible steps. Dataset joins are materialized in dependency order; interactive changes refresh transitive dependents. Saved project version 2 includes source matrices and report filter state. Version 1 imports remain supported. Validation and derivation complete before a loaded project replaces the current workspace.

## Application tables

Interactive Data and Query previews use **TanStack Table v8** through `@tanstack/table-core`, with the product's existing gold/dark design. The framework-independent table model stays separate from DOM rendering.

- Search and numeric/date/text sorting run across the complete processed dataset before pagination.
- Controlled state lives in the store. Pagination clamps when results change and resets on search, sorting, or page-size changes. Data and Query previews each offer 25, 50, or 100 rows.
- Row identities combine the owning dataset ID with the row's index in the current materialized dataset. They remain stable across preview sorting, filtering, and paging; transformations create a new materialization. Records from different datasets keep their ownership identity.
- The application header remains above a bounded workspace. CSS grid/flex sizing uses actual ribbon/footer dimensions and `100dvh`, so wrapping controls are included in available-height calculations.
- Table column headers have opaque sticky backgrounds. Row containers own vertical/horizontal overflow. Record counts, page-size controls, and pagination sit outside the row scroll container.
- Column inspection and sorting have separate native buttons. Sort direction is exposed with `aria-sort`; row scroll regions and search are labelled. Dialogs trap keyboard focus, close with Escape, and return focus to their opener.
- Small screens keep table overflow internal, expose field/visual settings through a drawer, show query steps below the result, and stack report cards. Dialogs sit above headers and side panels.

Report table/matrix visuals remain bounded static snapshots with documented preview limits; they do not present themselves as complete paginated datasets. CSV export uses the full processed table. Existing import/export, table removal, query editing, visual filters, and report actions remain available.

## Verification

`npm test` covers parsing, table models, project restoration/validation, join dependencies, formula behavior, and filter cleanup. `npm run test:e2e` runs the production build in Chromium at 1440×1000 and 390×844. Geometry assertions check row scrolling, sticky column headers, visible pagination/application header, and document overflow. Workflow checks cover dialogs, local Excel parsing with external requests blocked, query paging, and project round trips.

These browser checks do not constitute exhaustive assistive-technology, Safari, Firefox, or real-device testing. PNG snapshots currently render charts/KPIs; table/matrix/slicer contents require PDF export.
