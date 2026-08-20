# Sprinkle Flow

Sprinkle Flow is a browser-based Three.js workspace for mapping a property, tracing a yard from an aerial reference, arranging landscape objects, sketching an irrigation layout at real-world scale, and exporting a dimensioned field plan.

The current build is a functional planning prototype. Property geometry, image calibration, object editing, camera navigation, undo/redo, and browser persistence are working. Hydraulic analysis, coverage validation, optimization, and contractor-ready exports are not yet engineering-grade features.

## Run Locally

Requirements: a current Node.js release and npm.

```bash
npm install
npm run dev
```

Open <http://127.0.0.1:5230>.

For a production build:

```bash
npm run build
```

## Current Capabilities

### Map the property

- Start with an exact rectangular lot from 10 × 10 ft through 1,000 × 1,000 ft.
- Add, drag, and delete boundary points to represent irregular properties.
- Add multiple independent Lawn area sections for the actual turf inside the parcel.
- Move, resize, rotate, overlap, lock, or hide lawn sections to compose L-shaped and disconnected yards.
- View live boundary dimensions and calculated lot area.
- Pan, scroll-zoom, orbit, fit the property to the screen, or jump to top and angled views.
- Use the on-screen direction/orbit pad from a mouse, stylus, or touch screen.
- Keep long, narrow properties visible across camera perspectives.

Navigation shortcuts:

- Arrow keys or WASD pan relative to the current screen angle.
- `+` and `-` zoom; `F` fits the complete property and visible reference.
- `1`, `2`, and `3` jump to top, left-angle, and right-angle views.
- Space-drag or middle-drag temporarily pans without leaving the active tool.
- Right-drag temporarily orbits without leaving the active tool.

### Use a site image

- Search a property address to drop in aerial imagery that arrives already scaled and north-aligned.
- Or import a PNG, JPEG, or WebP screenshot from an aerial or survey source.
- Move, rotate, resize, fade, show/hide, lock, or remove the image.
- Set width and depth directly or calibrate scale by clicking the endpoints of a known distance.
- Save the downsampled reference image with the plan in browser storage.

#### Where the imagery comes from

Address lookup uses the OpenStreetMap Nominatim geocoder, which resolves most US addresses to rooftop coordinates. Searches run only on submit, never per keystroke, to stay inside Nominatim's usage policy.

When you pick an address, the planner uses the public-domain USGS NAIP Plus image service. It also checks the [OSM Editor Layer Index](https://github.com/osmlab/editor-layer-index) for sharper local imagery, but inclusion in that OpenStreetMap-focused catalogue is not treated as permission by itself. A local layer is eligible only when it carries explicit public-domain/CC0 metadata or points to a recognized US federal public-data license.

Imagery sources:

| Source | Ground detail | Saved in project files |
| --- | --- | --- |
| USGS NAIP Plus (nationwide default) | roughly 0.5–3.3 ft/pixel, varying by location | No — refetched on open |
| Approved local public imagery (when published) | sometimes finer than 1 ft/pixel | No — refetched on open |

County services that render from the source raster on request (ArcGIS `exportImage` or WMS) are preferred over pre-rendered tile caches, because they expose the full native detail rather than stopping at a fixed zoom. Tile caches are capped one level below their advertised maximum: index entries routinely advertise a zoom the server produces by upscaling, and an upscaled tile looks worse than the honest level below it.

All remote imagery is treated as a session-time tracing layer. Project files store the georeference and provenance, then refetch pixels when a plan reopens; only images imported by the user are embedded. Public-domain status permits analysis and derived vectors, while transient handling keeps plan files small and avoids retaining imagery the planner no longer needs.

Because a map underlay carries a known ground resolution, it does not need the two-point calibration step that an imported screenshot does. Calibration stays available as a correction tool.

#### Expect limited detail

NAIP detail varies by acquisition and location, typically from 30 cm to 1 m per source pixel. It is useful for approximate structures and landscape regions, but aerial imagery is not a survey: roof displacement, canopy, acquisition age, and positional error all matter. The planner scales the requested bounding box exactly, while the UI and exported plan continue to require field or survey verification for important dimensions.

Google Maps, Mapbox, Bing, and other commercial basemaps are deliberately not integrated without provider-specific rights for this workflow. Being publicly viewable does not grant permission to trace or derive a saved irrigation plan.

### Edit the plan

- Add and edit sprinkler heads from a manufacturer-neutral catalog of fixed spray, gear rotor, drip emitter, flood bubbler, and custom heads, plus connected pipe runs, valve boxes, visual lawn areas, patios, trees, and individual path stones.
- Keep each catalog head within its normal operating envelope: 3–15 ft fixed sprays, 15–50 ft residential rotors, and 1–3 ft flood bubblers. Drip emitters use 0.5–2.0 gph and a soil-dependent point-source footprint rather than a claimed spray distance.
- Assign every sprinkler head to a valve from the Selection panel, or leave it unassigned while the layout is in progress. The head's own assignment is what defines the zone, so redrawing pipe does not silently move a head between zones.
- Configure each valve's supply pipe size and run time; the safe flow budget follows from the pipe size.
- Review per-zone head counts, estimated head capacity, configured flow, cycle volume, and over-capacity warnings.
- See the measured length of each pipe run directly on the plan and in the Objects list.
- Select and drag supported objects on the canvas.
- Edit names and coordinates in the inspector.
- Resize and rotate lawn areas, patios, the house, and path stones with numeric fields or canvas handles.
- Lock individual elements to prevent transforms, inspector edits, deletion, or automatic rewrites.
- Hide individual elements without removing them; hidden items remain marked and recoverable in the Objects list.
- Delete individual objects and use undo/redo for plan changes.
- Move, resize, rotate, rename, or delete the starter house.

### Inspect and persist

- Toggle the grid, coverage overlay, and boundary dimensions.
- See live head count, pipe length, total configured flow, lot area, and basic material estimates.
- Save, load, and reset the plan locally in the browser.
- Download a portable `.sprinkler-plan` project file containing the complete configuration and reference image.
- Download a scalable 11 × 17 in landscape SVG blueprint with automatic architectural scale, keyed property-edge dimensions, exact sprinkler offsets from two nearby nonparallel borders, dimensions inside path stones, pipe lengths, spray sectors, zone summary, materials, scale bar, north arrow, and field-verification notes.
- Print the blueprint at 100% or use the browser's print dialog to save it as a PDF; verify the printed scale bar before measuring from the sheet.
- Open a project file from the computer and automatically retain a browser copy.
- Persist per-element visibility and lock state in browser saves and portable project files.
- Load older browser plans through the current version-nine migration path, including migration of former Yard area and drawn Lawn zone records into Lawn areas and classification of legacy heads as custom.
- Use the responsive layout on desktop and mobile-sized screens.

## Suggested Planning Workflow

1. Enter the property's width and depth and apply the rectangle.
2. Import an aerial screenshot if one is available.
3. Give the image real dimensions or calibrate a known distance, then align and lock it.
4. Adjust the outer property boundary, then add Lawn area sections over each part of the actual turf.
5. Place the house, patios, trees, and path stones.
6. Add valve boxes, configure their zone count and flow budget, choose a head catalog preset, then place sprinkler heads and fine-tune each head's radius, arc, aim, and flow.
7. Assign heads to valve zones manually or use Auto assign, then review capacity warnings.
8. Connect heads with the Pipe tool and review the labeled run lengths and live summary.
9. Save the plan to the current browser and download a project-file backup to the computer.
10. Download the dimensioned blueprint, print it at 100% on 11 × 17 in landscape paper, and verify the scale bar before using it in the field.

## Prototype Limitations

- Coverage sectors are visual guides; dry spots, overlap, precipitation rate, and overspray are not calculated yet.
- Lawn areas currently compose irregular turf from resizable, rotatable rectangles; freeform vertices per lawn section are a future extension.
- Valve-zone capacity is an early flow-budget estimate based on configured head flow. It does not yet account for source pressure, elevation, friction loss, pipe diameter, or manufacturer performance tables.
- Pressure view is disabled until it can be backed by hydraulic calculations.
- Build smart layout is an editable first draft, not a finished design. It builds several complete layouts, scores each with the same engine that grades a hand-drawn plan, and keeps the cheapest one that measures as well as the best. Field verification is still required for pressure, elevation, soil, wind, and local code.
- Draft Guidance is a lightweight placement and pipe-routing heuristic, not a coverage, code-compliance, or performance assessment.
- Material counts cover basic pipe, heads, and estimated valves; fittings, wire, controllers, backflow, and labor are not included.
- Blueprint exports are field-planning aids, not permit drawings or stamped construction documents. They do not include a survey datum, elevation, trench depth, pipe sizing, fitting takeoff, controller wiring, backflow details, or local-code notes.
- SVG is the native blueprint format. PDF output currently uses the browser's print or save-as-PDF workflow.
- There are no accounts, cloud sync, shared editing, or read-only links yet.
- The app does not replace a site survey, utility locate, hydraulic design, local-code review, or professional installation plan.

## Tests

```bash
npm run lint
npm test
npm run test:e2e
npm run build
```

- `npm run lint` checks the application and test sources with ESLint.
- `npm test` runs geometry, catalog, coverage-analysis, and project-file unit tests.
- `npm run test:e2e` runs the complete workflow in desktop and mobile Chromium projects.
- `npm run build` verifies the production bundle.
- `npm run check` runs linting, unit tests, and the production build together.

## Project Structure

- `index.html` contains the planning controls and inspector markup.
- `src/main.js` owns the Three.js scene, interaction model, plan state, and persistence.
- `src/planner.js` contains reusable geometry and planning calculations.
- `src/coverage-analysis.js` contains the browser-independent lawn sampling and spray-sector analysis foundation.
- `src/irrigation-region.js` resolves the ground that actually needs water, finds its separate pieces and their widths, traces its border, and reads the arc a head at any point should throw.
- `src/layout-generator.js` builds candidate layouts against that region and returns the one the scoring engine rates best per head.
- `src/hydraulics.js` computes velocity limits, Hazen-Williams friction, and per-zone pressure at the far head.
- `src/plan-score.js` turns coverage and hydraulics into the actionable check list behind the plan score.
- `src/blueprint-export.js` creates the print-scale SVG field plan and schedules.
- `src/plan-file.js` validates portable project files before they reach the interactive plan.
- `src/styles.css` defines the desktop and responsive application layout.
- `test/` contains unit tests and `tests/` contains Playwright browser tests.
- `ROADMAP.md` tracks delivered work and the next product milestones.

## Persistence

Browser saves remain on the user's device in browser storage. Imported image data is included after downsampling; clearing site data removes this browser copy.

Portable backups use a readable JSON-based `.sprinkler-plan` format. Downloaded files contain the complete plan and embedded reference image. Opening a valid file replaces the current canvas, fits it to the view, and saves a fresh browser copy. Imports are limited to 25 MB and reject unsupported application formats, future plan versions, incomplete plan data, and unsupported embedded image types.

## License

[MIT](LICENSE).
