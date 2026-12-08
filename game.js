import {
  RULES,
  TYPES,
  createGame,
  act,
  step
} from './game-core.js?v=alaska-1';

/**
 * Browser-facing presentation and input layer for the pure gameplay module.
 * This file owns assets, audio, DOM controls, and Canvas rendering only.
 */

/**
 * Get a required element from the page by id.
 * @param {string} elementId DOM element id.
 * @returns {HTMLElement} The matching element.
 */
function getElement(elementId) {
  return document.getElementById(elementId);
}

const canvas = getElement('game');
const canvasContext = canvas.getContext('2d');
const images = {};
const pressedKeys = new Set();
const sounds = new Map();
const soundIndex = Array(TYPES.length).fill(0);

let gameState = createGame();
let assetsLoaded = false;
let muted = true;
let lastAnimationTimestamp = 0;
let animationClock = 0;
let lastStatus = '';
let lastHitCount = 0;

const imageNames = [
  'background',
  'boat',
  'instructions',
  'victory',
  'failure',
  'turtle-clean',
  'turtle-oiled',
  'turtle-heavily-oiled',
  ...TYPES.flatMap(cargoType =>
    cargoType.frames === 2
      ? [`${cargoType.id}-closed`, `${cargoType.id}-open`]
      : [cargoType.id])
];

/**
 * Load every raster asset before enabling the mission controls.
 * @returns {Promise<void>}
 */
async function loadAssets() {
  try {
    await Promise.all(imageNames.map(imageName => new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        images[imageName] = image;
        resolve();
      };
      image.onerror = () =>
        reject(new Error(`Could not load ${imageName}`));
      image.src =
        `assets/images/${imageName}.${imageName === 'background' ? 'jpg' : 'png'}`;
    })));
    assetsLoaded = true;
    getElement('start').disabled = false;
    getElement('start').textContent = 'Got it, let’s go!';
  } catch (error) {
    getElement('overlay').classList.remove('artwork');
    getElement('overlay').style.backgroundImage = 'none';
    getElement('message').textContent =
      `Asset loading failed: ${error.message}. Serve this folder with npm start.`;
    getElement('start').textContent = 'Assets unavailable';
  }
}

/** Stop and rewind all currently cached sound effects. */
function stopAudio() {
  for (const audio of sounds.values()) {
    audio.pause();
    audio.currentTime = 0;
  }
}

/**
 * Play one of the alternating sound clips for a cargo type.
 * @param {number} cargoTypeIndex Cargo type index.
 * @returns {void}
 */
function playCargoSound(cargoTypeIndex) {
  const cargoType = TYPES[cargoTypeIndex];
  if (muted || !cargoType.sounds) {
    return;
  }

  const soundName =
    `${cargoType.id}-${soundIndex[cargoTypeIndex]++ % cargoType.sounds}`;
  if (!sounds.has(soundName)) {
    sounds.set(
      soundName,
      new Audio(`assets/audio/${soundName}.mp3`)
    );
  }

  const audio = sounds.get(soundName);
  audio.currentTime = 0;
  audio.play().catch(() => {
    getElement('status').textContent =
      'Audio could not play. You can continue with sound off.';
  });
}

/**
 * Send a drop or skip command to the gameplay module and play its cargo sound.
 * @param {'drop'|'skip'} actionName Requested action.
 * @returns {void}
 */
function performAction(actionName) {
  const cargoTypeIndex = act(gameState, actionName);
  if (cargoTypeIndex !== null) {
    playCargoSound(cargoTypeIndex);
  }
}

/** Start a new mission and reset transient UI and input state. */
function restart() {
  stopAudio();
  pressedKeys.clear();
  gameState = createGame();
  gameState.status = 'playing';
  lastHitCount = 0;
  lastStatus = '';
  soundIndex.fill(0);
  getElement('status').textContent =
    'Watch the turtles: their movement reveals the current. Aim upstream.';
  canvas.focus({ preventScroll: true });
  synchronizeUi();
}

/** Toggle between playing and paused states. */
function pause() {
  if (gameState.status === 'playing') {
    gameState.status = 'paused';
    stopAudio();
    pressedKeys.clear();
  } else if (gameState.status === 'paused') {
    gameState.status = 'playing';
  }
  synchronizeUi();
}

getElement('start').onclick = () =>
  gameState.status === 'paused' ? pause() : restart();

getElement('restart').onclick = () => {
  if (assetsLoaded) {
    restart();
  }
};

getElement('pause').onclick = pause;
getElement('drop').onclick = () => performAction('drop');
getElement('skip').onclick = () => performAction('skip');

/*
 * Turn sound on/off, update label and aria-pressed, focus back to canvas.
 */
getElement('sound').onclick = () => {
  muted = !muted;
  getElement('sound').textContent = muted ? 'Sound off' : 'Sound on';
  getElement('sound').setAttribute('aria-pressed', String(!muted));
  if (muted) {
    stopAudio();
  }
  // Focus back to the canvas to keep keyboard controls active.
  canvas.focus({ preventScroll: true });
};

for (const [elementId, keyName] of [
  ['left', 'ArrowLeft'],
  ['right', 'ArrowRight']
]) {
  const button = getElement(elementId);
  button.onpointerdown = event => {
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    pressedKeys.add(keyName);
  };
  for (const eventName of [
    'pointerup',
    'pointercancel',
    'lostpointercapture'
  ]) {
    button.addEventListener(eventName, () => pressedKeys.delete(keyName));
  }
}

const controls = [
  'ArrowLeft',
  'ArrowRight',
  'ArrowDown',
  'ArrowUp',
  ' ',
  'a',
  'd',
  'p'
];

window.addEventListener('keydown', event => {
  const keyName =
    event.key.length === 1 ? event.key.toLowerCase() : event.key;

  // Keep Space/Enter native when a real button has keyboard focus.
  if (
    event.target instanceof HTMLButtonElement &&
    (keyName === ' ' || keyName === 'Enter')
  ) {
    return;
  }
  if (!controls.includes(keyName)) {
    return;
  }

  event.preventDefault();
  if (keyName === 'p') {
    if (!event.repeat) {
      pause();
    }
    return;
  }

  pressedKeys.add(keyName);
  if (!event.repeat && (keyName === 'ArrowDown' || keyName === ' ')) {
    performAction('drop');
  }
  if (!event.repeat && keyName === 'ArrowUp') {
    performAction('skip');
  }
});

window.addEventListener('keyup', event => {
  const keyName =
    event.key.length === 1 ? event.key.toLowerCase() : event.key;
  pressedKeys.delete(keyName);
});

window.addEventListener('blur', () => {
  pressedKeys.clear();
  if (gameState.status === 'playing') {
    pause();
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && gameState.status === 'playing') {
    pause();
  }
});

/**
 * Synchronize live HUD values and the start/pause overlay with gameplay state.
 * @returns {void}
 */
function synchronizeUi() {
  const elapsedSeconds = Math.ceil(gameState.time);
  getElement('time').textContent =
    `${Math.floor(elapsedSeconds / 60)}:${String(elapsedSeconds % 60).padStart(2, '0')}`;
  getElement('percent').textContent = `${gameState.blocked}%`;
  getElement('meter').value = gameState.blocked;
  getElement('hits').textContent = gameState.hits;
  getElement('pause').disabled =
    !['playing', 'paused'].includes(gameState.status);
  getElement('pause').textContent =
    gameState.status === 'paused' ? 'Resume' : 'Pause';
  getElement('drop').disabled =
    gameState.status !== 'playing' || gameState.cooldown > 0;
  getElement('skip').disabled =
    gameState.status !== 'playing' || gameState.cooldown > 0;

  if (gameState.hits > lastHitCount) {
    if (!muted) {
      if (!sounds.has('pop')) {
        sounds.set('pop', new Audio('assets/audio/pop.mp3'));
      }
      const popSound = sounds.get('pop');
      popSound.currentTime = 0;
      popSound.play().catch(() => {});
    }
    getElement('status').textContent =
      `On target! Pipe ${gameState.blocked}% blocked.`;
    lastHitCount = gameState.hits;
  }

  if (gameState.status === lastStatus) {
    return;
  }
  lastStatus = gameState.status;

  getElement('overlay').hidden = gameState.status === 'playing';
  getElement('overlay').classList.toggle(
    'artwork',
    gameState.status !== 'paused'
  );
  const screenName =
    gameState.status === 'ready'
      ? 'instructions'
      : gameState.status === 'won'
        ? 'victory'
        : 'failure';
  getElement('overlay').style.backgroundImage =
    gameState.status === 'paused'
      ? 'none'
      : `url(assets/images/${screenName}.png)`;

  if (gameState.status === 'ready') {
    return;
  }
  if (gameState.status === 'paused') {
    getElement('title').textContent = 'Mission paused';
    getElement('message').textContent =
      'Take a breather. Your cargo and timer are waiting.';
    getElement('start').textContent = 'Resume mission';
  }
  if (gameState.status === 'won' || gameState.status === 'lost') {
    stopAudio();
    pressedKeys.clear();
    getElement('title').textContent =
      gameState.status === 'won' ? 'Spill stopped!' : 'Time ran out.';
    getElement('message').textContent =
      gameState.status === 'won'
        ? `You saved the gulf and earned ${gameState.score.toLocaleString()} points.`
        : `You blocked ${gameState.blocked}% of the pipe. Watch the turtles and aim upstream of the current.`;
    getElement('start').textContent = 'Pull a BP and try again';
    getElement('status').textContent = getElement('message').textContent;
  }
}

/**
 * Draw centered or left/right-aligned text on the Canvas.
 * @param {string} textContent Text to render.
 * @param {number} x Horizontal position.
 * @param {number} y Baseline position.
 * @param {number} [size=14] Font size in pixels.
 * @param {string} [color='#e7f5f7'] Fill color.
 * @param {CanvasTextAlign} [align='center'] Text alignment.
 * @returns {void}
 */
function drawText(
  textContent,
  x,
  y,
  size = 14,
  color = '#e7f5f7',
  align = 'center'
) {
  canvasContext.fillStyle = color;
  canvasContext.font = `600 ${size}px system-ui`;
  canvasContext.textAlign = align;
  canvasContext.fillText(textContent, x, y);
}

/**
 * Draw a cargo sprite, including alternating frames for character cargo.
 * @param {number} cargoTypeIndex Cargo type index.
 * @param {number} centerX Canvas-space center x.
 * @param {number} centerY Canvas-space center y.
 * @param {number} [width=44] Rendered width.
 * @param {number} [age=0] Drop age used to animate character frames.
 * @returns {void}
 */
function drawSprite(
  cargoTypeIndex,
  centerX,
  centerY,
  width = 44,
  age = 0
) {
  const cargoType = TYPES[cargoTypeIndex];
  const frameName = cargoType.frames === 2
    ? `${cargoType.id}-${Math.floor(age * 7) % 2 ? 'open' : 'closed'}`
    : cargoType.id;
  const image = images[frameName];
  if (!image) {
    return;
  }

  const height = width * image.height / image.width;
  canvasContext.drawImage(
    image,
    centerX - width / 2,
    centerY - height / 2,
    width,
    height
  );
}

/** Render the complete scene from the current game state. */
function draw() {
  canvasContext.clearRect(0, 0, 640, 480);
  if (!assetsLoaded) {
    return;
  }
  canvasContext.drawImage(images.background, 0, 0, 640, 480);

  // Cover the baked-in queue and meter with readable, live versions.
  canvasContext.fillStyle = '#0c2a3d';
  canvasContext.fillRect(15, 16, 100, 305);
  canvasContext.fillRect(525, 16, 100, 305);
  drawText('NEXT CARGO', 65, 40, 11, '#9cdedb');

  gameState.queue.forEach((cargoTypeIndex, queueIndex) => {
    const queueY = 83 + queueIndex * 86;
    canvasContext.fillStyle = queueIndex === 0 ? '#326071' : '#173d50';
    canvasContext.fillRect(23, queueY - 27, 84, 76);
    drawSprite(cargoTypeIndex, 65, queueY, 30);
    drawText(TYPES[cargoTypeIndex].name, 65, queueY + 27, 10);
    drawText(
      `+${TYPES[cargoTypeIndex].block}%`,
      65,
      queueY + 41,
      10,
      '#83e6bf'
    );
  });

  drawText('PIPE', 575, 40, 11, '#9cdedb');
  drawText(`${gameState.blocked}%`, 575, 69, 24);
  canvasContext.fillStyle = '#071b2b';
  canvasContext.fillRect(558, 91, 34, 160);
  canvasContext.fillStyle = '#5de1bd';
  canvasContext.fillRect(
    558,
    251 - gameState.blocked * 1.6,
    34,
    gameState.blocked * 1.6
  );

  drawText('CURRENT', 575, 278, 10, '#9cdedb');
  drawText(
    `${gameState.current < 0 ? '←' : '→'} ${Math.abs(gameState.current).toFixed(1)}`,
    575,
    299,
    19
  );

  // Oil particles stop as blockage reaches 100%.
  if (gameState.blocked < 100) {
    for (let particleIndex = 0; particleIndex < 18; particleIndex++) {
      const phase = (animationClock * .16 + particleIndex / 18) % 1;
      const particleX =
        325 +
        Math.sin(particleIndex * 3 + phase * 8) * 11 +
        phase * gameState.current * 22;
      const particleY = 370 - phase * 215;

      canvasContext.fillStyle =
        `rgba(25,24,24,${(.6 * (1 - phase)) * (1 - gameState.blocked / 120)})`;
      canvasContext.beginPath();
      canvasContext.ellipse(
        particleX,
        particleY,
        3 + phase * 5,
        5 + phase * 5,
        0,
        0,
        Math.PI * 2
      );
      canvasContext.fill();
    }
  }

  // Original horizontal hit window; vertical target aligned to the pipe rim.
  canvasContext.strokeStyle = '#83efcf';
  canvasContext.lineWidth = 2;
  canvasContext.setLineDash([4, 4]);
  canvasContext.beginPath();
  canvasContext.ellipse(325, 370, 45, 7, 0, 0, Math.PI * 2);
  canvasContext.stroke();
  canvasContext.setLineDash([]);

  canvasContext.drawImage(
    images.boat,
    gameState.boatX - 59,
    65 + Math.sin(animationClock * 2) * 2,
    118,
    88
  );

  for (const turtleState of gameState.turtles) {
    const image =
      images[
        [
          'turtle-clean',
          'turtle-oiled',
          'turtle-heavily-oiled'
        ][Math.min(2, turtleState.state)]
      ];
    canvasContext.save();
    canvasContext.translate(turtleState.x, turtleState.y);
    canvasContext.scale(
      turtleState.facing,
      turtleState.state === 3 ? -1 : 1
    );
    canvasContext.drawImage(
      image,
      -37.5 * turtleState.scale,
      -28.5 * turtleState.scale,
      75 * turtleState.scale,
      57 * turtleState.scale
    );
    canvasContext.restore();
  }

  for (const drop of gameState.drops) {
    const scale = drop.imploding
      ? Math.max(.05, 1 - drop.imploding / .28)
      : 1;
    drawSprite(drop.type, drop.x, drop.y, 36 * scale, drop.age);
  }

  if (gameState.status === 'playing') {
    const ready =
      Math.max(0, 1 - gameState.cooldown / RULES.dropCooldown);
    canvasContext.fillStyle = '#112f43';
    canvasContext.fillRect(gameState.boatX - 26, 157, 52, 4);
    canvasContext.fillStyle = '#f3cb62';
    canvasContext.fillRect(gameState.boatX - 26, 157, 52 * ready, 4);
  }
}

/**
 * Run one animation-frame update, including input, physics, DOM sync and drawing.
 * @param {number} now Browser-provided timestamp in milliseconds.
 * @returns {void}
 */
function tick(now) {
  const elapsedSeconds =
    Math.min((now - lastAnimationTimestamp) / 1000 || 0, .05);
  lastAnimationTimestamp = now;
  if (gameState.status === 'playing') {
    animationClock += elapsedSeconds;
  }

  if (gameState.status === 'playing') {
    if (pressedKeys.has('ArrowUp')) {
      performAction('skip');
    } else if (
      pressedKeys.has('ArrowDown') ||
      pressedKeys.has(' ')
    ) {
      performAction('drop');
    }

    const movementDirection =
      Number(
        pressedKeys.has('ArrowRight') ||
        pressedKeys.has('d')
      ) -
      Number(
        pressedKeys.has('ArrowLeft') ||
        pressedKeys.has('a')
      );
    step(gameState, elapsedSeconds, movementDirection);
  }

  synchronizeUi();
  draw();
  requestAnimationFrame(tick);
}

loadAssets();
requestAnimationFrame(tick);
