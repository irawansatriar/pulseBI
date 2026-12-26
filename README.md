# PulseBI Studio

A local-first data preparation and report builder. Import a spreadsheet or text dataset, inspect its quality, apply reversible query steps, and build reports with charts, KPIs, tables, and slicers.

The app runs in your browser. It does not need an account, database, API key, or application backend. Node.js is used to develop and build the app; the finished build is static files.

![PulseBI Studio report builder](docs/overview.png)

## Quick start

You need [Git](https://git-scm.com/downloads), [Node.js](https://nodejs.org/) **22.12 or newer** (Node 24 recommended), npm, and a current Chrome, Edge, Firefox, or Safari browser. Internet access is needed for the initial dependency installation.

```sh
git clone https://github.com/irawansatriar/pulseBI.git
cd pulseBI
npm ci
npm run dev
```

Open **http://127.0.0.1:8080**. Stop the server with **Ctrl+C**. If you use nvm, run `nvm install` and `nvm use` in the repository before `npm ci`.

This is a private repository. The owner must invite your GitHub account before you can clone it. A “Repository not found” error can mean you are signed into the wrong account or have not accepted the invitation. Authenticate with GitHub CLI (`gh auth login`) or use your usual GitHub SSH/token setup; GitHub account passwords cannot authenticate Git HTTPS operations.

Already have the original local checkout? Its directory may be named `powerbi-studio`; run the npm commands inside that directory. Do not open `index.html` directly or serve the source with a generic file server: npm dependencies need Vite to resolve them.

## Try it in five minutes

1. Click **Load Retail Sample** on the welcome screen. The sample data is synthetic; HR and Web Traffic samples are also in **Samples**.
2. In **Data**, search all rows, choose 25/50/100 rows per page, and use the arrow button beside a column name to sort. Click the column name to inspect its type, missing values, uniqueness, and distribution. Sorting/searching affect the preview; they do not rewrite the dataset.
3. Open **Query**. Try **Trim**, **Dedup**, **Fill Nulls**, **Filter Rows**, or **fx Formula**. Applied steps can be disabled, reordered, or removed. **Save Copy** makes an independent table from the current result.
4. Open **Report** for an automatic draft. Select a visual and change its title, dataset, fields, aggregation, or filter in **Visualizations & Wells**. Add visuals from the ribbon and pages with **+ Page**.
5. Click **Save** to download a `.pulsebi.json` project. Reopen it with **Load**. Use **Export CSV** for the active table's complete processed data, or the report's **PDF / PNG** actions for a snapshot.

On a narrow screen, **Fields & visuals** opens the dataset/field/visual settings drawer. Query steps remain below the preview. Desktop report cards can be dragged by their header and resized from their corner; mobile cards use a stacked layout.

## Importing data

| Input | How to import | Notes |
| --- | --- | --- |
| CSV, TSV, TXT | **Get Data** or drag a file onto the app | Comma, tab, semicolon, and pipe delimiters are detected. Quoted fields, embedded newlines, and UTF-8 BOM are supported. |
| JSON | Upload or **Paste Data** | Arrays of objects, nested records, and common `data` / `rows` / `records` wrappers are recognized. Nested objects become dotted columns; arrays become text. |
| NDJSON / JSONL | Upload or paste | One JSON object per line. |
| XLSX, XLS, ODS | Upload | Choose one or more worksheets when prompted. Empty sheets are skipped. The Excel parser is bundled locally; no CDN is contacted at runtime. |
| Spreadsheet clipboard | **Paste Data** | Copy a rectangular range including its headers, then paste it into the dialog. |
| HTTP(S) endpoint | **From URL** | The endpoint must return CSV or JSON and allow browser CORS. Requests time out after 30 seconds. |
| Saved workspace | **Load** or drop a `.pulsebi.json` file | Replaces the current workspace; save your current project first. |

For delimited files, the header is inferred from the first ten rows. **Header row** lets you correct it. Changing the header row resets the table's query steps and type overrides. Duplicate and blank headers receive unique names so columns are not overwritten.

Type inference recognizes text, category, ID, boolean, numeric, currency, percentage, date, datetime, email, and URL columns. You can override a type in the column inspector, or select **Re-detect** to clear overrides. Type overrides control interpretation/profiling; they are not a general-purpose data conversion step.

## Preparing data with Query

- **Clean:** trim whitespace, remove duplicate rows, drop rows with missing cells, fill missing values, replace values/text, and change text case.
- **Filter & Sort:** add persistent row filters or sort the processed table.
- **Columns:** calculate a field, split/merge columns, or drop columns.
- **Shape:** group by dimensions and aggregate measures, or join another loaded table with a left/inner/right/full join.

Formulas reference columns in brackets. For example:

```text
ROUND([Revenue] - [Cost], 2)
IF([Revenue] > 0, ROUND(([Revenue] - [Cost]) / [Revenue] * 100, 1), 0)
CONCAT(UPPER([Region]), " / ", [Category])
```

Available functions: `ROUND`, `ABS`, `MIN`, `MAX`, `IF`, `UPPER`, `LOWER`, `TRIM`, `LEN`, `CONCAT`, `COALESCE`, and `NUM`. Arithmetic, comparison, `AND`/`OR`, boolean/null literals, and parentheses are supported. Formula input is parsed by the app; it does not execute JavaScript.

The source is retained separately from the processed result. Each enabled step runs in order. Failed steps show an error in **Applied Steps** and the pipeline continues; review errors before exporting. Joins refresh when their dependencies change, including chained joins. Circular join dependencies are rejected. Join keys are matched after trimming and converting to lowercase; blank keys can match one another.

## Building and exporting reports

Visuals include bar, column, line, area, donut, pie, scatter, KPI, matrix, table, and slicer. Field settings vary by visual. Use the palette selector to change colors. Clicking supported chart marks or slicer values filters other visuals that use the same dataset. Clear active filters with the filter bar.

**Auto-Draft** replaces the active page's visuals. **Clear Page**, deleting a table/visual/page, clearing query steps, and changing source headers modify the workspace immediately. Save a project before experimenting if you need to restore it.

| Export | Contains |
| --- | --- |
| **Save** (`.pulsebi.json`) | All datasets, original source matrices when available, type overrides, query steps, report pages, visual layout, palette, selected view, and active cross-filters. Version 1 projects are accepted; new saves use version 2. |
| **Export CSV** | Every processed row/column of the active dataset, including rows beyond the current preview page. Preview search/sort and report filters do not limit this export. |
| **PDF** | Browser print dialog for the active report page. Choose **Save as PDF**. Enable background graphics for the intended styling. |
| **PNG** | Active-page chart/KPI snapshot at 2× resolution. Table, matrix, and slicer contents are currently omitted; use PDF for those visuals. |

Report tables show up to 7 columns and 25 rows; matrices with a column field show up to 8 column categories and 12 row groups; slicers show up to 60 distinct values. Matrices without a column field use the Top N setting (defaulting to 12 when unset/zero). These are visual preview limits. Use Data/Query or CSV export to inspect the full dataset.

## Saving, privacy, and offline use

- **Save before reloading or closing the tab.** Datasets and report edits live in memory; there is no automatic workspace recovery. Only the light/dark theme preference is stored in browser local storage.
- Imported local files are processed in the browser. There is no app data upload, analytics, or application database. **From URL** deliberately contacts the endpoint you provide.
- A saved project contains original data as well as query/report definitions. Share it only with people who should have that data. Generated `.pulsebi.json` files are excluded from Git by default.
- After installing dependencies, the dev server or built app can process local files without internet, including Excel. A local/static server must still be running. The app is not an installable offline PWA.
- Very large datasets can become slow: profiling, transforms, and rendering run in the browser, largely on the main thread. There is no guaranteed large-file limit; try representative files on the target machine.
- Dates follow the browser's date parsing rules, so ambiguous dates such as `01/02/2026` can be misinterpreted. Prefer ISO dates (`2026-02-01`). Numeric parsing expects `.` decimals and `,` thousands separators; locale-specific formats may need cleaning.
- Quality “valid” percentages measure non-missing cells; they are not full schema-validation scores. Empty strings and tokens such as `null`, `n/a`, `na`, and `-` count as missing.

## Production build and local preview

```sh
npm ci
npm run check
npm run preview
```

`check` runs the unit/regression tests and builds the app. `preview` serves the resulting `dist/` at **http://127.0.0.1:8080**. Rebuild after changing source files. For another port:

```sh
npm run dev -- --port 8081
# Or, after building:
npm run preview -- --port 8081
```

You can also serve the built app with Python 3:

```sh
npm run build
python3 serve.py --port 8080
```

On Windows, use `py -3 serve.py --port 8080` if `python3` is unavailable. The Python helper serves **dist/** only; it does not resolve source imports or build the app.

For static hosting, publish only the contents of **dist/**. The build uses relative asset paths and works in a hosting subdirectory. No app server or environment variables are required. The local servers bind to `127.0.0.1` by default and are for local development/preview. A hosted copy has no built-in authentication; configure access restrictions with your hosting provider if required.

## Tests and contributor workflow

```sh
npm ci
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

On Linux CI, use `npx playwright install --with-deps chromium` to install browser system dependencies. Browser tests start and stop their own production preview server on **4173**; keep that port free.

The regression suite covers parsing, Excel without a CDN/browser global, full-dataset table search/sort, pagination, safe formulas, project validation, restored IDs, chained joins, and stale cross-filter cleanup. Playwright exercises the built app at desktop and mobile viewport sizes, including sticky headers/footers, keyboard dialogs, Excel import with external requests blocked, and save/load workflows.

For a contribution: create a branch, make your change, run the relevant tests and production build, and open a pull request with the behavior change and validation results. Commit `package-lock.json` with dependency changes. Do not commit imported business data, exported projects, `node_modules/`, or `dist/`.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| GitHub says “Repository not found” | Accept the invitation, check the repository URL, and authenticate as the invited GitHub account. |
| `npm` / `node` not found, or engine warning | Install Node 22.12+ (24 recommended), reopen the terminal, and check `node --version`. |
| Installation cannot download SheetJS | Allow `cdn.sheetjs.com` through your network/proxy. The lockfile uses the official 0.20.3 package, not the older npm registry release. |
| Blank page or unresolved package imports | Use `npm run dev`, or build and preview `dist/`. Do not open the HTML with `file://` or run the old source-only Python workflow. |
| Port 8080/4173 is occupied | Stop the other server. For manual dev/preview use `-- --port 8081`; browser tests need port 4173. |
| URL import fails | Check the endpoint, HTTPS/mixed-content restrictions, CORS headers, HTTP response, and the 30-second timeout. Download and import the file if the endpoint does not allow browser access. |
| Column headings look wrong | Choose the correct header row; for title/preamble-heavy files, place headers within the first ten rows. |
| Join has no matches or reports an error | Load both tables, select valid keys, inspect whitespace/case and key types, and review the step error. |
| Data disappeared after refresh | Load your last saved `.pulsebi.json`. Unsaved in-memory work cannot be recovered. |
| Saved project will not load | Use a valid version 1/2 project. Invalid/duplicate IDs, malformed rows/layouts, unsupported versions, and circular joins are rejected without replacing the current workspace. |
| PNG has empty table/slicer cards | This is a current snapshot limitation; export PDF instead. |
| Playwright cannot find a browser | Run `npx playwright install chromium` after installing/updating dependencies. |

## Code map

```text
index.html                 App shell, controls, and dialogs
styles.css                 Brand, responsive layout, tables, and print styles
js/app.js                  Imports, events, and data/query views
js/parser.js               Input parsing, type inference, and profiling
js/store.js                Workspace, query state, report pages, save/load
js/project.js              Project validation and dependency ordering
js/transforms.js           Reversible query engine and formula parser
js/transformModals.js      Query-step editors
js/grid.js / gridView.js   TanStack Table v8 row models and branded rendering
js/reportUi.js / charts.js Report canvas, visual settings, charts, export
js/modals.js               Dialog focus and keyboard behavior
js/samples.js              Synthetic example data
tests/                    Regression and desktop/mobile browser tests
vite.config.js            Development and static production build
serve.py                  Optional Python server for dist/
```

See [Architecture and UI standards](docs/ARCHITECTURE.md) for the maintained implementation notes. Dependencies are [TanStack Table v8](https://tanstack.com/table/v8/docs/guide/tables), [SheetJS CE](https://docs.sheetjs.com/docs/getting-started/installation/nodejs/), [Vite](https://vite.dev/guide/), and [Playwright](https://playwright.dev/docs/intro). Bundled runtime license texts are included in [THIRD_PARTY_NOTICES.txt](public/THIRD_PARTY_NOTICES.txt). A project license has not been selected.
