/*
 * Default Activity & Formula Master (v1) for modules 01–18.
 * Admin can edit everything from the web panel; edits create a new version,
 * old reports keep the version they were filled with.
 */
'use strict';

const YN = 'yesno';
const ph = (key, label, stage, required) => ({ key, label, stage, required: required !== false });
const LANG = ['English', 'Hindi', 'Local'];
const BRAILLE_7 = ['Branch Manager', 'May I Help You?', 'Cashier', 'Drinking Water', 'ATM', 'Male Toilet', 'Female Toilet'];
const COND = ['Good', 'Fair', 'Damaged'];
const NA_COMMON = ['Not required at this site', 'Client denied permission', 'Space constraint', 'Other reason'];
const EXISTING_COMMON = ['Existing item in good condition', 'Existing item installed by bank', 'Other reason'];

module.exports = [
  {
    code: '01', name: 'Ramp', short: 'Ramp', appliesTo: ['BRANCH', 'ATM'], uom: 'Sq Ft', group: 'Ramp', boqCode: 'B-01',
    measure: '{run_ft}×{width_ft} ft · rise {rise_in} in · {sections} sections · 1:{gradient}',
    sections: [
      { title: 'A. Ramp Feasibility', fields: [
        { key: 'ramp_required', label: 'Ramp required', type: YN, required: true },
        { key: 'existing_ramp', label: 'Existing ramp available', type: YN, required: true },
        { key: 'ramp_feasible', label: 'Ramp feasible', type: YN, required: true },
        { key: 'ramp_type', label: 'Proposed ramp type', type: 'select', options: ['RCC', 'MS', 'Aluminium Portable'], required: true },
        { key: 'landlord', label: 'Landlord permission', type: 'select', options: ['Available', 'Pending', 'Denied', 'Not Required'], required: true },
        { key: 'client_approval', label: 'Client approval', type: 'select', options: ['Approved', 'Pending', 'Rejected'], required: true },
      ] },
      { title: 'B. Measurements', fields: [
        { key: 'run_ft', label: 'Horizontal run', unit: 'ft', type: 'number', required: true },
        { key: 'width_ft', label: 'Ramp width', unit: 'ft', type: 'number', required: true },
        { key: 'rise_in', label: 'Vertical rise', unit: 'inch', type: 'number', required: true },
        { key: 'sections', label: 'Non-rectangular ramp — measured sections', type: 'rows', rowExpr: 'length * width',
          rowFields: [{ key: 'label', label: 'Section', type: 'text' }, { key: 'length', label: 'Length ft', type: 'number' }, { key: 'width', label: 'Width ft', type: 'number' }] },
        { key: 'run_in', label: 'Run in inches', type: 'formula', expr: 'run_ft * 12' },
        { key: 'area', label: 'Ramp area', unit: 'sq ft', type: 'formula', expr: 'if(sections_count > 0, sections_total, run_ft * width_ft)' },
        { key: 'gradient', label: 'Gradient (1 : run÷rise)', type: 'formula', expr: 'if(rise_in > 0, run_in / rise_in, 0)', decimals: 1, display: 'ratio' },
        { key: 'landing', label: 'Landing space available', type: YN, required: true },
        { key: 'antiskid', label: 'Anti-skid surface', type: YN, required: true },
      ] },
    ],
    qtyExpr: 'area',
    checks: [
      { key: 'gradient', label: 'Gradient 1:12 or gentler', expr: 'gradient >= lim_gradient', when: 'rise_in > 0', level: 'flag', message: 'Gradient steeper than 1:12 — flagged for review' },
      { key: 'landing', label: 'Landing space', expr: 'landing == 1', level: 'flag', message: 'No landing space' },
      { key: 'antiskid', label: 'Anti-skid surface', expr: 'antiskid == 1', level: 'flag', message: 'Anti-skid surface missing' },
    ],
    photos: [ph('p1', 'Existing entrance', 'PRE'), ph('p2', 'Horizontal run measurement', 'PRE'), ph('p3', 'Vertical rise measurement', 'WIP'), ph('p4', 'Construction in progress', 'WIP'), ph('p5', 'Completed ramp', 'POST'), ph('p6', 'Completed ramp with entrance surroundings', 'POST')],
    notFeasibleReasons: ['Client denied permission', 'Existing ramp available', 'Space constraint', 'Landlord not permitting', 'Ramp technically not feasible', 'Other reason'],
    naReasons: NA_COMMON, existingReasons: EXISTING_COMMON,
  },
  {
    code: '02', name: 'SS 304 Handrail', short: 'Handrail', appliesTo: ['BRANCH', 'ATM'], uom: 'Rft', group: 'SS 304 Handrail', boqCode: 'B-02',
    measure: '{left_ft}+{right_ft}+{add_ft}',
    sections: [
      { title: 'A. Installation Details', fields: [
        { key: 'hr_required', label: 'Handrail required', type: YN, required: true },
        { key: 'hr_existing', label: 'Existing handrail', type: YN, required: true },
        { key: 'location', label: 'Installation location', type: 'select', options: ['Left', 'Right', 'Both'], required: true },
        { key: 'material', label: 'Material', type: 'text', default: 'SS 304 Grade' },
      ] },
      { title: 'B. Measurements', fields: [
        { key: 'left_ft', label: 'Left length', unit: 'ft', type: 'number', required: true },
        { key: 'right_ft', label: 'Right length', unit: 'ft', type: 'number', required: true },
        { key: 'add_ft', label: 'Additional length', unit: 'ft', type: 'number' },
        { key: 'total_rft', label: 'Total running feet', unit: 'Rft', type: 'formula', expr: 'left_ft + right_ft + add_ft' },
      ] },
      { title: 'Quality Verification', fields: [
        { key: 'dia_mm', label: 'Diameter', unit: 'mm', type: 'number', required: true },
        { key: 'height_mm', label: 'Height', unit: 'mm', type: 'number', required: true },
        { key: 'ss304_ok', label: 'SS 304 material verified', type: YN, required: true },
        { key: 'fixing_ok', label: 'Fixing / anchorage verified', type: YN, required: true },
        { key: 'finish_ok', label: 'Installation finish verified', type: YN, required: true },
      ] },
    ],
    qtyExpr: 'total_rft',
    checks: [
      { key: 'dia', label: 'Diameter 50 mm', expr: 'dia_mm == lim_hr_dia', when: 'dia_mm > 0', level: 'flag', message: 'Handrail diameter not 50 mm' },
      { key: 'height', label: 'Height 750–900 mm', expr: 'height_mm >= lim_hr_h_min && height_mm <= lim_hr_h_max', when: 'height_mm > 0', level: 'flag', message: 'Handrail height outside 750–900 mm' },
      { key: 'ss304', label: 'SS 304 verified', expr: 'ss304_ok == 1', level: 'error', message: 'SS 304 material verification is mandatory' },
      { key: 'fixing', label: 'Fixing verified', expr: 'fixing_ok == 1', level: 'error', message: 'Fixing / anchorage not verified' },
    ],
    photos: [ph('p1', 'Before installation', 'PRE'), ph('p2', 'Installation in progress', 'WIP'), ph('p3', 'Diameter measurement', 'WIP'), ph('p4', 'Height measurement', 'WIP'), ph('p5', 'SS 304 grade / certificate', 'POST'), ph('p6', 'Completed handrail', 'POST')],
    naReasons: NA_COMMON, existingReasons: EXISTING_COMMON, notFeasibleReasons: NA_COMMON,
  },
  {
    code: '03', name: 'PU Tactile Directional Strips', short: 'Tactile Strips', appliesTo: ['BRANCH', 'ATM'], uom: 'Sq Ft', group: 'PU Tactile Strips', boqCode: 'B-03',
    measure: '{full_strips} full + {cuts} cuts · lift {lift_full_strips} full + {lift_cuts} cuts',
    sections: [
      { title: 'A. Strip Size', fields: [
        // Branch work area: Branch and/or Lift (both can be ticked) · ATM work area: ATM only
        { key: 'location', label: 'Installed at', type: 'multiselect', options: ['Branch', 'Lift'], fallback: 'Branch', required: true, showIf: 'is_atm == 0' },
        { key: 'strip_len_mm', label: 'Strip / tile length', unit: 'mm', type: 'number', required: true, default: 300 },
        { key: 'strip_wid_mm', label: 'Strip / tile width', unit: 'mm', type: 'number', required: true, default: 300 },
        { key: 'strip_area', label: 'Area per strip', unit: 'sq ft', type: 'formula', expr: 'strip_len_mm * strip_wid_mm / 92903.04', decimals: 3 },
      ] },
      { title: 'B. Branch / ATM', showIf: 'is_atm == 1 || location__branch == 1', fields: [
        { key: 'full_strips', label: 'Full strips installed', unit: 'Nos', type: 'number', required: true, showIf: 'is_atm == 1 || location__branch == 1' },
        { key: 'cuts', label: 'Cut pieces', type: 'rows', rowExpr: 'length_mm * width_mm / 92903.04', showIf: 'is_atm == 1 || location__branch == 1',
          rowFields: [{ key: 'length_mm', label: 'Length mm', type: 'number' }, { key: 'width_mm', label: 'Width mm', type: 'number' }] },
        { key: 'main_area', label: 'Area', unit: 'sq ft', type: 'formula', expr: 'full_strips * strip_area + cuts_total', showIf: 'is_atm == 1 || location__branch == 1' },
      ] },
      { title: 'C. Lift', showIf: 'is_atm == 0 && location__lift == 1', fields: [
        { key: 'lift_full_strips', label: 'Full strips installed (lift)', unit: 'Nos', type: 'number', required: true, showIf: 'is_atm == 0 && location__lift == 1' },
        { key: 'lift_cuts', label: 'Cut pieces (lift)', type: 'rows', rowExpr: 'length_mm * width_mm / 92903.04', showIf: 'is_atm == 0 && location__lift == 1',
          rowFields: [{ key: 'length_mm', label: 'Length mm', type: 'number' }, { key: 'width_mm', label: 'Width mm', type: 'number' }] },
        { key: 'lift_area', label: 'Area (lift)', unit: 'sq ft', type: 'formula', expr: 'if(is_atm == 0 && location__lift == 1, lift_full_strips * strip_area + lift_cuts_total, 0)', showIf: 'is_atm == 0 && location__lift == 1' },
      ] },
      { title: 'Total', fields: [
        { key: 'area', label: 'Total installed area (no wastage)', unit: 'sq ft', type: 'formula', expr: 'if(is_atm == 1 || location__branch == 1, main_area, 0) + lift_area' },
      ] },
    ],
    qtyExpr: 'area',
    photos: [ph('p1', 'Existing floor', 'PRE'), ph('p2', 'Installation in progress', 'WIP'), ph('p3', 'After completion', 'POST')],
    naReasons: NA_COMMON, existingReasons: EXISTING_COMMON, notFeasibleReasons: NA_COMMON,
  },
  {
    code: '04', name: 'PU Tactile Warning Studs', short: 'Tactile Studs', appliesTo: ['BRANCH', 'ATM'], uom: 'Sq Ft', group: 'PU Tactile Studs', boqCode: 'B-04',
    measure: '{tiles} tiles · lift {lift_tiles} tiles · {total_studs} studs',
    sections: [
      { title: 'Warning Studs', fields: [
        { key: 'location', label: 'Installed at', type: 'multiselect', options: ['Branch', 'Lift'], fallback: 'Branch', required: true, showIf: 'is_atm == 0' },
        { key: 'stud_dia_mm', label: 'Stud dia', unit: 'mm', type: 'number', default: 25 },
        { key: 'studs_per_tile', label: 'Studs per tile', type: 'number', default: 36 },
        { key: 'tile_len_mm', label: 'Tile length', unit: 'mm', type: 'number', required: true, default: 300 },
        { key: 'tile_wid_mm', label: 'Tile width', unit: 'mm', type: 'number', required: true, default: 300 },
        { key: 'tiles', label: 'Tiles installed — Branch / ATM', unit: 'Nos', type: 'number', required: true, showIf: 'is_atm == 1 || location__branch == 1' },
        { key: 'lift_tiles', label: 'Tiles installed — Lift', unit: 'Nos', type: 'number', required: true, showIf: 'is_atm == 0 && location__lift == 1' },
        { key: 'all_tiles', label: 'Total tiles', type: 'formula', expr: 'if(is_atm == 1 || location__branch == 1, tiles, 0) + if(is_atm == 0 && location__lift == 1, lift_tiles, 0)', decimals: 0 },
        { key: 'total_studs', label: 'Total studs', type: 'formula', expr: 'all_tiles * studs_per_tile', decimals: 0 },
        { key: 'area', label: 'Installed area', unit: 'sq ft', type: 'formula', expr: 'all_tiles * tile_len_mm * tile_wid_mm / 92903.04' },
      ] },
      { title: 'Quality Checks', fields: [
        { key: 'q_location', label: 'Warning location correctly identified', type: YN, required: true },
        { key: 'q_fixed', label: 'Studs / tiles properly fixed', type: YN, required: true },
        { key: 'q_surface', label: 'Surface condition verified', type: YN, required: true },
      ] },
    ],
    qtyExpr: 'area',
    checks: [{ key: 'fixed', label: 'Properly fixed', expr: 'q_fixed == 1', level: 'error', message: 'Studs not verified as properly fixed' }],
    photos: [ph('p1', 'Existing floor', 'PRE'), ph('p2', 'Installation in progress', 'WIP'), ph('p3', 'After completion', 'POST')],
    naReasons: NA_COMMON, existingReasons: EXISTING_COMMON, notFeasibleReasons: NA_COMMON,
  },
  {
    code: '05', name: 'Accessibility Signages', short: 'Signages', inactive: true, appliesTo: ['BRANCH', 'ATM'], uom: 'Nos', group: 'Accessibility Signages', boqCode: 'B-05',
    measure: '{signs} types',
    sections: [{ title: 'Signage Details', fields: [
      { key: 'signs', label: 'Signage list (type-wise)', type: 'rows', rowExpr: 'qty', required: true,
        rowFields: [{ key: 'type', label: 'Signage type', type: 'select', options: ['Accessible entrance', 'Accessible toilet', 'Wheelchair route', 'Priority counter', 'Ramp', 'Other'] }, { key: 'location', label: 'Location', type: 'text' }, { key: 'qty', label: 'Qty', type: 'number' }] },
      { key: 'language', label: 'Language', type: 'multiselect', options: LANG, required: true },
    ] }],
    qtyExpr: 'signs_total',
    photos: [ph('p1', 'Existing location', 'PRE'), ph('p2', 'Signage installation', 'WIP', false), ph('p3', 'Completed signage — all', 'POST'), ph('p4', 'Close-up showing readability', 'POST', false)],
    naReasons: NA_COMMON, existingReasons: EXISTING_COMMON, notFeasibleReasons: NA_COMMON,
  },
  {
    code: '06', name: 'Floor Directional Stickers', short: 'Floor Stickers', inactive: true, appliesTo: ['BRANCH'], uom: 'Nos', group: 'Floor Stickers', boqCode: 'B-06',
    sections: [{ title: 'Details', fields: [
      { key: 'description', label: 'Sticker description', type: 'text' },
      { key: 'direction', label: 'Direction indicated / placement', type: 'text', required: true },
      { key: 'installed', label: 'Installed quantity', unit: 'Nos', type: 'number', required: true },
      { key: 'finish', label: 'Material / finish', type: 'text' },
      { key: 'condition', label: 'Installation condition', type: 'select', options: COND },
    ] }],
    qtyExpr: 'installed',
    photos: [ph('p1', 'Before floor', 'PRE'), ph('p2', 'Installed route', 'POST')],
    naReasons: NA_COMMON, existingReasons: EXISTING_COMMON, notFeasibleReasons: NA_COMMON,
  },
  {
    code: '07', name: 'Priority Counter Floor Stickers', short: 'Priority Stickers', appliesTo: ['BRANCH'], uom: 'Nos', group: 'Floor Stickers', boqCode: 'B-07',
    sections: [{ title: 'Details', fields: [
      { key: 'installed', label: 'Installed quantity', unit: 'Nos', type: 'number', required: true, default: 1 },
      { key: 'placement', label: 'Placement verified', type: YN, required: true },
      { key: 'condition', label: 'Sticker condition', type: 'select', options: COND },
    ] }],
    qtyExpr: 'installed',
    photos: [ph('p1', 'Before', 'PRE'), ph('p2', 'After', 'POST')],
    naReasons: NA_COMMON, existingReasons: EXISTING_COMMON, notFeasibleReasons: NA_COMMON,
  },
  {
    code: '08', name: 'Teller Counter Floor Stickers', short: 'Teller Stickers', appliesTo: ['BRANCH'], uom: 'Nos', group: 'Floor Stickers', boqCode: 'B-08',
    sections: [{ title: 'Details', fields: [
      { key: 'installed', label: 'Installed quantity', unit: 'Nos', type: 'number', required: true, default: 1 },
      { key: 'placement', label: 'Placement verified', type: YN, required: true },
      { key: 'condition', label: 'Sticker condition', type: 'select', options: COND },
    ] }],
    qtyExpr: 'installed',
    photos: [ph('p1', 'Before', 'PRE'), ph('p2', 'After', 'POST')],
    naReasons: NA_COMMON, existingReasons: EXISTING_COMMON, notFeasibleReasons: NA_COMMON,
  },
  {
    code: '09', name: 'Acrylic May I Help You Signboard', short: 'May I Help You', appliesTo: ['BRANCH'], uom: 'Nos', group: 'Acrylic Boards', boqCode: 'B-09',
    sections: [{ title: 'Details', fields: [
      { key: 'language', label: 'Language', type: 'multiselect', options: LANG },
      { key: 'installed', label: 'Installed quantity', unit: 'Nos', type: 'number', required: true, default: 1 },
    ] }],
    qtyExpr: 'installed',
    photos: [ph('p1', 'Counter before installation', 'PRE'), ph('p2', 'Completed signboard', 'POST')],
    naReasons: NA_COMMON, existingReasons: ['Existing board in good condition', 'Other reason'], notFeasibleReasons: NA_COMMON,
  },
  {
    code: '10', name: 'Acrylic Priority Counter Signboard', short: 'Priority Board', appliesTo: ['BRANCH'], uom: 'Nos', group: 'Acrylic Boards', boqCode: 'B-10',
    sections: [{ title: 'Details', fields: [
      { key: 'identified', label: 'Priority counter identified', type: YN, required: true },
      { key: 'language', label: 'Approved language', type: 'multiselect', options: LANG },
      { key: 'installed', label: 'Installed quantity', unit: 'Nos', type: 'number', required: true },
      { key: 'placement', label: 'Placement verified', type: YN, required: true },
      { key: 'condition', label: 'Installation condition', type: 'select', options: COND },
    ] }],
    qtyExpr: 'installed',
    photos: [ph('p1', 'Priority counter before', 'PRE'), ph('p2', 'Completed signboard', 'POST')],
    naReasons: NA_COMMON, existingReasons: EXISTING_COMMON, notFeasibleReasons: NA_COMMON,
  },
  {
    code: '11', name: 'Acrylic Braille Signage Set of 7', short: 'Braille Set', appliesTo: ['BRANCH'], uom: 'Sets', group: 'Braille Set', boqCode: 'B-11',
    measure: '{braille_installed}/7 signs',
    sections: [{ title: 'Braille set of 7 · one photo per sign', fields: [
      { key: 'braille', label: 'Signage checklist', type: 'checklist', required: true,
        items: BRAILLE_7 },
    ] }],
    // a set is counted only when all 7 components are installed
    qtyExpr: 'if(braille_installed >= 7, 1, 0)',
    checks: [{ key: 'complete', label: 'All 7 installed', expr: 'braille_installed >= 7', level: 'flag', message: 'Braille set incomplete — set not counted' }],
    photos: [1, 2, 3, 4, 5, 6, 7].map((n) => ph('s' + n, BRAILLE_7[n - 1], 'POST')),
    naReasons: NA_COMMON, existingReasons: EXISTING_COMMON, notFeasibleReasons: NA_COMMON,
  },
  {
    code: '12', name: 'Ramp Braille Signage (SS)', short: 'Ramp Braille', appliesTo: ['BRANCH', 'ATM'], uom: 'Nos', group: 'SS Braille Sign', boqCode: 'B-12',
    measure: '{installed} Nos',
    sections: [{ title: 'Details', fields: [
      { key: 'ramp', label: 'Ramp available', type: YN },
      { key: 'location', label: 'Ramp location', type: 'text' },
      { key: 'installed', label: 'Installed quantity', unit: 'Nos', type: 'number' },
      { key: 'placement', label: 'Placement verified', type: YN },
    ] }],
    qtyExpr: 'installed',
    photos: [ph('p1', 'Supporting photos', 'POST')], // one slot, several photos (client: no before/during/after here)
    naReasons: ['No ramp at this site', ...NA_COMMON], existingReasons: EXISTING_COMMON, notFeasibleReasons: NA_COMMON,
  },
  {
    code: '13', name: 'Stair Start Braille Signage', short: 'Stair Start Braille', appliesTo: ['BRANCH', 'ATM'], uom: 'Nos', group: 'Stair Braille', boqCode: 'B-13',
    sections: [{ title: 'Details', fields: [
      { key: 'staircase', label: 'Staircase available', type: YN },
      { key: 'location', label: 'Staircase location', type: 'text' },
      { key: 'installed', label: 'Installed quantity', unit: 'Nos', type: 'number' },
      { key: 'placement', label: 'Placement verified', type: YN },
    ] }],
    qtyExpr: 'installed',
    photos: [ph('p1', 'Staircase start before', 'PRE'), ph('p2', 'Completed signage', 'POST'), ph('p3', 'Close-up', 'POST', false)],
    naReasons: ['No staircase at this branch', ...NA_COMMON], existingReasons: EXISTING_COMMON, notFeasibleReasons: NA_COMMON,
  },
  {
    code: '14', name: 'Stair End Braille Signage', short: 'Stair End Braille', appliesTo: ['BRANCH', 'ATM'], uom: 'Nos', group: 'Stair Braille', boqCode: 'B-14',
    linkedTo: '13',
    sections: [{ title: 'Details', fields: [
      { key: 'staircase', label: 'Staircase available', type: YN },
      { key: 'location', label: 'Staircase end location', type: 'text' },
      { key: 'installed', label: 'Installed quantity', unit: 'Nos', type: 'number' },
      { key: 'placement', label: 'Placement verified', type: YN },
    ] }],
    qtyExpr: 'installed',
    photos: [ph('p1', 'Staircase end before', 'PRE'), ph('p2', 'Completed signage', 'POST'), ph('p3', 'Close-up', 'POST', false)],
    naReasons: ['No staircase at this branch', ...NA_COMMON], existingReasons: EXISTING_COMMON, notFeasibleReasons: NA_COMMON,
  },
  {
    code: '15', name: 'Induction Hearing Loop', short: 'Hearing Loop', appliesTo: ['BRANCH'], uom: 'Nos', group: 'Hearing Loop', boqCode: 'B-15',
    measure: 'Contacta IL-PL20 · S/N {serial}',
    // make & model are the same at every branch (set once by admin in the master) — engineer enters only the serial number; always at the priority counter
    sections: [{ title: 'Installation & Testing — Contacta IL-PL20 at priority counter', fields: [
      { key: 'serial', label: 'Serial number', type: 'text', required: true },
      { key: 'power', label: 'Power supply available', type: YN, required: true },
      { key: 'tested', label: 'Functional test conducted (with hearing aid)', type: YN, required: true },
      { key: 'result', label: 'Test result', type: 'select', options: ['Pass', 'Fail'], required: true },
    ] }],
    qtyExpr: '1', // one machine per branch
    checks: [
      { key: 'tested', label: 'Functional test done', expr: 'tested == 1', level: 'error', message: 'Hearing loop functional test not done' },
      { key: 'pass', label: 'Test passed', expr: 'result__pass == 1', level: 'flag', message: 'Hearing loop test failed' },
    ],
    photos: [ph('p1', 'Counter before installation', 'PRE', false), ph('p2', 'Equipment installation', 'WIP'), ph('p4', 'Functional testing', 'POST')],
    naReasons: NA_COMMON, existingReasons: EXISTING_COMMON, notFeasibleReasons: NA_COMMON,
  },
  {
    code: '16', name: 'Lux Reading — Teller Counter', short: 'Lux Teller', appliesTo: ['BRANCH'], uom: 'Lux', group: null, billable: false,
    measure: '{reading} lux',
    sections: [{ title: 'Teller counter lux', fields: [
      { key: 'identified', label: 'Teller counter identified', type: YN, required: true },
      { key: 'meter', label: 'Lux meter make / model', type: 'text' },
      { key: 'reading', label: 'Lux reading', unit: 'lux', type: 'number', required: true },
    ] }],
    checks: [{ key: 'range', label: 'At least 350 lux', expr: 'reading >= lim_lux_min', when: 'reading > 0', level: 'flag', message: 'Lux reading below 350 — remarks required' }],
    photos: [ph('p2', 'Lux meter showing reading', 'POST')],
    naReasons: NA_COMMON, existingReasons: EXISTING_COMMON, notFeasibleReasons: NA_COMMON,
  },
  {
    code: '17', name: 'Lux Reading — Priority Counter', short: 'Lux Priority', appliesTo: ['BRANCH'], uom: 'Lux', group: null, billable: false,
    measure: '{reading} lux',
    sections: [{ title: 'Priority counter lux', fields: [
      { key: 'identified', label: 'Priority counter identified', type: YN, required: true },
      { key: 'meter', label: 'Lux meter make / model', type: 'text' },
      { key: 'reading', label: 'Lux reading', unit: 'lux', type: 'number', required: true },
    ] }],
    checks: [{ key: 'range', label: 'At least 350 lux', expr: 'reading >= lim_lux_min', when: 'reading > 0', level: 'flag', message: 'Lux reading below 350 — remarks required' }],
    photos: [ph('p2', 'Lux meter showing reading', 'POST')],
    naReasons: NA_COMMON, existingReasons: EXISTING_COMMON, notFeasibleReasons: NA_COMMON,
  },
  {
    code: '18', name: 'Wheelchair Manoeuvring Space', short: 'Wheelchair Space', appliesTo: ['ATM'], uom: 'mm', group: null, billable: false,
    measure: '{width_mm} × {length_mm} mm',
    // inside the ATM only — one assessment, no location list; if not available the engineer must write remarks
    sections: [{ title: 'Inside ATM (required 1500 × 1500 mm)', fields: [
      { key: 'accessible', label: 'Wheelchair manoeuvring space available', type: YN, required: true },
      { key: 'width_mm', label: 'Clear width', unit: 'mm', type: 'number' },
      { key: 'length_mm', label: 'Clear length', unit: 'mm', type: 'number' },
    ] }],
    checks: [
      { key: 'available', label: 'Space available', expr: 'accessible == 1', level: 'flag', message: 'Wheelchair space not available — remarks required' },
    ],
    photos: [ph('p1', 'Wheelchair space inside ATM', 'POST')],
    naReasons: NA_COMMON, existingReasons: EXISTING_COMMON, notFeasibleReasons: NA_COMMON,
  },
  {
    // client 6 Dec: one reading magnifying glass handed over at every branch (billed per piece)
    code: '19', name: 'Reading Magnifying Glass', short: 'Magnifier', appliesTo: ['BRANCH'], uom: 'Nos', group: 'Magnifying Glass', boqCode: 'B-19',
    measure: '{handed} handed over',
    sections: [{ title: 'Handover', fields: [
      { key: 'handed', label: 'Magnifying glass handed over to branch', type: YN, required: true },
      { key: 'receivedBy', label: 'Received by (name)', type: 'text' },
    ] }],
    qtyExpr: 'handed == 1 ? 1 : 0',
    photos: [ph('p1', 'Magnifying glass handed over', 'POST')],
    naReasons: NA_COMMON, existingReasons: EXISTING_COMMON, notFeasibleReasons: NA_COMMON,
  },
  {
    // client 6 Dec: Push / Pull braille signage on doors — 1 set = Push + Pull
    code: '21', name: 'Braille Signage for Door Operation (Push / Pull)', short: 'Door Braille', appliesTo: ['BRANCH', 'ATM'], uom: 'Sets', group: 'Door Braille', boqCode: 'B-21',
    measure: '{installed} Sets',
    sections: [{ title: 'Details', fields: [
      { key: 'location', label: 'Door location', type: 'text' },
      { key: 'installed', label: 'Sets installed (1 set = Push + Pull)', unit: 'Sets', type: 'number' },
    ] }],
    qtyExpr: 'installed',
    photos: [ph('p1', 'Push / Pull signage installed', 'POST')],
    naReasons: ['No push / pull door at this site', ...NA_COMMON], existingReasons: EXISTING_COMMON, notFeasibleReasons: NA_COMMON,
  },
  {
    // client 31 Dec: granite cladding laid on top of the RCC cement ramp — billed per running sq ft (₹540)
    code: '22', name: 'Granite Ramp (Granite on RCC Ramp)', short: 'Granite Ramp', appliesTo: ['BRANCH', 'ATM'], uom: 'Rsft', group: 'Granite on Ramp', boqCode: 'B-22',
    measure: '{length_ft}×{width_ft} ft = {area} Rsft',
    sections: [{ title: 'Granite measurement', fields: [
      { key: 'length_ft', label: 'Granite length', unit: 'ft', type: 'number' },
      { key: 'width_ft', label: 'Granite width', unit: 'ft', type: 'number' },
      { key: 'sections', label: 'Extra granite pieces (landing / sides / steps)', type: 'rows', rowExpr: 'length * width',
        rowFields: [{ key: 'label', label: 'Piece', type: 'text' }, { key: 'length', label: 'Length ft', type: 'number' }, { key: 'width', label: 'Width ft', type: 'number' }] },
      { key: 'area', label: 'Total granite', unit: 'Rsft', type: 'formula', expr: 'length_ft * width_ft + sections_total', decimals: 2 },
    ] }],
    qtyExpr: 'area',
    photos: [ph('p1', 'RCC ramp before granite', 'PRE'), ph('p2', 'Granite laying in progress', 'WIP', false), ph('p3', 'Completed granite ramp', 'POST')],
    naReasons: ['No RCC ramp at this site', 'Granite not required', ...NA_COMMON], existingReasons: EXISTING_COMMON, notFeasibleReasons: NA_COMMON,
  },
  {
    // client 31 Dec: one wheelchair provided at each branch — Yes = billed ₹5,400, No = nothing
    code: '23', name: 'Provision of Wheelchair', short: 'Wheelchair', appliesTo: ['BRANCH'], uom: 'Nos', group: 'Wheelchair', boqCode: 'B-23',
    measure: '{given} provided',
    sections: [{ title: 'Wheelchair', fields: [
      { key: 'given', label: 'Wheelchair provided to branch (No = not billed)', type: YN, default: 0 },
      { key: 'receivedBy', label: 'Received by (name)', type: 'text' },
    ] }],
    qtyExpr: 'given == 1 ? 1 : 0',
    photos: [ph('p1', 'Wheelchair handed over at branch', 'POST', false)],
    naReasons: NA_COMMON, existingReasons: ['Branch already has a wheelchair', ...EXISTING_COMMON], notFeasibleReasons: NA_COMMON,
  },
];
