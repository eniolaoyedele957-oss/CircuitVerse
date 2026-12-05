const scenarios = {
  obstacle: {
    id: 'obstacle',
    index: '01',
    difficulty: 'LEVEL 01',
    title: 'A clear delivery.',
    description: 'Guide CV-07 to the drop point. A road hazard is blocking the shortest route — give your robot a way around.',
    target: 'DELIVER THE PARCEL',
    events: [{ condition: 'Obstacle detected', action: 'Reroute' }],
    route: 'M160 358H275V250H475V250H565V142H749V250H850V358',
    points: [[160, 358], [275, 358], [275, 250], [475, 250], [565, 250], [565, 142], [749, 142], [749, 250], [850, 250], [850, 358]],
    ruleCondition: 'Obstacle detected',
    expected: 'Reroute'
  },
  signal: {
    id: 'signal',
    index: '02',
    difficulty: 'LEVEL 02',
    title: 'Read the crossing.',
    description: 'A signal controls the next intersection. Pause for red, then continue to the delivery point.',
    target: 'CROSS ON GREEN',
    events: [{ condition: 'Signal is red', action: 'Wait for green' }],
    route: 'M160 358H275V250H475V250H749V250H850V358',
    points: [[160, 358], [275, 358], [275, 250], [475, 250], [749, 250], [850, 250], [850, 358]],
    ruleCondition: 'Signal is red',
    expected: 'Wait for green'
  },
  detour: {
    id: 'detour',
    index: '03',
    difficulty: 'LEVEL 03',
    title: 'Think two moves ahead.',
    description: 'The direct road is closed and a hazard blocks the detour. Handle both sensor events to finish the route.',
    target: 'CLEAR BOTH HAZARDS',
    events: [{ condition: 'Road blocked', action: 'Take alternate route' }, { condition: 'Obstacle detected', action: 'Reroute' }],
    route: 'M160 358H275V250H475V250H565V142H749V250H850V358',
    points: [[160, 358], [275, 358], [275, 250], [475, 250], [565, 250], [565, 142], [749, 142], [749, 250], [850, 250], [850, 358]],
    ruleCondition: 'Road blocked',
    expected: 'Take alternate route'
  }
};

const initialRules = [
  { condition: 'Obstacle detected', action: 'Reroute' },
  { condition: 'Signal is red', action: 'Wait for green' },
  { condition: 'Destination reached', action: 'Deliver package' }
];
const conditions = ['Obstacle detected', 'Road blocked', 'Signal is red', 'Destination reached', 'Package is low'];
const actions = ['Reroute', 'Take alternate route', 'Wait for green', 'Deliver package', 'Stop and alert'];
const storageKey = 'circuitverse.experiments.v1';
const rulesList = document.getElementById('rules-list');
const runButton = document.getElementById('run-button');
const resetButton = document.getElementById('reset-button');
const toast = document.getElementById('toast-notice');
const themeToggle = document.getElementById('theme-toggle');
const themeStorageKey = 'circuitverse.theme';
const gateType = document.getElementById('gate-type');
const gateInputs = { a: false, b: false };
let currentScenario = scenarios.obstacle;
let runInProgress = false;
let runToken = 0;
let latestResult = null;
let dirty = false;
let toastTimer;

const reduceMotionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
const prefersReducedMotion = () => Boolean(reduceMotionQuery && reduceMotionQuery.matches);

/* ---------------------------------------------------------------------------
 * TapeOut on X Layer
 * CircuitVerse does not deploy circuits. It calls public circuits that other
 * builders have already taped out, through their read-only eval() view function:
 * no wallet, no gas, nothing written on-chain.
 * ------------------------------------------------------------------------- */
const TAPEOUT = {
  rpcUrl: 'https://xlayer.drpc.org',
  chainId: 196,
  processor: '0x839bdd6fa7a66416a609a735e11de5411b98574e',
  circuits: { XOR: 1, NAND: 2 },
  moveCheck: { address: '0x35C6EcB626f32663Ad3B11d4312cec17e6b854A6', id: 1 },
  ethersUrl: 'https://cdn.jsdelivr.net/npm/ethers@6.13.4/dist/ethers.umd.min.js',
  timeoutMs: 15000,
  abi: [
    'function circuitInfo(uint256 id) view returns (uint32 nIn, uint32 nOut, uint32 nState, uint32 gateCount)',
    'function netlist(uint256 id) view returns (bytes)',
    'function eval(uint256 id, bytes inputs) view returns (bytes)'
  ]
};
const explorerUrl = (address) => `https://www.oklink.com/xlayer/address/${address}`;
// Number of TapeOut eval() calls each sandbox gate needs.
const gateCallPlan = { NAND: 1, XOR: 1, NOT: 1, AND: 2, OR: 3 };
const gatePlanText = {
  NAND: 'NAND circuit 2 called directly',
  XOR: 'XOR circuit 1 called directly',
  NOT: 'built as NAND(A, A): 1 NAND call',
  AND: 'built as NOT(NAND(A, B)): 2 NAND calls',
  OR: 'built as NAND(NOT A, NOT B): 3 NAND calls'
};

let ethersLoader = null;
let tapeoutProvider = null;
const circuitContracts = new Map();

function loadEthers() {
  if (window.ethers) return Promise.resolve(window.ethers);
  if (!ethersLoader) {
    ethersLoader = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = TAPEOUT.ethersUrl;
      script.async = true;
      script.crossOrigin = 'anonymous';
      script.onload = () => (window.ethers ? resolve(window.ethers) : reject(new Error('ethers loaded without a global.')));
      script.onerror = () => reject(new Error('Could not download ethers.'));
      document.head.append(script);
    }).catch((error) => {
      ethersLoader = null;
      throw error;
    });
  }
  return ethersLoader;
}

async function getCircuitContract(address) {
  const ethers = await loadEthers();
  if (!tapeoutProvider) {
    // The free RPC rejects large JSON-RPC batches, so send one request at a time.
    // staticNetwork skips the extra eth_chainId round trip; the chain id is fixed.
    tapeoutProvider = new ethers.JsonRpcProvider(TAPEOUT.rpcUrl, TAPEOUT.chainId, { batchMaxCount: 1, staticNetwork: true });
  }
  if (!circuitContracts.has(address)) {
    circuitContracts.set(address, new ethers.Contract(address, TAPEOUT.abi, tapeoutProvider));
  }
  return circuitContracts.get(address);
}

function withTimeout(promise, ms = TAPEOUT.timeoutMs) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = window.setTimeout(() => reject(new Error(`X Layer did not answer within ${ms / 1000}s.`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => window.clearTimeout(timer));
}

async function withRetry(task, attempts = 2) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await withTimeout(task());
    } catch (error) {
      lastError = error;
      if (attempt < attempts - 1) await new Promise((resolve) => window.setTimeout(resolve, 700));
    }
  }
  throw lastError;
}

async function evalTwoInputCircuit(circuitId, a, b) {
  const contract = await getCircuitContract(TAPEOUT.processor);
  // TAP-02 packing: input bits are LSB first, so a 2-input gate takes ONE byte = A + 2*B.
  const packed = Uint8Array.of(Number(a) + 2 * Number(b));
  const output = window.ethers.getBytes(await withRetry(() => contract.eval(circuitId, packed)));
  if (!output.length) throw new Error('TapeOut returned an empty output.');
  return (output[0] & 1) === 1; // The output is bit 0 of the first returned byte.
}

// Evaluates a sandbox gate on TapeOut. onCall(n, total) fires before each eval() call.
async function tapeoutGate(type, a, b, onCall = () => {}) {
  const total = gateCallPlan[type];
  if (!total) throw new Error(`Unknown logic gate: ${type}`);
  let calls = 0;
  const call = async (circuit, x, y) => {
    onCall(calls + 1, total);
    const value = await evalTwoInputCircuit(TAPEOUT.circuits[circuit], x, y);
    calls += 1;
    return value;
  };
  const nand = (x, y) => call('NAND', x, y);
  let value;
  if (type === 'NAND') value = await nand(a, b);
  else if (type === 'XOR') value = await call('XOR', a, b);
  else if (type === 'NOT') value = await nand(a, a);
  else if (type === 'AND') {
    const n = await nand(a, b);
    value = await nand(n, n);
  } else {
    const notA = await nand(a, a);
    const notB = await nand(b, b);
    value = await nand(notA, notB);
  }
  return { value, calls };
}

async function readCircuitInfo(address, id) {
  const contract = await getCircuitContract(address);
  const info = await withRetry(() => contract.circuitInfo(id));
  return { nIn: Number(info[0]), nOut: Number(info[1]), nState: Number(info[2]), gateCount: Number(info[3]) };
}

function friendlyTapeoutError(error) {
  console.error('TapeOut request failed.', error);
  if (navigator.onLine === false) return 'You seem to be offline. Reconnect and try again. Your local result still stands.';
  if (error && /download ethers|without a global/.test(error.message)) {
    return 'Could not load the blockchain library. Check your connection or ad blocker, then try again.';
  }
  return 'X Layer’s free RPC didn’t answer in time. Your local result still stands. Try again in a moment.';
}

/* Count-up numbers */
const countFrames = new WeakMap();
function cancelCount(element) {
  window.cancelAnimationFrame(countFrames.get(element));
  countFrames.delete(element);
}
function countUp(element, target, { pad = 0, suffix = '', locale = false, duration = 750 } = {}) {
  const format = (value) => {
    const rounded = Math.round(value);
    return `${locale ? rounded.toLocaleString('en-US') : String(rounded).padStart(pad, '0')}${suffix}`;
  };
  cancelCount(element);
  if (prefersReducedMotion() || !Number.isFinite(target) || target === 0) {
    element.textContent = format(target);
    return;
  }
  const start = performance.now();
  const tick = (now) => {
    const t = Math.min(1, (now - start) / duration);
    element.textContent = format(target * (1 - Math.pow(1 - t, 3)));
    if (t < 1) countFrames.set(element, window.requestAnimationFrame(tick));
    else countFrames.delete(element);
  };
  countFrames.set(element, window.requestAnimationFrame(tick));
}

/* ---------------------------------------------------------------------------
 * Dynamic Island navigation
 * Collapsed: logo + current section. Hover / tap / Enter expands into the nav.
 * Live activity: runs and TapeOut checks take over the pill, then it shrinks back.
 * ------------------------------------------------------------------------- */
const island = (() => {
  const root = document.getElementById('island');
  const pill = document.getElementById('island-toggle');
  const panel = document.getElementById('island-panel');
  const label = document.getElementById('island-label');
  const activity = document.getElementById('island-activity');
  const activityText = document.getElementById('island-activity-text');
  const live = document.getElementById('island-live');
  const links = [...panel.querySelectorAll('.nav-link')];
  const sections = links.map((link) => document.querySelector(link.getAttribute('href'))).filter(Boolean);
  const hoverCapable = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  let expanded = false;
  let hovering = false;
  let hoverSuppressed = false;
  let leaveTimer;
  let activityTimer;
  let activityOwner = null;
  let scrollFrame = 0;

  function layout() {
    const panelWidth = Math.min(600, window.innerWidth - 24);
    root.style.setProperty('--panel-w', `${panelWidth}px`);
    const pillWidth = Math.min(pill.offsetWidth, window.innerWidth - 24);
    const pillHeight = pill.offsetHeight;
    root.style.width = `${expanded ? Math.max(panelWidth, pillWidth) : pillWidth}px`;
    root.style.height = `${expanded ? pillHeight + panel.offsetHeight : pillHeight}px`;
  }

  function setExpanded(next, { focusFirst = false } = {}) {
    if (expanded === next) return;
    expanded = next;
    root.classList.toggle('is-expanded', next);
    pill.setAttribute('aria-expanded', String(next));
    panel.inert = !next;
    layout();
    if (next && focusFirst) (panel.querySelector('.nav-link.active') || links[0]).focus();
  }

  function setCurrent(section) {
    links.forEach((link) => {
      const active = link.getAttribute('href') === `#${section.id}`;
      link.classList.toggle('active', active);
      if (active) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
    const name = links.find((link) => link.getAttribute('href') === `#${section.id}`)?.textContent || 'Overview';
    if (label.textContent === name) return;
    label.textContent = name;
    label.classList.remove('is-swapping');
    void label.offsetWidth;
    label.classList.add('is-swapping');
    layout();
  }

  function trackScroll() {
    scrollFrame = 0;
    const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
    const line = window.innerHeight * 0.38;
    let current = sections[0];
    sections.forEach((section) => {
      if (section.getBoundingClientRect().top <= line) current = section;
    });
    setCurrent(atBottom ? sections[sections.length - 1] : current);
  }

  function showActivity(owner, text) {
    window.clearTimeout(activityTimer);
    activityOwner = owner;
    root.classList.add('is-live');
    root.classList.remove('is-done', 'is-error');
    activityText.textContent = text;
    activity.hidden = false;
    label.hidden = true;
    layout();
  }

  function clearActivity(owner) {
    if (owner && owner !== activityOwner) return;
    window.clearTimeout(activityTimer);
    activityOwner = null;
    root.classList.remove('is-live', 'is-done', 'is-error');
    activity.hidden = true;
    label.hidden = false;
    layout();
  }

  pill.addEventListener('click', (event) => {
    const keyboard = event.detail === 0;
    if (expanded && hovering && !keyboard) return; // already open from hover
    setExpanded(!expanded, { focusFirst: keyboard });
    if (!expanded) hoverSuppressed = true;
  });
  root.addEventListener('pointerenter', (event) => {
    if (!hoverCapable || event.pointerType !== 'mouse') return;
    hovering = true;
    window.clearTimeout(leaveTimer);
    if (!hoverSuppressed) setExpanded(true);
  });
  root.addEventListener('pointerleave', (event) => {
    if (!hoverCapable || event.pointerType !== 'mouse') return;
    hovering = false;
    hoverSuppressed = false;
    leaveTimer = window.setTimeout(() => {
      if (!root.contains(document.activeElement) || document.activeElement === pill) setExpanded(false);
    }, 220);
  });
  document.addEventListener('pointerdown', (event) => {
    if (expanded && !root.contains(event.target)) setExpanded(false);
  }, { passive: true });
  root.addEventListener('focusout', (event) => {
    if (!hovering && expanded && !root.contains(event.relatedTarget)) setExpanded(false);
  });
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && expanded) {
      setExpanded(false);
      pill.focus();
    }
  });
  links.forEach((link) => link.addEventListener('click', () => {
    hoverSuppressed = true;
    setExpanded(false);
  }));
  window.addEventListener('scroll', () => {
    if (!scrollFrame) scrollFrame = window.requestAnimationFrame(trackScroll);
  }, { passive: true });
  window.addEventListener('resize', layout, { passive: true });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(layout);

  return {
    init() {
      layout();
      trackScroll();
      // Enable the spring transition only after the first measurement, so the page doesn't load with a jump.
      window.requestAnimationFrame(() => root.classList.add('is-ready'));
    },
    layout,
    startActivity(owner, text) {
      showActivity(owner, text);
      live.textContent = text;
    },
    updateActivity(owner, text) {
      if (owner !== activityOwner) return;
      activityText.textContent = text;
      layout();
    },
    endActivity(owner, text, state = 'done', hold = 2800) {
      if (owner !== activityOwner) return;
      activityText.textContent = text;
      root.classList.add(state === 'error' ? 'is-error' : 'is-done');
      live.textContent = text;
      layout();
      activityTimer = window.setTimeout(() => clearActivity(owner), hold);
    },
    clearActivity
  };
})();

function readRules() {
  return [...rulesList.querySelectorAll('.rule-row')].map((row) => ({
    condition: row.querySelector('[data-field="condition"]').value,
    action: row.querySelector('[data-field="action"]').value
  }));
}

function makeSelect(options, value, field) {
  const select = document.createElement('select');
  select.className = 'rule-select';
  select.dataset.field = field;
  select.setAttribute('aria-label', field === 'condition' ? 'When condition' : 'Then action');
  options.forEach((option) => {
    const item = document.createElement('option');
    item.value = option;
    item.textContent = option;
    item.selected = option === value;
    select.append(item);
  });
  select.addEventListener('change', markDirty);
  return select;
}

function renderRules(rules) {
  rulesList.replaceChildren();
  rules.forEach((rule, index) => {
    const row = document.createElement('div');
    row.className = 'rule-row';
    const priority = document.createElement('span');
    priority.className = 'rule-priority';
    priority.textContent = String(index + 1).padStart(2, '0');
    const arrow = document.createElement('span');
    arrow.className = 'rule-arrow';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '→';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'remove-rule';
    remove.setAttribute('aria-label', `Remove rule ${index + 1}`);
    remove.textContent = '×';
    remove.addEventListener('click', () => {
      row.remove();
      refreshPriorities();
      markDirty();
    });
    row.append(priority, makeSelect(conditions, rule.condition, 'condition'), arrow, makeSelect(actions, rule.action, 'action'), remove);
    rulesList.append(row);
  });
}

function refreshPriorities() {
  [...rulesList.querySelectorAll('.rule-row')].forEach((row, index) => {
    row.querySelector('.rule-priority').textContent = String(index + 1).padStart(2, '0');
    row.querySelector('.remove-rule').setAttribute('aria-label', `Remove rule ${index + 1}`);
  });
}

function markDirty() {
  dirty = true;
  document.getElementById('change-state').textContent = 'YES';
  resetSimulation();
}

function loadExperiments() {
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey) || '[]');
    return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item.score === 'number' && typeof item.id === 'string') : [];
  } catch (error) {
    console.error('Unable to read saved experiments.', error);
    return [];
  }
}

function persistExperiments(experiments) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(experiments.slice(0, 30)));
  } catch (error) {
    showToast('Could not save this experiment in browser storage.');
    console.error('Unable to save experiments.', error);
  }
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove('visible'), 2600);
}

function initializeAmbientEffects() {
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canvas = document.getElementById('particle-canvas');
  if (reduceMotion || !canvas) return;

  const context = canvas.getContext('2d', { alpha: true });
  if (!context) {
    console.warn('Canvas 2D is unavailable; ambient particle motion is disabled.');
    return;
  }

  const cursorGlow = document.getElementById('cursor-glow');
  const hero = document.querySelector('.hero');
  const hasFinePointer = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const pointer = { x: -1000, y: -1000 };
  const particlePalettes = {
    dark: {
      cyan: '90, 227, 210',
      violet: '156, 139, 255',
      cyanDot: 'rgba(90, 227, 210, 0.5)',
      violetDot: 'rgba(156, 139, 255, 0.44)',
      lineOpacity: 0.15
    },
    light: {
      cyan: '8, 126, 131',
      violet: '104, 86, 186',
      cyanDot: 'rgba(8, 126, 131, 0.72)',
      violetDot: 'rgba(104, 86, 186, 0.68)',
      lineOpacity: 0.23
    }
  };
  let viewportWidth = 0;
  let viewportHeight = 0;
  let columns = 0;
  let rows = 0;
  let particles = [];
  let frame = 0;
  let running = false;
  let pixelRatio = 1;

  function resizeCanvas() {
    viewportWidth = window.innerWidth;
    viewportHeight = window.innerHeight;
    pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(viewportWidth * pixelRatio);
    canvas.height = Math.round(viewportHeight * pixelRatio);
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

    columns = Math.max(2, Math.ceil(viewportWidth / 118) + 1);
    rows = Math.max(2, Math.ceil(viewportHeight / 118) + 1);
    const gapX = viewportWidth / (columns - 1);
    const gapY = viewportHeight / (rows - 1);
    particles = [];

    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const edgeColumn = column === 0 || column === columns - 1;
        const edgeRow = row === 0 || row === rows - 1;
        const baseX = column * gapX + (edgeColumn ? 0 : (Math.random() - 0.5) * gapX * 0.16);
        const baseY = row * gapY + (edgeRow ? 0 : (Math.random() - 0.5) * gapY * 0.16);
        particles.push({
          baseX,
          baseY,
          x: baseX,
          y: baseY,
          phase: Math.random() * Math.PI * 2,
          radius: 1 + Math.random() * 0.7,
          row,
          column
        });
      }
    }
  }

  function connect(first, second, maxDistance, palette) {
    const distance = Math.hypot(first.x - second.x, first.y - second.y);
    if (distance >= maxDistance) return;
    const opacity = (1 - distance / maxDistance) * palette.lineOpacity;
    const violet = (first.row + first.column) % 4 === 0;
    context.beginPath();
    context.moveTo(first.x, first.y);
    context.lineTo(second.x, second.y);
    context.strokeStyle = `rgba(${violet ? palette.violet : palette.cyan}, ${opacity})`;
    context.lineWidth = 0.7;
    context.stroke();
  }

  function draw(timestamp) {
    if (!running) return;
    context.clearRect(0, 0, viewportWidth, viewportHeight);
    const palette = particlePalettes[document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'];
    const radius = 128;
    const time = timestamp * 0.00035;

    particles.forEach((particle) => {
      const phase = time + particle.phase;
      let targetX = particle.baseX + Math.sin(phase) * 2.2;
      let targetY = particle.baseY + Math.cos(phase * 0.8) * 2.2;
      const dx = targetX - pointer.x;
      const dy = targetY - pointer.y;
      const distance = Math.hypot(dx, dy);
      if (distance < radius && distance > 0) {
        const push = (radius - distance) * 0.48;
        targetX += (dx / distance) * push;
        targetY += (dy / distance) * push;
      }
      particle.x += (targetX - particle.x) * 0.07;
      particle.y += (targetY - particle.y) * 0.07;
    });

    const maxDistance = Math.max(viewportWidth / (columns - 1), viewportHeight / (rows - 1)) * 1.75;
    particles.forEach((particle) => {
      const { row, column } = particle;
      const index = row * columns + column;
      if (column + 1 < columns) connect(particle, particles[index + 1], maxDistance, palette);
      if (row + 1 < rows) {
        connect(particle, particles[index + columns], maxDistance, palette);
        if (column + 1 < columns) connect(particle, particles[index + columns + 1], maxDistance, palette);
        if (column > 0) connect(particle, particles[index + columns - 1], maxDistance, palette);
      }
      context.beginPath();
      context.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2);
      context.fillStyle = (row + column) % 5 === 0 ? palette.violetDot : palette.cyanDot;
      context.fill();
    });

    frame = window.requestAnimationFrame(draw);
  }

  function startAnimation() {
    if (running) return;
    running = true;
    frame = window.requestAnimationFrame(draw);
  }

  function stopAnimation() {
    running = false;
    window.cancelAnimationFrame(frame);
  }

  function resetPointer() {
    pointer.x = -1000;
    pointer.y = -1000;
    document.body.classList.remove('cursor-active', 'cursor-hovering', 'cursor-pressed');
  }

  resizeCanvas();
  window.addEventListener('resize', resizeCanvas, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopAnimation();
    else startAnimation();
  });
  startAnimation();

  if (!hasFinePointer) return;

  if (cursorGlow) document.body.classList.add('cursor-ready');
  window.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch') return;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    if (cursorGlow) {
      cursorGlow.style.transform = `translate3d(${pointer.x}px, ${pointer.y}px, 0) translate(-50%, -50%)`;
      document.body.classList.add('cursor-active');
    }
  }, { passive: true });
  window.addEventListener('blur', resetPointer);
  document.addEventListener('pointerout', (event) => {
    if (!event.relatedTarget) resetPointer();
  });
  document.addEventListener('pointerover', (event) => {
    if (event.pointerType === 'touch' || !(event.target instanceof Element)) return;
    if (event.target.closest('a, button, input, select, [role="button"]')) {
      document.body.classList.add('cursor-hovering');
    }
  }, true);
  document.addEventListener('pointerout', (event) => {
    if (!(event.target instanceof Element)) return;
    const leavingControl = event.target.closest('a, button, input, select, [role="button"]');
    const enteringControl = event.relatedTarget instanceof Element
      ? event.relatedTarget.closest('a, button, input, select, [role="button"]')
      : null;
    if (leavingControl && !enteringControl) document.body.classList.remove('cursor-hovering');
  }, true);
  document.addEventListener('pointerdown', () => document.body.classList.add('cursor-pressed'), { passive: true });
  document.addEventListener('pointerup', () => document.body.classList.remove('cursor-pressed'), { passive: true });
  document.addEventListener('pointercancel', resetPointer, { passive: true });

  if (hero) {
    hero.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'touch') return;
      const bounds = hero.getBoundingClientRect();
      hero.style.setProperty('--hero-glow-x', `${event.clientX - bounds.left}px`);
      hero.style.setProperty('--hero-glow-y', `${event.clientY - bounds.top}px`);
    }, { passive: true });
    hero.addEventListener('pointerleave', () => {
      hero.style.removeProperty('--hero-glow-x');
      hero.style.removeProperty('--hero-glow-y');
    });
  }
}

function initializeMotion() {
  const reduceMotion = prefersReducedMotion();
  if (!reduceMotion && 'IntersectionObserver' in window) {
    // Headings, panels and cards fade and slide up as they enter the viewport; siblings stagger.
    const selector = '.section-heading, .arena-intro, .about-copy, .panel, .challenge-card, .result-strip, .footer';
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const target = entry.target;
        observer.unobserve(target);
        target.classList.add('reveal-in');
        const delay = parseFloat(target.style.getPropertyValue('--reveal-delay')) || 0;
        // Drop the reveal classes afterwards so each element gets its own hover transitions back.
        window.setTimeout(() => target.classList.remove('reveal-pending', 'reveal-in'), 900 + delay * 1000);
      });
    }, { threshold: 0.1, rootMargin: '0px 0px -40px 0px' });
    document.querySelectorAll(selector).forEach((target) => {
      const siblings = [...target.parentElement.children].filter((child) => child.matches(selector));
      target.style.setProperty('--reveal-delay', `${Math.min(siblings.indexOf(target), 5) * 0.09}s`);
      target.classList.add('reveal-pending');
      observer.observe(target);
    });
  }

  if (reduceMotion) return;
  document.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const target = event.target.closest('button:not(:disabled), a[href^="#"]');
    if (!target) return;
    target.classList.remove('click-motion');
    void target.offsetWidth;
    target.classList.add('click-motion');
    window.setTimeout(() => target.classList.remove('click-motion'), 280);
  }, true);
}

function evaluateGate(type, a, b) {
  switch (type) {
    case 'AND': return a && b;
    case 'OR': return a || b;
    case 'XOR': return a !== b;
    case 'NAND': return !(a && b);
    case 'NOT': return !a;
    default: throw new Error(`Unknown logic gate: ${type}`);
  }
}

function renderGateSandbox({ pulse = true } = {}) {
  const type = gateType.value;
  const output = evaluateGate(type, gateInputs.a, gateInputs.b);
  const inputA = document.getElementById('gate-input-a');
  const inputB = document.getElementById('gate-input-b');
  const core = document.getElementById('gate-core');
  const inputLive = gateInputs.a || (type !== 'NOT' && gateInputs.b);
  document.getElementById('gate-wire-in').classList.toggle('is-live', inputLive);
  document.getElementById('gate-wire-out').classList.toggle('is-live', output);
  if (pulse && !prefersReducedMotion()) {
    // Restart the signal pulse travelling from the inputs, through the chip, to the output.
    core.classList.remove('is-pulsing');
    void core.offsetWidth;
    core.classList.add('is-pulsing');
    window.clearTimeout(core.pulseTimer);
    core.pulseTimer = window.setTimeout(() => core.classList.remove('is-pulsing'), 900);
  }
  resetGateCheck();

  [[inputA, gateInputs.a, 'a'], [inputB, gateInputs.b, 'b']].forEach(([button, value, input]) => {
    button.classList.toggle('is-high', value);
    button.setAttribute('aria-pressed', String(value));
    button.setAttribute('aria-label', `Input ${input.toUpperCase()} is ${value ? 'high' : 'low'}; toggle`);
    document.getElementById(`gate-input-${input}-value`).textContent = value ? 'HIGH' : 'LOW';
  });
  inputB.disabled = type === 'NOT';
  document.getElementById('gate-chip-label').textContent = type;
  document.getElementById('gate-output-value').textContent = output ? 'HIGH' : 'LOW';
  document.getElementById('gate-output-state').classList.toggle('is-high', output);
  document.getElementById('gate-b-heading').textContent = type === 'NOT' ? '—' : 'B';

  const truthRows = document.getElementById('gate-truth-rows');
  truthRows.replaceChildren();
  const combinations = type === 'NOT'
    ? [[false, null], [true, null]]
    : [[false, false], [false, true], [true, false], [true, true]];
  combinations.forEach(([a, b]) => {
    const row = document.createElement('div');
    const result = evaluateGate(type, a, b === null ? false : b);
    row.className = 'gate-truth-row';
    row.classList.toggle('is-current', a === gateInputs.a && (b === null || b === gateInputs.b));
    [a ? '1' : '0', b === null ? '—' : b ? '1' : '0', result ? '1' : '0'].forEach((value) => {
      const cell = document.createElement('span');
      cell.textContent = value;
      row.append(cell);
    });
    truthRows.append(row);
  });
}

const gateCheck = {
  button: document.getElementById('tapeout-check'),
  label: document.getElementById('tapeout-check-label'),
  box: document.getElementById('tapeout-check-result'),
  title: document.getElementById('tapeout-check-title'),
  detail: document.getElementById('tapeout-check-detail'),
  token: 0,
  state: 'idle'
};
document.getElementById('tapeout-check-link').href = explorerUrl(TAPEOUT.processor);

function setGateCheckState(state, title, detail) {
  gateCheck.state = state;
  gateCheck.box.dataset.state = state;
  gateCheck.title.textContent = title;
  gateCheck.detail.textContent = detail;
  const loading = state === 'loading';
  gateCheck.button.disabled = loading;
  gateCheck.button.setAttribute('aria-busy', String(loading));
  gateCheck.label.textContent = loading ? 'Checking…' : state === 'idle' || state === 'stale' ? 'Check on TapeOut' : 'Check again';
}

// Any change to the gate or its inputs makes a previous on-chain answer out of date.
function resetGateCheck() {
  if (!gateCheck.button || gateCheck.state === 'idle' || gateCheck.state === 'stale') return;
  if (gateCheck.state === 'loading') island.clearActivity('gate');
  gateCheck.token += 1;
  setGateCheckState('stale', 'Inputs changed', 'Check again to compare the new signal with TapeOut.');
}

async function checkGateOnTapeout() {
  const type = gateType.value;
  const a = gateInputs.a;
  const b = type === 'NOT' ? false : gateInputs.b;
  const local = evaluateGate(type, a, b);
  const total = gateCallPlan[type];
  const token = ++gateCheck.token;
  const bit = (value) => (value ? '1' : '0');
  const inputs = type === 'NOT' ? `A=${bit(a)}` : `A=${bit(a)}, B=${bit(b)}`;
  setGateCheckState('loading', `Asking X Layer… 0/${total}`, `${type}(${inputs}): ${gatePlanText[type]}`);
  island.startActivity('gate', `TapeOut ${type} · 0/${total}`);
  try {
    const { value, calls } = await tapeoutGate(type, a, b, (n) => {
      if (token !== gateCheck.token) return;
      gateCheck.title.textContent = `Asking X Layer… ${n}/${total}`;
      island.updateActivity('gate', `TapeOut ${type} · ${n}/${total}`);
    });
    if (token !== gateCheck.token) return;
    const match = value === local;
    setGateCheckState(
      match ? 'match' : 'mismatch',
      `Local: ${bit(local)} · TapeOut: ${bit(value)} ${match ? '✓ match' : '✗ mismatch'}`,
      `${type}(${inputs}): ${gatePlanText[type]}${type === 'NAND' || type === 'XOR' ? ` (${calls} call)` : ''} on X Layer mainnet.`
    );
    island.endActivity('gate', match ? 'Verified on X Layer ✓' : 'Mismatch on X Layer', match ? 'done' : 'error');
  } catch (error) {
    if (token !== gateCheck.token) return;
    setGateCheckState('error', 'Couldn’t reach X Layer', friendlyTapeoutError(error));
    island.endActivity('gate', 'X Layer unreachable', 'error');
  }
}
gateCheck.button.addEventListener('click', checkGateOnTapeout);

function applyTheme(theme) {
  const isLight = theme === 'light';
  document.documentElement.dataset.theme = isLight ? 'light' : 'dark';
  document.querySelector('meta[name="theme-color"]').content = isLight ? '#f3f6f7' : '#080d16';
  themeToggle.setAttribute('aria-pressed', String(isLight));
  themeToggle.setAttribute('aria-label', `Switch to ${isLight ? 'dark' : 'light'} mode`);
  themeToggle.querySelector('.theme-toggle-icon').textContent = isLight ? '◐' : '☼';
  themeToggle.querySelector('.theme-toggle-label').textContent = isLight ? 'DARK' : 'LIGHT';
}

function loadTheme() {
  let theme = 'dark';
  try {
    const savedTheme = localStorage.getItem(themeStorageKey);
    if (savedTheme === 'light' || savedTheme === 'dark') theme = savedTheme;
  } catch (error) {
    console.error('Unable to read the saved theme preference.', error);
  }
  applyTheme(theme);
}

themeToggle.addEventListener('click', () => {
  const nextTheme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  applyTheme(nextTheme);
  try {
    localStorage.setItem(themeStorageKey, nextTheme);
  } catch (error) {
    showToast('Theme changed for this session, but could not be saved.');
    console.error('Unable to save the theme preference.', error);
  }
});

document.getElementById('gate-input-a').addEventListener('click', () => {
  gateInputs.a = !gateInputs.a;
  renderGateSandbox();
});
document.getElementById('gate-input-b').addEventListener('click', () => {
  gateInputs.b = !gateInputs.b;
  renderGateSandbox();
});
gateType.addEventListener('change', renderGateSandbox);

function wait(ms, token) {
  return new Promise((resolve) => {
    window.setTimeout(() => resolve(token === runToken), ms);
  });
}

function setRunStatus(status) {
  const statusEl = document.getElementById('run-status');
  const labels = { running: 'RUNNING', complete: 'COMPLETE', failed: 'FAILED', standby: 'STANDBY' };
  statusEl.innerHTML = status === 'running'
    ? '<i class="status-dot"></i> RUNNING'
    : status === 'complete'
      ? '<i class="status-dot"></i> COMPLETE'
      : status === 'failed'
        ? '<i class="status-dot" style="background:#ef8c79;box-shadow:none"></i> FAILED'
        : '<i class="status-dot"></i> STANDBY';
  statusEl.setAttribute('aria-label', labels[status]);
}

function setProgress(percent) {
  document.getElementById('progress-value').textContent = `${percent}%`;
  document.getElementById('progress-bar').style.width = `${percent}%`;
}

const ROBOT_START = [160, 358];
const TRAIL_LENGTH = 14;
const robot = {
  el: document.getElementById('robot-marker'),
  trailPath: document.getElementById('robot-trail-path'),
  trailDots: document.getElementById('robot-trail-dots'),
  x: ROBOT_START[0],
  y: ROBOT_START[1],
  route: [ROBOT_START],
  comet: [],
  frame: 0,
  decayFrame: 0,
  settle: null
};
for (let index = 0; index < TRAIL_LENGTH; index += 1) {
  const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  dot.setAttribute('r', '0');
  robot.trailDots.append(dot);
}

function placeRobot(x, y) {
  robot.x = x;
  robot.y = y;
  robot.el.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
}

function renderTrail() {
  const points = [...robot.route, [robot.x, robot.y]];
  robot.trailPath.setAttribute('d', points.map(([x, y], index) => `${index ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(''));
  const dots = robot.trailDots.children;
  for (let index = 0; index < TRAIL_LENGTH; index += 1) {
    const sample = robot.comet[robot.comet.length - 1 - index];
    const dot = dots[index];
    if (!sample) {
      dot.setAttribute('r', '0');
      continue;
    }
    const fade = 1 - index / TRAIL_LENGTH;
    dot.setAttribute('cx', sample[0].toFixed(1));
    dot.setAttribute('cy', sample[1].toFixed(1));
    dot.setAttribute('r', (1.2 + fade * 5).toFixed(2));
    dot.setAttribute('opacity', (fade * 0.55).toFixed(2));
  }
}

function stopRobotMotion() {
  window.cancelAnimationFrame(robot.frame);
  window.cancelAnimationFrame(robot.decayFrame);
  if (robot.settle) robot.settle();
  robot.settle = null;
}

function resetRobot() {
  stopRobotMotion();
  robot.route = [ROBOT_START];
  robot.comet = [];
  placeRobot(...ROBOT_START);
  renderTrail();
}

function decayComet() {
  robot.comet.shift();
  renderTrail();
  if (robot.comet.length) robot.decayFrame = window.requestAnimationFrame(decayComet);
}

// Glides the robot to a checkpoint; resolves when it arrives (or when the run is reset).
function moveRobot(point) {
  stopRobotMotion();
  const [toX, toY] = point;
  const fromX = robot.x;
  const fromY = robot.y;
  const distance = Math.hypot(toX - fromX, toY - fromY);
  if (prefersReducedMotion() || distance < 1) {
    placeRobot(toX, toY);
    robot.route.push([toX, toY]);
    robot.comet = [];
    renderTrail();
    return Promise.resolve();
  }
  const duration = Math.max(240, Math.min(520, distance * 1.7));
  return new Promise((resolve) => {
    robot.settle = resolve;
    const start = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      placeRobot(fromX + (toX - fromX) * eased, fromY + (toY - fromY) * eased);
      robot.comet.push([robot.x, robot.y]);
      if (robot.comet.length > TRAIL_LENGTH) robot.comet.shift();
      if (t < 1) {
        renderTrail();
        robot.frame = window.requestAnimationFrame(step);
        return;
      }
      robot.route.push([toX, toY]);
      renderTrail();
      robot.settle = null;
      robot.decayFrame = window.requestAnimationFrame(decayComet);
      resolve();
    };
    robot.frame = window.requestAnimationFrame(step);
  });
}

function findAction(rules, condition) {
  return rules.find((rule) => rule.condition === condition)?.action || null;
}

function renderResult(result) {
  latestResult = result;
  document.getElementById('run-time').textContent = formatClock(result.duration);
  document.getElementById('result-title').textContent = result.complete ? 'Delivery complete' : 'Run stopped — controller needs a change';
  document.getElementById('result-message').textContent = result.complete
    ? `CV-07 completed ${result.mission} with ${result.accuracy}% controller accuracy.`
    : result.failureMessage;
  countUp(document.getElementById('result-completion'), result.complete ? 100 : 0, { suffix: '%' });
  countUp(document.getElementById('result-efficiency'), result.efficiency, { suffix: '%' });
  document.getElementById('result-duration').textContent = `${(result.duration / 1000).toFixed(1)}s`;
  countUp(document.getElementById('run-accuracy'), result.accuracy, { suffix: '%' });
  countUp(document.getElementById('run-score'), result.score, { pad: 3 });
  document.getElementById('save-result').disabled = false;
  document.getElementById('share-result').disabled = false;
}

function formatClock(milliseconds) {
  const totalSeconds = Math.floor(milliseconds / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

const resultIds = ['result-completion', 'result-efficiency', 'run-accuracy', 'run-score'];
const verify = {
  badge: document.getElementById('verify-badge'),
  text: document.getElementById('verify-badge-text'),
  retry: document.getElementById('verify-result'),
  token: 0
};

function makeResult(rules, fields) {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    mission: currentScenario.title,
    scenarioId: currentScenario.id,
    rules: rules.length,
    controller: rules,
    ...fields
  };
}

function setRunButtonIdle(label) {
  runInProgress = false;
  runButton.disabled = false;
  runButton.innerHTML = `<span class="play-icon">▶</span> ${label}`;
}

// Common ending for every finished run: show the result, then check its decisions on TapeOut.
function finishRun(result) {
  renderResult(result);
  if (result.complete) setChallengeComplete(currentScenario.id);
  setRunButtonIdle('Run again');
  verifyRunOnTapeout(result);
}

async function runSimulation() {
  if (runInProgress) return;
  runInProgress = true;
  runButton.disabled = true;
  runButton.innerHTML = '<span class="play-icon">◌</span> Running…';
  const thisToken = ++runToken;
  const rules = readRules();
  const start = performance.now();
  const routeEl = document.getElementById('route-active');
  const toastText = document.getElementById('map-toast-text');
  routeEl.setAttribute('d', currentScenario.route);
  routeEl.setAttribute('stroke', '#5ae3d2');
  resetRobot();
  setVerifyState('idle');
  resultIds.forEach((id) => cancelCount(document.getElementById(id)));
  setRunStatus('running');
  setProgress(5);
  document.getElementById('run-time').textContent = '00:01';
  document.getElementById('run-accuracy').textContent = '—';
  document.getElementById('run-score').textContent = '—';
  toastText.textContent = 'Controller started — reading sensors';
  document.getElementById('result-title').textContent = 'Simulation in progress';
  document.getElementById('result-message').textContent = 'Evaluating controller rules against deterministic sensor inputs.';
  document.getElementById('result-completion').textContent = '—';
  document.getElementById('result-efficiency').textContent = '—';
  document.getElementById('result-duration').textContent = '—';
  document.getElementById('save-result').disabled = true;
  document.getElementById('share-result').disabled = true;

  const points = currentScenario.points;
  const checkpoints = points.length - 1;
  const totalSteps = currentScenario.events.length + points.length;
  // Each decision is "sensor fired AND the controller had the right rule". These are
  // the bits that get re-checked on TapeOut after the run.
  const decisions = [];
  island.startActivity('run', `Running… 0/${checkpoints}`);
  const advance = async (index) => {
    await moveRobot(points[index]);
    island.updateActivity('run', `Running… ${index}/${checkpoints}`);
    return thisToken === runToken;
  };

  let step = 0;
  for (const event of currentScenario.events) {
    if (!(await wait(420, thisToken))) return finishCancelled();
    setProgress(Math.round((step + 1) / totalSteps * 100));
    step += 1;
    if (!(await advance(Math.min(step, checkpoints)))) return finishCancelled();
    toastText.textContent = `Sensor input: ${event.condition.toLowerCase()}`;
    const response = findAction(rules, event.condition);
    const handled = response === event.action;
    decisions.push({ label: `${event.condition} AND rule “${event.action}”`, a: true, b: handled });
    if (!handled) {
      if (!(await wait(400, thisToken))) return finishCancelled();
      setProgress(100);
      setRunStatus('failed');
      toastText.textContent = response
        ? `Unexpected response: ${response.toLowerCase()}`
        : `No rule matched: ${event.condition.toLowerCase()}`;
      routeEl.setAttribute('stroke', '#f18b76');
      return finishRun(makeResult(rules, {
        complete: false,
        accuracy: response ? 28 : 0,
        score: 0,
        efficiency: 0,
        duration: Math.round(performance.now() - start),
        decisions,
        failureMessage: response
          ? `“${response}” did not handle ${event.condition.toLowerCase()}. Match the rule's output to the required response.`
          : `No rule handles ${event.condition.toLowerCase()}. Add a matching rule and replay.`
      }));
    }
    toastText.textContent = `${event.condition} → ${response}`;
    if (!(await wait(320, thisToken))) return finishCancelled();
  }

  for (let index = step + 1; index < points.length; index += 1) {
    if (!(await advance(index))) return finishCancelled();
    setProgress(Math.min(96, Math.round((index + currentScenario.events.length) / totalSteps * 100)));
    document.getElementById('run-time').textContent = formatClock(performance.now() - start);
    toastText.textContent = index === points.length - 1 ? 'Destination reached — checking delivery rule' : 'Route clear — proceeding to next checkpoint';
  }

  const delivered = findAction(rules, 'Destination reached') === 'Deliver package';
  decisions.push({ label: 'Destination reached AND rule “Deliver package”', a: true, b: delivered });
  setProgress(100);
  if (!delivered) {
    setRunStatus('failed');
    toastText.textContent = 'Destination reached — no delivery rule matched';
    return finishRun(makeResult(rules, {
      complete: false,
      accuracy: 80,
      score: 0,
      efficiency: 75,
      duration: Math.round(performance.now() - start),
      decisions,
      failureMessage: 'The robot reached the destination, but no “Destination reached → Deliver package” rule completed the task.'
    }));
  }
  setRunStatus('complete');
  toastText.textContent = 'Parcel delivered — experiment complete';
  const efficiency = Math.max(50, Math.min(100, 100 - (rules.length - 2) * 8));
  const accuracy = Math.max(70, 100 - currentScenario.events.length * 3);
  finishRun(makeResult(rules, {
    complete: true,
    accuracy,
    score: Math.max(0, Math.round(accuracy * .7 + efficiency * .3)),
    efficiency,
    duration: Math.round(performance.now() - start),
    decisions
  }));
}

function finishCancelled() {
  island.clearActivity('run');
  setRunButtonIdle('Run experiment');
}

function setVerifyState(state, text = '') {
  verify.badge.hidden = state === 'idle';
  verify.badge.dataset.state = state;
  verify.text.textContent = text;
  verify.retry.hidden = state !== 'error';
  if (state === 'idle') verify.badge.removeAttribute('title');
}

// Re-runs each decision bit of the finished experiment through the live NAND circuit
// (AND = NOT(NAND(a, b)), so two eval() calls per decision) and compares with the local engine.
async function verifyRunOnTapeout(result) {
  const decisions = result && result.decisions;
  if (!decisions || !decisions.length) return;
  const token = ++verify.token;
  verify.result = result;
  const total = decisions.length * gateCallPlan.AND;
  let done = 0;
  setVerifyState('loading', `Verifying on X Layer… 0/${total}`);
  island.startActivity('verify', `Verifying on X Layer… 0/${total}`);
  try {
    let allMatch = true;
    for (const decision of decisions) {
      const { value, calls } = await tapeoutGate('AND', decision.a, decision.b, (n) => {
        if (token !== verify.token) return;
        verify.text.textContent = `Verifying on X Layer… ${done + n}/${total}`;
        island.updateActivity('verify', `Verifying on X Layer… ${done + n}/${total}`);
      });
      if (token !== verify.token) return;
      done += calls;
      decision.tapeout = value;
      decision.match = value === (decision.a && decision.b);
      if (!decision.match) allMatch = false;
    }
    result.tapeout = {
      verified: allMatch,
      calls: done,
      checkedAt: new Date().toISOString(),
      contract: TAPEOUT.processor,
      circuit: TAPEOUT.circuits.NAND
    };
    setVerifyState(allMatch ? 'verified' : 'mismatch', allMatch
      ? `Verified on X Layer ✓ · ${decisions.length} decisions, ${done} NAND calls matched`
      : 'TapeOut disagreed with the local run');
    verify.badge.title = decisions.map((d) => `${d.label}: local ${d.a && d.b ? 1 : 0}, TapeOut ${d.tapeout ? 1 : 0}`).join('\n');
    island.endActivity('verify', allMatch ? 'Verified on X Layer ✓' : 'Mismatch on X Layer', allMatch ? 'done' : 'error');
    updateSavedExperiment(result);
  } catch (error) {
    if (token !== verify.token) return;
    setVerifyState('error', 'Couldn’t reach X Layer. Local result still stands.');
    showToast(friendlyTapeoutError(error));
    island.endActivity('verify', 'X Layer unreachable', 'error');
  }
}

function updateSavedExperiment(result) {
  const experiments = loadExperiments();
  const saved = experiments.find((item) => item.id === result.id);
  if (!saved) return;
  saved.tapeout = result.tapeout;
  persistExperiments(experiments);
  renderExperiments();
}

function resetSimulation() {
  if (runInProgress) {
    runToken += 1;
    setRunButtonIdle('Run experiment');
  }
  verify.token += 1;
  setVerifyState('idle');
  island.clearActivity('run');
  island.clearActivity('verify');
  resetRobot();
  resultIds.forEach((id) => cancelCount(document.getElementById(id)));
  document.getElementById('route-active').setAttribute('d', currentScenario.route);
  document.getElementById('route-active').setAttribute('stroke', '#5ae3d2');
  document.getElementById('map-toast-text').textContent = 'Robot waiting at Echo Depot';
  document.getElementById('run-time').textContent = '00:00';
  document.getElementById('run-accuracy').textContent = '—';
  document.getElementById('run-score').textContent = '—';
  document.getElementById('result-title').textContent = 'Ready for your next run';
  document.getElementById('result-message').textContent = 'Configure your rules, then run the delivery simulation.';
  document.getElementById('result-completion').textContent = '—';
  document.getElementById('result-efficiency').textContent = '—';
  document.getElementById('result-duration').textContent = '—';
  document.getElementById('save-result').disabled = true;
  document.getElementById('share-result').disabled = true;
  latestResult = null;
  setProgress(0);
  setRunStatus('standby');
}

function chooseScenario(id) {
  const selected = scenarios[id];
  if (!selected) return;
  if (runInProgress) resetSimulation();
  currentScenario = selected;
  document.querySelectorAll('.challenge-card').forEach((card) => card.classList.toggle('selected', card.dataset.challenge === id));
  document.getElementById('mission-index').innerHTML = `${selected.index} <span>/ 03</span>`;
  document.getElementById('mission-difficulty').textContent = selected.difficulty;
  document.getElementById('mission-title').textContent = selected.title;
  document.getElementById('mission-description').textContent = selected.description;
  document.getElementById('mission-target').textContent = selected.target;
  resetSimulation();
  document.getElementById('route-active').setAttribute('d', selected.route);
  document.getElementById('obstacle-marker').style.opacity = id === 'signal' ? '.25' : '1';
  document.querySelector('.signal-red').style.fill = id === 'signal' ? '#fa786f' : '#8a5750';
  document.querySelector('.signal-green').style.fill = id === 'signal' ? '#526f6b' : '#608e72';
  document.getElementById('change-state').textContent = dirty ? 'YES' : 'NO';
}

function renderExperiments() {
  const experiments = loadExperiments();
  const list = document.getElementById('experiment-list');
  const compareButton = document.getElementById('compare-button');
  compareButton.disabled = experiments.length < 2;
  document.getElementById('arena-runs').textContent = String(experiments.filter((item) => item.complete).length).padStart(2, '0');
  const best = experiments.filter((item) => item.complete).sort((a, b) => b.score - a.score)[0];
  experiments.filter((item) => item.complete).forEach((item) => setChallengeComplete(item.scenarioId));
  const arenaBest = document.getElementById('arena-best');
  if (best) countUp(arenaBest, best.score, { pad: 3 });
  else arenaBest.textContent = '—';
  document.getElementById('arena-best-mission').textContent = best ? best.mission.toUpperCase() : 'NO COMPLETED RUNS';
  if (!experiments.length) {
    list.innerHTML = '<div class="empty-experiments"><span class="empty-experiment-icon">↳</span><span><b>No experiments yet.</b> Run a simulation and your reproducible results will appear here.</span></div>';
    return;
  }
  list.replaceChildren();
  experiments.slice(0, 8).forEach((experiment, index) => {
    const row = document.createElement('div');
    row.className = 'experiment-row';
    const name = document.createElement('span');
    name.className = 'experiment-name';
    const number = document.createElement('span');
    number.className = 'experiment-index';
    number.textContent = `EXP-${String(experiments.length - index).padStart(3, '0')}`;
    const title = document.createElement('span');
    title.textContent = experiment.mission;
    name.append(number, title);
    const controller = document.createElement('span');
    controller.textContent = `${experiment.rules} RULES`;
    const outcome = document.createElement('span');
    outcome.className = `experiment-outcome ${experiment.complete ? 'success' : 'failed'}`;
    outcome.textContent = experiment.complete ? 'DELIVERED' : 'INCOMPLETE';
    if (experiment.tapeout && experiment.tapeout.verified) {
      const chain = document.createElement('span');
      chain.className = 'experiment-chain';
      chain.textContent = 'X LAYER ✓';
      chain.title = `Decisions checked with ${experiment.tapeout.calls} NAND eval() calls on TapeOut`;
      outcome.append(chain);
    }
    const score = document.createElement('span');
    score.className = 'experiment-score';
    score.textContent = String(experiment.score).padStart(3, '0');
    const date = document.createElement('span');
    date.textContent = new Date(experiment.savedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const action = document.createElement('span');
    const replay = document.createElement('button');
    replay.type = 'button';
    replay.className = 'experiment-replay';
    replay.textContent = 'Replay';
    replay.setAttribute('aria-label', `Replay ${experiment.mission}`);
    replay.addEventListener('click', () => replayExperiment(experiment));
    action.append(replay);
    row.append(name, controller, outcome, score, date, action);
    list.append(row);
  });
}

function saveLatestResult() {
  if (!latestResult) return;
  const experiments = loadExperiments();
  const record = { ...latestResult, savedAt: new Date().toISOString() };
  experiments.unshift(record);
  persistExperiments(experiments);
  latestResult = null;
  document.getElementById('save-result').disabled = true;
  document.getElementById('share-result').disabled = true;
  renderExperiments();
  showToast('Experiment saved to this device.');
}

function setChallengeComplete(id) {
  const status = document.querySelector(`[data-challenge-status="${id}"]`);
  if (!status) return;
  status.textContent = 'COMPLETED';
  status.classList.add('is-complete');
}

function resetController() {
  renderRules(initialRules);
  dirty = false;
  document.getElementById('change-state').textContent = 'NO';
  resetSimulation();
  showToast('Starter controller rules restored.');
}

async function replayExperiment(experiment) {
  const scenario = scenarios[experiment.scenarioId];
  if (!scenario || !Array.isArray(experiment.controller) ||
      !experiment.controller.every((rule) => rule && conditions.includes(rule.condition) && actions.includes(rule.action))) {
    showToast('This saved experiment has an invalid or incomplete replay configuration.');
    return;
  }
  chooseScenario(scenario.id);
  renderRules(experiment.controller);
  dirty = JSON.stringify(experiment.controller) !== JSON.stringify(initialRules);
  document.getElementById('change-state').textContent = dirty ? 'YES' : 'NO';
  document.getElementById('world').scrollIntoView({ behavior: 'smooth', block: 'start' });
  await runSimulation();
}

async function copyReport() {
  if (!latestResult) return;
  const controller = latestResult.controller.map((rule) => `IF ${rule.condition} THEN ${rule.action}`).join('\n');
  const report = [
    `CircuitVerse experiment: ${latestResult.mission}`,
    `Outcome: ${latestResult.complete ? 'Delivered' : 'Incomplete'}`,
    `Score: ${latestResult.score} · Accuracy: ${latestResult.accuracy}% · Efficiency: ${latestResult.efficiency}%`,
    `Runtime: ${(latestResult.duration / 1000).toFixed(1)}s`,
    'Controller:',
    controller,
    latestResult.tapeout && latestResult.tapeout.verified
      ? `Verified on X Layer: ${latestResult.decisions.length} decisions matched TapeOut NAND circuit ${TAPEOUT.circuits.NAND} at ${TAPEOUT.processor} (${latestResult.tapeout.calls} read-only eval() calls).`
      : 'Run locally; decisions not yet checked on TapeOut.',
    `Try it: https://circuitverse-playground.vercel.app`
  ].join('\n');
  try {
    if (!navigator.clipboard || !navigator.clipboard.writeText) {
      throw new Error('Clipboard access is not available in this browser context.');
    }
    await navigator.clipboard.writeText(report);
    showToast('Experiment report copied to clipboard.');
  } catch (error) {
    showToast('Could not access the clipboard. Try serving the site over HTTPS.');
    console.error('Unable to copy experiment report.', error);
  }
}

function compareExperiments() {
  const experiments = loadExperiments().slice(0, 2);
  if (experiments.length < 2) return;
  const [newest, previous] = experiments;
  const scoreDelta = newest.score - previous.score;
  const durationDelta = Math.round((newest.duration - previous.duration) / 100) / 10;
  const scoreText = scoreDelta === 0 ? 'score unchanged' : `${Math.abs(scoreDelta)} points ${scoreDelta > 0 ? 'higher' : 'lower'}`;
  const timeText = durationDelta === 0 ? 'same runtime' : `${Math.abs(durationDelta).toFixed(1)}s ${durationDelta > 0 ? 'slower' : 'faster'}`;
  const comparison = document.getElementById('comparison-panel');
  comparison.replaceChildren();
  const label = document.createElement('b');
  label.textContent = 'Latest vs. previous: ';
  comparison.append(label, document.createTextNode(`${scoreText}; ${timeText}. Newest run: ${newest.mission} (${newest.rules} rules), score ${newest.score}. Previous: ${previous.mission} (${previous.rules} rules), score ${previous.score}.`));
  comparison.hidden = false;
}

document.getElementById('add-rule').addEventListener('click', () => {
  const rule = { condition: currentScenario.ruleCondition, action: currentScenario.expected };
  const rules = readRules();
  rules.push(rule);
  renderRules(rules);
  markDirty();
});
runButton.addEventListener('click', runSimulation);
resetButton.addEventListener('click', resetSimulation);
document.getElementById('save-result').addEventListener('click', saveLatestResult);
document.getElementById('share-result').addEventListener('click', copyReport);
document.getElementById('reset-controller').addEventListener('click', resetController);
document.getElementById('compare-button').addEventListener('click', compareExperiments);
document.querySelectorAll('.challenge-card').forEach((card) => card.addEventListener('click', () => chooseScenario(card.dataset.challenge)));
document.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault();
    runSimulation();
  }
});

verify.retry.addEventListener('click', () => verifyRunOnTapeout(verify.result));

// "Real-world circuit on TapeOut" card + gate counts for the circuits we call.
// Reads circuitInfo() only when the About section comes into view.
function initializeTapeoutPanel() {
  const card = document.getElementById('realworld-card');
  const note = document.getElementById('realworld-note');
  const status = document.getElementById('tapeout-network-status');
  let loading = false;
  let loaded = false;

  function setNote(text, withRetry) {
    note.replaceChildren(document.createTextNode(text));
    if (!withRetry) return;
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'realworld-retry';
    retry.textContent = 'Try again';
    retry.addEventListener('click', load);
    note.append(' ', retry);
  }

  async function load() {
    if (loading || loaded) return;
    loading = true;
    card.classList.add('is-loading');
    setNote('Reading circuitInfo(1) from X Layer…');
    try {
      const info = await readCircuitInfo(TAPEOUT.moveCheck.address, TAPEOUT.moveCheck.id);
      card.querySelectorAll('[data-moves]').forEach((element) => {
        countUp(element, info[element.dataset.moves], { locale: true, duration: 1300 });
      });
      setNote('Read live from circuitInfo(1) on X Layer just now. We only read its size here; we don’t evaluate it.');
      status.classList.remove('is-busy');
      status.lastChild.textContent = ' LIVE';
      loaded = true;
      for (const [key, id] of [['nand', TAPEOUT.circuits.NAND], ['xor', TAPEOUT.circuits.XOR]]) {
        const gates = (await readCircuitInfo(TAPEOUT.processor, id)).gateCount;
        document.querySelector(`[data-circuit-gates="${key}"]`).textContent = `${gates} gates`;
      }
    } catch (error) {
      if (!loaded) {
        setNote(friendlyTapeoutError(error), true);
        status.classList.add('is-busy');
        status.lastChild.textContent = ' RPC BUSY';
      }
    } finally {
      loading = false;
      card.classList.remove('is-loading');
    }
  }

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      load();
    }, { rootMargin: '200px 0px' });
    observer.observe(card);
  } else {
    load();
  }
}

loadTheme();
island.init();
initializeAmbientEffects();
initializeMotion();
initializeTapeoutPanel();
renderRules(initialRules);
renderGateSandbox({ pulse: false });
renderExperiments();
// Warm up the ethers download once the page is idle, so the first TapeOut check feels instant.
(window.requestIdleCallback || ((fn) => window.setTimeout(fn, 2500)))(() => loadEthers().catch(() => {}));
