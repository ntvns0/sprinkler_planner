# Sprinkle Flow Roadmap

Sprinkle Flow is a visual backyard irrigation design studio for both contractors and homeowners. The goal is to make sprinkler layouts feel easy to sketch, inspect, price, and explain without hiding the details that pros need.

## North Star

Build a pretty, fun, practical Three.js planning canvas where users can map an entire yard, place sprinkler systems, understand water coverage, and export a plan that can be built in the real world.

## Progress Snapshot

Updated August 6, 2026. The interactive site-planning foundation and first field-plan export are working end to end. Irrigation logic is now measured rather than estimated: coverage runs off sampled application rate, heads sit on real nozzles, and zone capacity is computed from pipe hydraulics. The next phase is surfacing that analysis on the canvas and generating layouts from it.

### Delivered Foundation

- [x] Create the project roadmap.
- [x] Start a Vite and Three.js application.
- [x] Build the first full-screen backyard canvas.
- [x] Add starter tools for sprinkler heads, pipes, valve boxes, lawn areas, patios, and trees.
- [x] Add live coverage, flow, pipe length, and materials estimates.
- [x] Add persistent save/load for plans.
- [x] Add sprinkler aim direction controls.
- [x] Add yard boundary editing.
- [x] Add select, drag-to-move, field editing, and delete controls.
- [x] Add robust resize and rotate controls.
- [x] Add exact rectangular property setup at any width and depth.
- [x] Add pan, zoom, fit-to-property, and boundary dimension lines.
- [x] Make the starter house selectable, movable, resizable, and rotatable.
- [x] Add orbit controls plus top, left-angle, and right-angle camera presets.
- [x] Add a touch-friendly navigation pad, keyboard movement, temporary Space/middle pan, and right-drag orbit.
- [x] Make every stepping stone individually addable, movable, resizable, rotatable, and deletable.
- [x] Download and reopen portable project files with embedded site references.
- [x] Lock and show/hide individual plan elements without losing access to them.
- [x] Compose irregular or disconnected lawns from multiple editable Lawn area sections.
- [x] Assign heads to numbered valve zones with configurable valve boxes, basic flow budgets, capacity warnings, and automatic balancing.
- [x] Label individual pipe-run lengths on the plan.
- [x] Export a print-scale, dimensioned 11 × 17 in SVG field plan with sprinkler-to-border offsets, schedules, materials, and verification notes.

### Next Product Review

- [ ] Define the next functionality scope with irrigation accuracy as the leading candidate.
- [ ] Decide which calculations must be trustworthy before adding exports or contractor workflows.
- [ ] Prioritize remaining yard objects, layer management, and plan annotations.
- [x] Establish the first durable handoff format with a local `.sprinkler-plan` project file.
- [x] Choose and deliver the first presentation export as a printable SVG plan sheet.

## Product Pillars

### 1. Draw The Yard

- [x] Interactive boundary editor for irregular lots.
- [x] Measurement grid with feet, snapping, and reference scale calibration.
- [x] Editable house, patio, trees, valve boxes, multiple visual lawn sections, and individual stepping stones.
- [ ] Optional freeform vertex editing for each individual lawn section.
- [ ] Remaining yard objects: fence, driveway, deck, planting bed, and slope.
- [x] Import local screenshots, sketches, survey images, or satellite references.
- [x] Direct map-provider search and imagery integration with automatic ground scale.
- [ ] Automatic lot boundary from parcel data and house placement from building footprints.
- [x] Per-element visibility and edit locking for placed plan objects.
- [ ] Grouped layer controls for landscaping, irrigation, measurements, and notes.

### 2. Design Irrigation

- [x] Sprinkler head catalog with spray, rotor, drip, bubbler, and custom heads.
- [x] Adjustable radius, arc, aim direction, and flow.
- [x] Real nozzle families with discrete sizes and arcs, and flow derived from the nozzle.
- [x] Matched-precipitation modelling that separates spray, adjustable-arc, rotor, and strip behaviour.
- [ ] Extend pipe routing with fittings, backflow, manifold, and water source.
- [x] Head-level valve-zone grouping with configurable flow budgets and overload warnings.
- [x] Upgrade valve-zone guidance with source pressure, friction loss, and pipe-size calculations.
- [ ] Elevation input per head and valve to finish the pressure budget.
- [x] Head-to-head coverage guidance via a measured overlap index.
- [ ] Dripline and garden bed workflows.

### 3. Make It Trustworthy

- [x] Live visual coverage sectors plus head, flow, and pipe summaries.
- [x] True overlap, dry-spot, and overspray analysis measured from application rate.
- [ ] Surface that analysis as canvas overlays rather than sidebar numbers.
- [x] Pressure and flow calculations with per-segment friction loss.
- [ ] Slope and wind-aware warnings.
- [x] Basic estimates for pipe, heads, and valves.
- [ ] Full material takeoff for fittings, backflow, wire, controllers, and installation details.
- [ ] Region-aware assumptions for freeze depth and local practice.
- [ ] Contractor mode with notes, labor, and bid line items.

### 4. Make It Delightful

- [x] Smooth 3D camera controls with top-down and angled views.
- [x] Subtle animated visual coverage sectors.
- [x] Responsive desktop and mobile-sized planning layout with browser test coverage.
- [ ] Field-tested tablet and touch interaction polish.
- [x] Prototype Draft Guidance score with explicit in-product limitations.
- [x] Replace the prototype score with measured, coverage- and hydraulics-aware checks.
- [x] Starter example yard and basic selection empty state.
- [x] Printable plan sheets that look credible while remaining explicit about prototype limitations.

### 5. Share And Build

- [x] Portable local project files with browser re-import and automatic local persistence.
- [ ] Cloud sync and team collaboration.
- [ ] Export to PDF, image, CSV material list, and contractor handoff package.
- [ ] Version history.
- [ ] Customer-facing read-only links.
- [ ] Optional integrations with catalogs, pricing, and permitting data.

## Technical Direction

- Three.js powers the primary yard canvas.
- Vite keeps local development quick and simple.
- The first model stays client-side until the planning model stabilizes.
- Geometry, irrigation calculations, and rendering should become separate modules as complexity grows.
- Persistence now includes versioned local storage and portable JSON-based project files; cloud sync can follow after the plan model stabilizes.

## Near-Term Milestones

### Milestone 0: First Sprout

- [x] Repo foundation.
- [x] Roadmap.
- [x] Working Three.js scene.
- [x] Initial planning UI.

### Milestone 1: Real Sketching

- [x] Select, move, delete, and edit placed objects.
- [x] Draw and edit yard boundaries.
- [x] Draw pipes by clicking heads.
- [x] Add plan save/load in local storage.
- [x] Download and reopen a portable plan file from the computer.
- [x] Add starter tests for calculations.

### Milestone 1.5: Real-Site Mapping

- [x] Start from exact property dimensions and reshape the result.
- [x] Import, transform, lock, and calibrate an aerial or survey reference.
- [x] Pan, zoom, orbit, fit to screen, and jump between camera presets.
- [x] Keep long, narrow lots framed across supported views.
- [x] Edit the house and individual stepping stones as saved plan objects.

### Milestone 2: Trustworthy Irrigation Logic — Next

- [x] Show adjustable visual radius, arc, aim, and configured flow per head.
- [x] Calculate connected pipe length and basic live estimates.
- [x] Establish deterministic, tested lawn sampling and spray-sector coverage calculations.
- [x] Turn sprinkler coverage into actual overlap analysis.
- [x] Flag dry spots and overspray.
- [x] Add valve boxes and per-head zones with max flow constraints and automatic balancing.
- [ ] Add material estimation rules.
- [x] Replace the fixed Starter layout heuristic with property-aware head, arc, valve-zone, and pipe suggestions.
- [x] Replace the visual pressure mode with hydraulic calculations and warnings.
- [x] Export a basic printable plan; browser printing supplies the current PDF path.
- [x] Add valve pipe size selection, velocity-safe GPM budgets, run time configuration, and total cycle volume calculations.

### Milestone 2.5: Premium Studio UI & Interactive Simulation — In Progress

- [ ] Add Dark/Light Theme mode toggle and CAD Blueprint aesthetic option.
- [ ] Upgrade UI styling with glassmorphism, Google Fonts (Plus Jakarta Sans/Inter), tabular numbers, and rich accent gradients.
- [ ] Add interactive SVG capacity ring gauges and visual flow meters for valve zones in the sidebar and selection card.
- [ ] Implement live water flow animations along connected pipe paths and animated spray coverage ripples on active heads.
- [ ] Build an interactive Zone Simulation Bar (Play/Pause/Scrub zone sequencing with real-time water usage telemetry).

### Milestone 3: Contractor-Ready Alpha

- [ ] Project templates.
- [ ] Customer notes and annotations.
- [ ] Bid-friendly material and labor summaries.
- [ ] Shareable read-only plan view.
- [ ] Accessibility and performance pass.

## Parking Lot

- AI-assisted layout suggestions.
- Satellite image tracing.
- Weather and evapotranspiration data.
- Plant water needs by zone.
- Multi-story property features.
- AR yard walk-through.
- Manufacturer-specific product packs.

## Working Notes

Use this file as the living project board. Keep the Progress Snapshot honest, move agreed work into the next milestone, check off finished work, and record decisions here when they shape the product.

- July 2026: yard geometry became part of the saved plan model. Boundary points can be added, dragged, and removed; yard area updates live.
- July 2026: patios and visual lawn areas gained numeric sizing plus direct resize and rotation handles. Core plan math now lives in a standalone tested module.
- July 2026: local satellite and survey image references can be imported, moved, rotated, faded, locked, and calibrated from a known two-point distance. Reference images are downsampled and saved with the browser plan.
- July 2026: projects can start from an exact property rectangle up to 1,000 × 1,000 ft. The canvas supports mouse/touch panning, cursor-centered wheel zoom, zoom controls, fit-to-property, and live dimension labels on every boundary edge. Reference images accept independent width and depth values.
- July 2026: the house became a persisted plan object with the same move, size, rotation, delete, and undo behavior as other structures. Camera fitting now uses projected screen bounds, keeping extreme lots visible across top, angled, and custom orbit views.
- July 2026: the decorative stepping-stone path became a collection of persisted plan objects. Each stone can be added, selected, moved, sized, rotated, renamed, deleted, and restored through undo or saved plans.
- July 2026: documentation was reconciled with the working product. Site mapping and editing are considered the delivered foundation; pressure, optimization, plan health, material takeoff, and coverage analysis remain explicitly labeled as prototypes or future logic.
- July 2026: plans gained a portable `.sprinkler-plan` file format. Downloads include the full configuration and embedded reference image; validated imports restore the canvas and automatically refresh browser storage.
- July 2026: canvas navigation expanded with screen-relative arrow/WASD panning, keyboard zoom/fit/presets, an on-screen directional/orbit pad, Space- or middle-drag panning, and right-drag orbiting without changing the active planning tool.
- July 2026: placed elements gained persistent Visible and Locked states. Hidden objects remain recoverable from the Objects list; locked objects resist transforms, inspector changes, deletion, and prototype optimization rewrites until explicitly unlocked.
- July 2026: a property can contain multiple persisted Lawn area sections. Sections can overlap and independently move, resize, rotate, lock, hide, or delete, allowing long side yards, L-shaped turf, and disconnected lawn areas inside one parcel boundary.
- July 2026: Lawn areas and Valve Zones became separate concepts. Lawn areas visualize turf; each sprinkler head can independently reference a numbered zone in a valve box. Valve boxes expose zone count and flow budget, the inspector estimates head capacity and flags overloads, and Auto assign balances heads across nearby zones.
- July 2026: every connected pipe run displays its measured length on the plan as well as in the Objects list.
- July 2026: the head catalog added manufacturer-neutral fixed spray, gear rotor, drip emitter, flood bubbler, and custom presets. Type-specific limits follow common manufacturer ranges: 3–15 ft sprays, 15–50 ft residential rotors, and 1–3 ft bubblers. Drip is modeled as a point source with 0.5–2.0 gph flow; its displayed footprint is explicitly a soil-dependent planning guide.
- July 2026: the reliability baseline added ESLint, GitHub Actions checks, resource-conscious Playwright settings, strict current-project identifier and pipe validation, and direct parser tests. Prototype-facing language now labels Draft Guidance and Starter layout honestly, and pressure view remains disabled until hydraulic calculations exist.
- July 2026: coverage analysis gained a browser-independent sampling engine for irregular property boundaries, rotated lawn sections, structure exclusions, partial spray sectors, dry samples, and overlap counts. The next step is to connect these tested results to overlays and Draft Guidance.
- July 2026: plans gained a print-scale 11 × 17 in SVG blueprint export with automatic architectural scale, keyed boundary dimensions, exact sprinkler offsets from two nearby nonparallel borders, dimensions inside path stones, pipe and head labels, zone schedules, a material summary, scale bar, north arrow, and field-verification disclaimer. Browser printing provides the initial PDF workflow.
- August 2026: site references can start from a real address. Nominatim resolves the address, and an Esri World Imagery tile mosaic is cropped to the property extent at a known ground resolution, so map underlays arrive pre-scaled and north-aligned instead of needing two-point calibration. Imagery licensing shaped the storage model: Esri permits tracing into vector data but not raster redistribution, so those references save only a georeference and refetch on open, while public-domain USGS imagery still embeds. Esri is capped at zoom 20 (~0.38 ft/px) because zoom 21 returns "Map data not yet available" placeholders across most US suburbs. Google Maps and Mapbox were evaluated and rejected: both forbid tracing for this use and cap client caching at 30 days.
- August 2026: project-file validation accepted only sprinkler-to-sprinkler pipes, so the app rejected its own starter plan on reopen ("pipe connected to a missing sprinkler head"). Valves are legitimate pipe endpoints; validation now accepts sprinkler and valve ids, including the legacy `valveBoxes` key.
- August 2026: free aerial tiles top out at zoom 20 (~0.38 ft/px), which is only ~210 px across a typical lot, so map underlays look soft when magnified. Esri, USGS, and New Jersey's state orthoimagery cache all refuse zoom 21+, and most county services send no CORS headers, so higher detail is not reachable from the browser today. The crop is now supersampled toward a 1400 px texture with high-quality resampling and saved at higher JPEG quality, which removes GPU magnification blur without claiming detail the source does not have. Genuine sharpness needs a licensed provider key or a user-supplied county image.
- August 2026: valve assignment became an explicit property of each head. Zone membership was previously inferred by walking the pipe network, so redrawing pipe could silently move a head between zones and an unpiped head belonged to nothing. Heads now carry a `valveId` that the Selection panel edits directly; pipe traversal survives only to migrate older plans and to seed a new head from the nearest valve. Deleting a valve clears its heads instead of leaving dangling references.
- August 2026: map imagery now consults the OSM Editor Layer Index for county orthoimagery covering the searched address. Arapahoe County's ArcGIS `exportImage` service returns 0.05 ft/px against the nationwide basemap's 0.38 ft/px — about 7x the detail. Services that render from the source raster are ranked above pre-rendered tile caches, and caches are capped one zoom below their advertised maximum because entries such as CAPCOG advertise zoom 22 while serving an upscale of zoom 21.
- August 2026: parcel-polygon and building-footprint lookup remain the next map milestone. County ArcGIS REST services and Overture/Microsoft footprints would let a lot boundary and house be placed automatically rather than traced.
- August 2026: the address underlay moved to the dynamic, public-domain USGS NAIP Plus service and all remote rasters became transient. The OSM Editor Layer Index is now discovery-only: local imagery must carry explicit reusable public-data metadata, because OSM-specific tracing permission does not authorize arbitrary derived plans.
- August 2026: valves gained supply pipe size selection (3/4 in, 1 in, 1-1/4 in) with safe max GPM caps (8, 13, and 23 GPM) based on 5 fps water velocity limits. Added customizable run times per valve and cycle water volume calculations (gallons per cycle) reflected across live UI summaries and SVG blueprint exports.

- August 2026: the Draft Guidance score was replaced with measured Plan Review checks. The old score was `heads × 8 + corner bonus + flow bucket + pipe bucket`, whose "corner" test compared against the hardcoded ±24/±15 starter lot and so meant nothing on a real property, and which returned 58 for an empty plan. Scoring now runs off sampled application rate and pipe hydraulics, reports a list of named checks with the object ids responsible, and returns `not-rated` rather than inventing a number when nothing is designated for irrigating.
- August 2026: coverage analysis moved from a yes/no reach test to accumulated application rate on a radial taper. The reason is that a yes/no test is gameable in exactly the direction a "full coverage with the fewest heads" objective pushes: full-circle heads spaced r√2 apart have tangent circles, so every point is technically covered with the fewest possible heads, but the point between four of them sits at the edge of all four throws where a real nozzle applies almost nothing. Measured, that layout gets DU 0.59 against 0.83 for the same heads at head-to-head spacing, and its driest quarter receives a third of the water. The old metric scored that worst point as the best covered, counting it as 4× overlap.
- August 2026: the overlap index is measured as the mean number of heads reaching each point of turf rather than as sprayed footprint over lawn area. Footprint ratios count water thrown past the lawn edge, so perimeter heads inflate them; the sampled version is edge-independent and reproduces lattice geometry exactly (π for head-to-head on a square grid, 1.57 for tangent packing). That also makes it the head-count efficiency measure, so no separate "heads versus geometric minimum" heuristic was needed.
- August 2026: the head catalog now describes real nozzles instead of three independent sliders. Flow is derived from the nozzle, not dialled, and three flow models capture behaviour that is invisible on a drawing: matched-precipitation sprays scale flow with arc so any mix shares a valve safely; gear rotors flow the same gpm at every arc, so a 90° rotor applies four times what the same nozzle does at 360°; adjustable-arc nozzles track (arc/360)^0.85 and over-apply at partial arcs. Derived values match published tables (15 ft nozzle: 3.67/1.84/0.92 gpm against 3.71/1.85/0.93). Drip and bubblers are excluded from turf coverage scoring, since counting their footprint as lawn coverage credited a plan for turf nothing was watering.
- August 2026: zone capacity is answered against three limits, not one. Pipe velocity at 5 ft/s is only the ceiling people reach for; a long run can be pressure-limited well below it, and the service line caps every zone regardless of lateral sizing. Friction uses Hazen-Williams charged segment by segment against the flow each segment actually carries, because a lateral leaves the valve with the whole zone's flow but its last run feeds one head, and applying total flow over total length condemns plans that are fine. The water supply defaults to a 3/4 in service line at 50 psi with every assumed field labelled in the UI; a timed bucket-test figure replaces the assumption. Answering "how many heads on a 3/4 inch line" with those defaults gives 5, limited by the service line.
- August 2026: the starter plan gained a lawn area. Without one the new score correctly reports `not-rated`, which is honest but leaves a first-time user with no review at all. The starter now scores 59 with four actionable failures, since four heads over a 58 × 28 ft lawn genuinely is under-headed.
- August 2026: Build smart layout was rebuilt to design against the irrigated region rather than the lawn rectangles, and to optimise against the scoring engine rather than a heuristic's guess at it. The old generator laid a uniform grid over each lawn rectangle and decided arcs from grid indices, so heads ringing a patio stayed full-circle and sprayed it: 24 heads around a 22 ft patio produced 9% overspray, now 0%. It grouped heads into zones by their position in the output array, which put three heads 101 ft apart on one valve and needed 22 valves for a 100 × 80 lawn where 18 carry the same heads. It never used a rotor, so that lawn drew 154 gpm through 56 sprays instead of 128 through 49. Zone budgets were `Math.min(8, measuredFlow)`, which could only ever lower the budget, so a measured 20 gpm service was ignored. Pipe was one greedy nearest-neighbour chain per zone, which ran under the house.
- August 2026: the generator's objective is the score, but the score is not a price. Maximising it outright converges on carpeting the lawn in 6 ft sprays — 242 heads on a 100 × 80 lawn, measuring 98 — because uniformity keeps improving as heads get smaller. Candidates within four points of the best are therefore treated as equivalent and the cheapest wins, which picks 49 heads at the same score. Head size is capped by the largest circle that fits in each piece of lawn, so an 8 ft side yard cannot be given 15 ft sprays; that alone took a 60 × 8 strip from a failing 20% overspray to 3%.
- August 2026: two placement bugs worth recording because both were invisible on the drawing. Perimeter heads were set 3 in inside the turf edge and given 180° arcs, which leaves the sliver behind each head outside every neighbouring head's arc as well — a 100 sq ft dry seam down the lawn edge, fixed by putting them on the edge line. And the interior fill must not chase distance from the nearest head: on a 30 × 15 lawn the point a third of the way in is the furthest from any head and among the wettest, because four heads reach it. That is the same yes/no fallacy the coverage engine already rejects, so the fill asks the rate model instead and stops at the rate a head-to-head lattice of that nozzle would deliver. Measuring against the layout's own mean instead runs away, because a narrow neck of lawn is inevitably over-watered by heads sized for the open ground beside it and drags the mean up until well-watered turf reads as thin.
- August 2026: the score gained a zone-count check, because every other check can pass on a plan nobody would install. Splitting the same heads across more valves keeps each zone comfortably inside every hydraulic limit while buying a solenoid, a controller station, and a trench per zone. The floor is physics rather than taste: heads applying water at different rates cannot share a valve, so the minimum is computed per precipitation family against the supply's usable flow, and a plan sitting at that floor scores full marks however many zones it has.
- August 2026: pipe length was measured over heads only, so every lateral leaving a valve counted as zero. On a star-routed zone that is most of the run — the starter plan reported 68 ft where it lays 179 ft — understating the live summary, the materials estimate, and the blueprint takeoff.
- August 2026: a part-circle head applied nothing to the ground directly beneath it. A point at the head has no bearing from it — `atan2(0, 0)` is 0 — so the arc test placed the nozzle's own base outside its arc unless the head happened to aim due east, and a 90° head aimed north read as dry at its own coordinates. It stayed hidden because a sample grid rarely lands exactly on a head; it surfaced when the layout generator began placing heads at the worst-served sample, which then still read as worst-served and took another head every pass. Sampling a plan drawn on a round-number grid could hit it too.
