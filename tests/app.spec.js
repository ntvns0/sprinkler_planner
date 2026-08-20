import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sprinkle Flow' })).toBeVisible();
});

test('loads the complete starter plan without browser errors', async ({ page }) => {
  const errors = [];
  page.on('console', (message) => {
    if (
      (message.type() === 'error' && !message.text().includes('WebGL'))
      || (message.type() === 'warning' && message.text().includes('icon name was not found'))
    ) {
      errors.push(message.text());
    }
  });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sprinkle Flow' })).toBeVisible();

  await expect(page.locator('#headsCount')).toHaveText('4');
  await expect(page.locator('#yardArea')).toHaveText('2,688 sq ft');
  await expect(page.locator('.object-row')).toHaveCount(21);
  await expect(page.locator('#selectionFields')).toBeHidden();

  const canvasDataLength = await page.locator('#yardCanvas').evaluate((canvas) => canvas.toDataURL().length);
  expect(canvasDataLength).toBeGreaterThan(10_000);
  expect(errors).toEqual([]);
});

test('resizes, rotates, saves, and restores a patio', async ({ page }) => {
  await page.getByRole('button', { name: /Patio\s+14 x 8 ft/ }).click();
  await expect(page.locator('#sizingFields')).toBeVisible();

  await page.locator('#selectedWidth').fill('20');
  await page.locator('#selectedWidth').press('Enter');
  await page.locator('#selectedRotation').fill('45');
  await page.locator('#selectedRotation').dispatchEvent('change');
  await expect(page.getByRole('button', { name: /Patio\s+20 x 8 ft/ })).toBeVisible();
  await expect(page.locator('#selectedRotationValue')).toHaveText('45 deg');

  await page.locator('#savePlan').click();
  await expect(page.locator('#toast')).toContainText('saved to this browser');
  await page.locator('#selectedWidth').fill('12');
  await page.locator('#selectedWidth').press('Enter');
  await expect(page.getByRole('button', { name: /Patio\s+12 x 8 ft/ })).toBeVisible();

  await page.locator('#loadPlan').click();
  await expect(page.getByRole('button', { name: /Patio\s+20 x 8 ft/ })).toBeVisible();
});

test('locks, hides, restores, and persists individual plan elements', async ({ page }) => {
  const patioRow = page.getByRole('button', { name: /Patio\s+14 x 8 ft/ });
  await patioRow.click();
  await expect(page.locator('#elementStateFields')).toBeVisible();
  await expect(page.locator('#selectedVisible')).toBeChecked();
  await expect(page.locator('#selectedLocked')).not.toBeChecked();

  await page.locator('#selectedLocked').check();
  await expect(page.locator('#toast')).toHaveText('Patio locked.');
  await expect(page.locator('#selectedX')).toBeDisabled();
  await expect(page.locator('#selectedWidth')).toBeDisabled();
  await expect(page.locator('#deleteSelection')).toBeDisabled();
  await expect(page.getByRole('button', { name: /Patio\s+14 x 8 ft · Locked/ })).toBeVisible();

  await page.locator('#selectedVisible').uncheck();
  const hiddenLockedPatio = page.getByRole('button', { name: /Patio\s+14 x 8 ft · Hidden · Locked/ });
  await expect(hiddenLockedPatio).toBeVisible();
  await expect(hiddenLockedPatio).toHaveClass(/is-hidden/);
  await hiddenLockedPatio.click();
  await page.keyboard.press('Delete');
  await expect(hiddenLockedPatio).toBeVisible();

  await page.locator('#savePlan').click();
  await page.locator('#selectedLocked').uncheck();
  await page.locator('#selectedVisible').check();
  await expect(page.getByRole('button', { name: /Patio\s+14 x 8 ft$/ })).toBeVisible();

  await page.locator('#loadPlan').click();
  await hiddenLockedPatio.click();
  await expect(page.locator('#selectedLocked')).toBeChecked();
  await expect(page.locator('#selectedVisible')).not.toBeChecked();
  const savedPatio = await page.evaluate(() => JSON.parse(localStorage.getItem('sprinkler-planner.plan.v10')).patios[0]);
  expect(savedPatio).toMatchObject({ locked: true, visible: false });
});

test('adds, edits, deletes, restores, and saves individual path stones', async ({ page }) => {
  await expect(page.getByRole('button', { name: /Path stone 1\s+2.9 x 2.7 ft stone/ })).toBeVisible();

  await page.getByRole('button', { name: 'Add path stone' }).click();
  await expect(page.locator('#toolHint')).toContainText('individual path stone');
  await page.locator('#yardCanvas').scrollIntoViewIfNeeded();
  const canvasBox = await page.locator('#yardCanvas').boundingBox();
  const x = canvasBox.x + canvasBox.width * 0.7;
  const y = Math.max(40, Math.min(canvasBox.y + canvasBox.height * 0.35, 720));
  await page.mouse.click(x, y);

  await expect(page.getByRole('button', { name: /Path stone 8\s+2.9 x 2.7 ft stone/ })).toBeVisible();
  await expect(page.locator('#sizingFields')).toBeVisible();
  await page.locator('#selectedName').fill('Side gate path');
  await page.locator('#selectedName').press('Enter');
  await page.locator('#selectedWidth').fill('4');
  await page.locator('#selectedWidth').press('Enter');
  await page.locator('#selectedDepth').fill('3');
  await page.locator('#selectedDepth').press('Enter');
  await page.locator('#selectedRotation').fill('25');
  await page.locator('#selectedRotation').dispatchEvent('change');
  await expect(page.getByRole('button', { name: /Side gate path\s+4 x 3 ft stone/ })).toBeVisible();

  await page.locator('#deleteSelection').click();
  await expect(page.getByRole('button', { name: /Side gate path/ })).toHaveCount(0);
  await page.locator('#undo').click();
  await expect(page.getByRole('button', { name: /Side gate path\s+4 x 3 ft stone/ })).toBeVisible();

  await page.locator('#savePlan').click();
  const pathStones = await page.evaluate(() => JSON.parse(localStorage.getItem('sprinkler-planner.plan.v10')).pathStones);
  expect(pathStones).toHaveLength(8);
  expect(pathStones.at(-1)).toMatchObject({ name: 'Side gate path', width: 4, depth: 3, rotation: 25 });
});

test('downloads a portable project and opens it back into browser storage', async ({ page }) => {
  await page.locator('#propertyWidth').fill('66');
  await page.locator('#propertyDepth').fill('330');
  await page.locator('#applyPropertySize').click();
  await expect(page.locator('#lotSizeLabel')).toHaveText('66 x 330 ft lot');

  await page.locator('#referenceUpload').setInputFiles({
    name: 'long-lot-map.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="660" height="3300"><rect width="660" height="3300" fill="#6f8f58"/></svg>')
  });
  await expect(page.locator('#referenceControls')).toBeVisible();

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download project file' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^sprinkler-plan-\d{4}-\d{2}-\d{2}\.sprinkler-plan$/);
  const downloadPath = await download.path();
  const downloadedPlan = JSON.parse(await readFile(downloadPath, 'utf8'));
  expect(downloadedPlan).toMatchObject({
    format: 'sprinkler-planner-project',
    version: 10,
    property: { width: 66, depth: 330, grid: 4 }
  });
  expect(downloadedPlan.reference.dataUrl).toMatch(/^data:image\/jpeg;base64,/);

  await page.locator('#propertyWidth').fill('45');
  await page.locator('#propertyDepth').fill('50');
  await page.locator('#applyPropertySize').click();
  await page.locator('#removeReference').click();
  await expect(page.locator('#lotSizeLabel')).toHaveText('45 x 50 ft lot');
  await expect(page.locator('#referenceControls')).toBeHidden();

  await page.locator('#projectUpload').setInputFiles(downloadPath);
  await expect(page.locator('#toast')).toHaveText('Project file opened and saved to this browser.');
  await expect(page.locator('#lotSizeLabel')).toHaveText('66 x 330 ft lot');
  await expect(page.locator('#referenceControls')).toBeVisible();
  const storedProperty = await page.evaluate(() => JSON.parse(localStorage.getItem('sprinkler-planner.plan.v10')).property);
  expect(storedProperty).toMatchObject({ width: 66, depth: 330, grid: 4 });

  await page.locator('#projectUpload').setInputFiles({
    name: 'broken.sprinkler-plan',
    mimeType: 'application/json',
    buffer: Buffer.from('{}')
  });
  await expect(page.locator('#toast')).toHaveText('That project file is missing required plan data.');
  await expect(page.locator('#lotSizeLabel')).toHaveText('66 x 330 ft lot');
});

test('downloads a dimensioned, print-ready blueprint', async ({ page }) => {
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download dimensioned blueprint' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^sprinkle-flow-blueprint-\d{4}-\d{2}-\d{2}\.svg$/);

  const blueprint = await readFile(await download.path(), 'utf8');
  expect(blueprint).toContain('width="17in" height="11in"');
  expect(blueprint).toContain('Maple Yard Draft sprinkler installation plan');
  expect(blueprint).toContain('B1 · 64 ft');
  expect(blueprint).toContain('B2 · 42 ft');
  expect(blueprint).toContain('HEAD PLACEMENT SCHEDULE');
  expect(blueprint).toContain('B1 18.0 · B4 5.0 ft');
  expect(blueprint).toContain('11 × 17 in landscape at 100%');
  expect(blueprint).toContain('FIELD VERIFICATION REQUIRED');
  await expect(page.locator('#toast')).toContainText('Print it at 100%');
});

test('imports, transforms, calibrates, and persists a satellite reference', async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name === 'mobile-chromium',
    'Coordinate-driven mouse calibration is covered by the desktop browser project.'
  );

  const referenceSvg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="1200" height="600">
      <rect width="1200" height="600" fill="#6f8f58"/>
      <rect x="120" y="100" width="420" height="260" fill="#b7afa1"/>
      <path d="M0 500 L1200 420" stroke="#d7d0c2" stroke-width="70"/>
      <circle cx="900" cy="180" r="90" fill="#315f36"/>
    </svg>`;

  await page.locator('#referenceUpload').setInputFiles({
    name: 'maple-yard-satellite.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(referenceSvg)
  });

  await expect(page.locator('#referenceControls')).toBeVisible();
  await expect(page.locator('#referenceTool')).toBeEnabled();
  await expect(page.locator('#referenceName')).toHaveText('maple-yard-satellite');
  await expect(page.locator('#referenceDimensions')).toHaveText('64 × 32 ft');
  await expect(page.locator('.object-row').first()).toContainText('reference');

  await page.locator('#referenceRotation').fill('18');
  await page.locator('#referenceRotation').dispatchEvent('input');
  await expect(page.locator('#referenceRotationValue')).toHaveText('18°');
  await page.locator('#referenceOpacity').fill('0.55');
  await page.locator('#referenceOpacity').dispatchEvent('input');
  await expect(page.locator('#referenceOpacityValue')).toHaveText('55%');
  await page.locator('#referenceWidth').fill('45');
  await page.locator('#referenceWidth').press('Enter');
  await page.locator('#referenceDepth').fill('50');
  await page.locator('#referenceDepth').press('Enter');
  await expect(page.locator('#referenceDimensions')).toHaveText('45 × 50 ft');

  await page.locator('#calibrationDistance').fill('20');
  await page.locator('#startCalibration').click();
  await expect(page.locator('#modePill')).toContainText('click the first end');
  await page.locator('#yardCanvas').scrollIntoViewIfNeeded();
  const canvasBox = await page.locator('#yardCanvas').boundingBox();
  await page.mouse.click(canvasBox.x + canvasBox.width * 0.42, canvasBox.y + canvasBox.height * 0.55);
  await expect(page.locator('#modePill')).toContainText('click the second end');
  await page.mouse.click(canvasBox.x + canvasBox.width * 0.58, canvasBox.y + canvasBox.height * 0.55);
  await expect(page.locator('#toast')).toHaveText('Reference calibrated to 20 ft.');
  await expect(page.locator('#referenceDimensions')).not.toHaveText('45 × 50 ft');

  await page.locator('#lockReference').check();
  await expect(page.locator('#toast')).toHaveText('Reference position locked.');
  await page.locator('#savePlan').click();
  const savedReference = await page.evaluate(() => JSON.parse(localStorage.getItem('sprinkler-planner.plan.v10')).reference);
  expect(savedReference.dataUrl).toMatch(/^data:image\/jpeg;base64,/);
  expect(savedReference.rotation).toBe(18);
  expect(savedReference.opacity).toBe(0.55);

  await page.locator('#lockReference').uncheck();
  await page.locator('#removeReference').click();
  await expect(page.locator('#referenceControls')).toBeHidden();
  await page.locator('#loadPlan').click();
  await expect(page.locator('#referenceControls')).toBeVisible();
  await expect(page.locator('#referenceRotationValue')).toHaveText('18°');
  await expect(page.locator('#lockReference')).toBeChecked();
});

test('sizes an exact property and supports pan, zoom, fit, and dimensions', async ({ page }) => {
  await page.locator('#propertyWidth').fill('45');
  await page.locator('#propertyDepth').fill('50');
  await page.locator('#applyPropertySize').click();

  await expect(page.locator('#toast')).toHaveText('Property set to 45 × 50 ft.');
  await expect(page.locator('#lotSizeLabel')).toHaveText('45 x 50 ft lot');
  await expect(page.locator('#yardArea')).toHaveText('2,250 sq ft');
  await expect(page.locator('.object-row').first()).toContainText('2,250 sq ft');
  await expect(page.locator('#showDimensions')).toBeChecked();

  const fittedZoom = await page.locator('#zoomLevel').textContent();
  await page.locator('#zoomIn').click();
  await expect(page.locator('#zoomLevel')).not.toHaveText(fittedZoom);
  await page.locator('#fitView').click();
  await expect(page.locator('#zoomLevel')).toHaveText(fittedZoom);

  await page.getByRole('button', { name: 'Pan canvas' }).click();
  await page.locator('#yardCanvas').scrollIntoViewIfNeeded();
  const canvasBox = await page.locator('#yardCanvas').boundingBox();
  const startX = canvasBox.x + canvasBox.width * 0.5;
  const startY = Math.max(30, Math.min(canvasBox.y + canvasBox.height * 0.5, 760));
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 35, startY + 20, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('#toolHint')).toContainText('Drag anywhere to pan');

  await page.locator('#showDimensions').uncheck();
  await expect(page.locator('#showDimensions')).not.toBeChecked();
  await page.locator('#showDimensions').check();
  await page.locator('#savePlan').click();
  const property = await page.evaluate(() => JSON.parse(localStorage.getItem('sprinkler-planner.plan.v10')).property);
  expect(property).toMatchObject({ width: 45, depth: 50, grid: 4 });

  await page.locator('#propertyWidth').fill('60');
  await page.locator('#propertyDepth').fill('60');
  await page.locator('#applyPropertySize').click();
  await expect(page.locator('#lotSizeLabel')).toHaveText('60 x 60 ft lot');
  await page.locator('#loadPlan').click();
  await expect(page.locator('#lotSizeLabel')).toHaveText('45 x 50 ft lot');
  await expect(page.locator('#propertyWidth')).toHaveValue('45');
  await expect(page.locator('#propertyDepth')).toHaveValue('50');
});

test('moves, resizes, rotates, and persists the house', async ({ page }) => {
  await page.getByRole('button', { name: /House\s+22 x 12 ft structure/ }).click();
  await expect(page.locator('#selectionFields')).toBeVisible();
  await expect(page.locator('#sizingFields')).toBeVisible();

  await page.locator('#selectedX').fill('5');
  await page.locator('#selectedX').press('Enter');
  await page.locator('#selectedZ').fill('7');
  await page.locator('#selectedZ').press('Enter');
  await page.locator('#selectedWidth').fill('18');
  await page.locator('#selectedWidth').press('Enter');
  await page.locator('#selectedDepth').fill('10');
  await page.locator('#selectedDepth').press('Enter');
  await page.locator('#selectedRotation').fill('30');
  await page.locator('#selectedRotation').dispatchEvent('change');

  await expect(page.getByRole('button', { name: /House\s+18 x 10 ft structure/ })).toBeVisible();
  await expect(page.locator('#selectedX')).toHaveValue('5');
  await expect(page.locator('#selectedZ')).toHaveValue('7');
  await expect(page.locator('#selectedRotationValue')).toHaveText('30 deg');

  await page.locator('#savePlan').click();
  const house = await page.evaluate(() => JSON.parse(localStorage.getItem('sprinkler-planner.plan.v10')).houses[0]);
  expect(house).toMatchObject({ x: 5, z: 7, width: 18, depth: 10, rotation: 30 });
});

test('fits a long skinny lot across top, angled, and custom orbit views', async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name === 'mobile-chromium',
    'Mouse-drag orbit behavior is covered by the desktop browser project.'
  );

  await page.locator('#propertyWidth').fill('30');
  await page.locator('#propertyDepth').fill('300');
  await page.locator('#applyPropertySize').click();
  await expect(page.locator('#lotSizeLabel')).toHaveText('30 x 300 ft lot');

  await page.getByRole('button', { name: 'Top view' }).click();
  await expect(page.getByRole('button', { name: 'Top view' })).toHaveClass(/is-active/);
  await expect(page.locator('#yardCanvas')).toHaveAttribute('data-camera-preset', 'top');
  await page.locator('#fitScreen').click();
  await expect(page.locator('#zoomLevel')).toContainText('% zoom');

  await page.getByRole('button', { name: 'Left angled view' }).click();
  await expect(page.locator('#yardCanvas')).toHaveAttribute('data-camera-preset', 'left');
  await page.getByRole('button', { name: 'Right angled view' }).click();
  await expect(page.locator('#yardCanvas')).toHaveAttribute('data-camera-preset', 'right');

  await page.getByRole('button', { name: 'Orbit camera', exact: true }).click();
  await expect(page.locator('#toolHint')).toContainText('Drag to orbit');
  await page.locator('#yardCanvas').scrollIntoViewIfNeeded();
  const canvasBox = await page.locator('#yardCanvas').boundingBox();
  const x = canvasBox.x + canvasBox.width * 0.5;
  const y = Math.max(40, Math.min(canvasBox.y + canvasBox.height * 0.45, 720));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 45, y + 20, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('#yardCanvas')).toHaveAttribute('data-camera-preset', 'custom');
  await page.locator('#fitScreen').click();
});

test('supports navigation pad, keyboard, space-pan, and right-drag orbit', async ({ page }) => {
  await page.getByRole('button', { name: 'Top view' }).click();
  await expect(page.locator('#yardCanvas')).toHaveAttribute('data-camera-preset', 'top');

  await page.getByRole('button', { name: 'Pan view right' }).click();
  await expect(page.locator('#yardCanvas')).toHaveAttribute('data-camera-preset', 'custom');
  await page.getByRole('button', { name: 'Orbit camera left' }).click();
  await expect(page.locator('#yardCanvas')).toHaveAttribute('data-camera-preset', 'custom');
  await page.getByRole('button', { name: 'Center and fit property' }).click();

  await page.keyboard.press('1');
  await expect(page.locator('#yardCanvas')).toHaveAttribute('data-camera-preset', 'top');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#yardCanvas')).toHaveAttribute('data-camera-preset', 'custom');
  const fittedZoom = await page.locator('#zoomLevel').textContent();
  await page.keyboard.press('=');
  await expect(page.locator('#zoomLevel')).not.toHaveText(fittedZoom);
  await page.keyboard.press('f');

  await page.locator('#yardCanvas').scrollIntoViewIfNeeded();
  const canvasBox = await page.locator('#yardCanvas').boundingBox();
  const x = canvasBox.x + canvasBox.width * 0.55;
  const y = Math.max(40, Math.min(canvasBox.y + canvasBox.height * 0.45, 720));
  await page.keyboard.down('Space');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 35, y + 20, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  await expect(page.getByRole('button', { name: 'Select' })).toHaveClass(/is-active/);

  await page.mouse.move(x, y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(x + 45, y + 25, { steps: 4 });
  await page.mouse.up({ button: 'right' });
  await expect(page.locator('#yardCanvas')).toHaveAttribute('data-camera-preset', 'custom');
});

test('keeps lawn areas visual and separate from hydraulic valve zones', async ({ page }) => {
  await page.getByRole('button', { name: 'Add lawn area' }).click();
  await expect(page.locator('#toolHint')).toContainText('visual lawn area');
  await page.locator('#yardCanvas').scrollIntoViewIfNeeded();
  const canvasBox = await page.locator('#yardCanvas').boundingBox();
  await page.mouse.click(canvasBox.x + canvasBox.width * 0.62, canvasBox.y + canvasBox.height * 0.45);

  await expect(page.getByRole('button', { name: /Lawn area 2\s+12 x 8 ft turf/ })).toBeVisible();
  await expect(page.locator('#sizingFields')).toBeVisible();
  await expect(page.locator('#sprinklerZoneFields')).toBeHidden();
  await page.locator('#selectedName').fill('Side lawn');
  await page.locator('#selectedName').press('Enter');
  await page.locator('#selectedWidth').fill('18');
  await page.locator('#selectedWidth').press('Enter');
  await page.locator('#selectedDepth').fill('42');
  await page.locator('#selectedDepth').press('Enter');
  await page.locator('#selectedRotation').fill('15');
  await page.locator('#selectedRotation').dispatchEvent('change');
  await expect(page.getByRole('button', { name: /Side lawn\s+18 x 42 ft turf/ })).toBeVisible();

  await page.locator('#savePlan').click();
  const plan = await page.evaluate(() => JSON.parse(localStorage.getItem('sprinkler-planner.plan.v10')));
  // The starter plan already marks out turf, so this is the second lawn area.
  expect(plan.lawnAreas).toHaveLength(2);
  expect(plan.lawnAreas[1]).toMatchObject({ name: 'Side lawn', width: 18, depth: 42, rotation: 15 });
  expect(plan.valves).toHaveLength(1);
  expect(plan.zones).toBeUndefined();
});

test('migrates former yard areas into renamed lawn areas', async ({ page }) => {
  await page.evaluate(() => {
    localStorage.setItem('sprinkler-planner.plan.v7', JSON.stringify({
      version: 7,
      property: { width: 66, depth: 330, grid: 4 },
      boundary: {
        id: 'boundary-1',
        name: 'Yard boundary',
        points: [
          { id: 'point-1', x: -33, z: -165 },
          { id: 'point-2', x: 33, z: -165 },
          { id: 'point-3', x: 33, z: 165 },
          { id: 'point-4', x: -33, z: 165 }
        ]
      },
      sprinklers: [],
      pipes: [],
      yardAreas: [{ id: 'lawn-1', x: 0, z: 40, width: 45, depth: 180, rotation: 5, name: 'Yard area 1' }],
      patios: [],
      trees: [],
      houses: [],
      pathStones: []
    }));
  });

  await page.locator('#loadPlan').click();
  await expect(page.getByRole('button', { name: /Lawn area 1\s+45 x 180 ft turf/ })).toBeVisible();
  await expect(page.locator('#lotSizeLabel')).toHaveText('66 x 330 ft lot');
  await page.locator('#savePlan').click();
  const savedPlan = await page.evaluate(() => JSON.parse(localStorage.getItem('sprinkler-planner.plan.v10')));
  expect(savedPlan.lawnAreas[0]).toMatchObject({ name: 'Lawn area 1', width: 45, depth: 180, rotation: 5 });
  expect(savedPlan.yardAreas).toBeUndefined();
});

test('applies and persists sprinkler head catalog presets', async ({ page }) => {
  await page.getByRole('button', { name: /Head 1\s+Spray 12 ft · 90° · 0.6 gpm/ }).click();
  await expect(page.locator('#headCatalog')).toHaveValue('spray');

  await page.locator('#headCatalog').selectOption('rotor');
  await expect(page.locator('#radius')).toHaveValue('30');
  await expect(page.locator('#arc')).toHaveValue('180');
  await expect(page.locator('#flow')).toHaveValue('2');
  await expect(page.locator('#headCatalogDescription')).toContainText('part-circle rotor needs a smaller nozzle');
  await expect(page.getByRole('button', { name: /Head 1\s+Rotor No. 2 · 180° · 2.0 gpm/ })).toBeVisible();

  await page.locator('#savePlan').click();
  const plan = await page.evaluate(() => JSON.parse(localStorage.getItem('sprinkler-planner.plan.v10')));
  expect(plan.version).toBe(10);
  expect(plan.sprinklers[0]).toMatchObject({ headType: 'rotor', radius: 30, arc: 180, flow: 2 });
});

test('limits distance and units to each catalog head operating range', async ({ page }) => {
  // Ranges come from the nozzles the family actually ships, not round numbers.
  await expect(page.locator('#radius')).toHaveAttribute('min', '6');
  await expect(page.locator('#radius')).toHaveAttribute('max', '15');

  await page.locator('#headCatalog').selectOption('rotor');
  await expect(page.locator('#radius')).toHaveAttribute('min', '22');
  await expect(page.locator('#radius')).toHaveAttribute('max', '42');
  await expect(page.locator('#radius')).toHaveValue('30');

  await page.locator('#headCatalog').selectOption('bubbler');
  await expect(page.locator('#radius')).toHaveAttribute('min', '1');
  await expect(page.locator('#radius')).toHaveAttribute('max', '3');

  await page.locator('#headCatalog').selectOption('drip');
  await expect(page.locator('#radius')).toBeDisabled();
  await expect(page.locator('#radiusValue')).toHaveText('Point source');
  await expect(page.locator('#flowValue')).toHaveText('1.0 gph');
});

test('assigns heads to valve zones and reports flow capacity', async ({ page }) => {
  await page.getByRole('button', { name: /Head 1\s+Spray 12 ft · 90° · 0.6 gpm · Valve 1/ }).click();
  await expect(page.locator('#sprinklerZoneFields')).toBeVisible();
  await expect(page.locator('#selectedValve')).toHaveValue(/.+/);
  await expect(page.locator('#selectedZoneStatus')).toContainText('Valve 1: 4 of ~');

  // The head's own assignment is authoritative, so clearing it drops the zone total.
  await page.locator('#selectedValve').selectOption('');
  await expect(page.locator('#selectedZoneStatus')).toContainText('not assigned to a valve');
  await expect(page.locator('#zoneSummary')).toContainText('3 of ~');

  // Reassigning restores it without touching any pipe.
  await expect(page.locator('#selectedValve option')).toHaveCount(2);
  await page.locator('#selectedValve').selectOption({ index: 1 });
  await expect(page.locator('#selectedZoneStatus')).toContainText('Valve 1: 4 of ~');

  await page.locator('#savePlan').click();
  const plan = await page.evaluate(() => JSON.parse(localStorage.getItem('sprinkler-planner.plan.v10')));
  expect(plan.valves).toHaveLength(1);
  const onlyValveId = plan.valves[0].id;
  expect(plan.sprinklers.every((head) => head.valveId === onlyValveId)).toBe(true);
  expect(plan.pipes).toHaveLength(4);
});

test('exposes boundary editing and keeps a usable mobile canvas', async ({ page }, testInfo) => {
  await page.getByRole('button', { name: 'Edit yard boundary' }).click();
  await expect(page.locator('#modePill')).toContainText('Click an edge to add a point');
  await expect(page.locator('.object-row').first()).toContainText('4 points');

  if (testInfo.project.name === 'mobile-chromium') {
    const canvasBox = await page.locator('#yardCanvas').boundingBox();
    expect(canvasBox.height).toBeGreaterThanOrEqual(470);
  } else {
    const canvasBox = await page.locator('#yardCanvas').boundingBox();
    const handleX = canvasBox.x + canvasBox.width * 0.5;
    const handleY = canvasBox.y + canvasBox.height * 0.8;
    await page.mouse.click(handleX, handleY);
    await expect(page.locator('.object-row').first()).toContainText('5 points');
    await expect(page.locator('#selectionFields')).toBeVisible();
    const currentZ = Number(await page.locator('#selectedZ').inputValue());
    await page.locator('#selectedZ').fill(String(currentZ + 5));
    await page.locator('#selectedZ').press('Enter');
    await expect(page.locator('.object-row').first()).not.toContainText('2,688 sq ft');
  }
});
