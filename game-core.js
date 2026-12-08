/** Pure simulation ported from AlaskaDispatch_com_KillTheSpill.swf (25 FPS).
 * Coordinates omit the original 65px publisher banner. Modern input/pause are retained.
 */
export const RULES = Object.freeze({ duration: 99.9, boatSpeed: 125, minX: 70, maxX: 515, dropY: 165, hitY: 380, pipeLeft: 280, pipeRight: 370, dropCooldown: 1.24, skipCooldown: .44, currentInterval: .12 });

// Cargo arrays are index-aligned, so each index describes one complete cargo type.
const names = ['Jindal', 'Salazar', 'Young', 'Hayward', 'Obama', 'Palin', 'Brick', 'Trailer', 'GolfBall', 'Tire'];
const weights = [3, 5, 3, 6, 5, 4, 16, 16, 22, 22];
const blocks = [4, 3, 5, 4, 4, 4, 5, 6, 3, 4];
const speeds = [2.5, 1.5, 2.2, 2, 2, 5, 7, 3, 6, 4];
const drifts = [.6, .8, 1.2, .9, 1, 1.5, .5, 2, 1, 1.5];
const soundCounts = [1, 3, 1, 2, 2, 1, 0, 0, 0, 0];
export const TYPES = Object.freeze(names.map((name, i) => Object.freeze({ id: ['jindal', 'salazar', 'young', 'hayward', 'obama', 'palin', 'brick', 'fema-trailer', 'golf-ball', 'tire'][i], name, weight: weights[i], block: blocks[i], speed: speeds[i] * 25, drift: drifts[i] * 25, frames: i < 6 ? 2 : 1, sounds: soundCounts[i], soundName: name })));
/** Match the original 0..98 weighted draw, conditioned on a different previous item.
 * Conditional sampling avoids an infinite rejection loop with deterministic test RNGs.
 */
export function pickCargo(random, previousCargoIndex = -1) {
  // Exclude the immediately previous cargo by removing its weight from the draw range.
  let remaining = 99;
  const cargoWeights = TYPES.map(cargoType => {
    const weight = Math.min(remaining, cargoType.weight);
    remaining -= weight;
    return weight;
  });
  const total = cargoWeights.reduce((runningTotal, weight, cargoIndex) =>
    runningTotal + (cargoIndex === previousCargoIndex ? 0 : weight), 0);
  let draw = random() * total;

  for (let cargoIndex = 0; cargoIndex < cargoWeights.length; cargoIndex++) {
    if (cargoIndex === previousCargoIndex) {
      continue;
    }
    draw -= cargoWeights[cargoIndex];
    if (draw < 0) {
      return cargoIndex;
    }
  }

  return previousCargoIndex === 9 ? 8 : 9;
}

// Turtle state 0 is active and states 1-3 represent progressively deeper oil contamination.
function turtle(random) {
  return {
    x: random() * 600,
    y: 150 + random() * 330,
    scale: (40 + random() * 30 + random() * 30) / 100,
    facing: random() < .5 ? -1 : 1,
    state: 0
  };
}
/** Create a fresh mission with independent, reproducible random state. */
export function createGame(random = Math.random) {
  let previousCargoIndex = -1;
  const pick = () => {
    previousCargoIndex = pickCargo(random, previousCargoIndex);
    return previousCargoIndex;
  };
  // The queue reserves three cargo items; pick replaces only the item removed by an action.
  return {
    status: 'ready',
    boatX: 280,
    time: RULES.duration,
    blocked: 0,
    queue: [pick(), pick(), pick()],
    drops: [],
    cooldown: 0,
    hits: 0,
    misses: 0,
    penalties: 0,
    score: 0,
    pick,
    random,
    current: random() < .5 ? -2 : 2,
    currentClock: 0,
    turtles: Array.from({ length: 7 }, () => turtle(random)),
    accumulator: 0
  };
}
/** Advance the bounded current random walk. Timing is stabilized for HTML5. */
export function updateCurrent(gameState) {
  const sign = gameState.random() < .5 ? -1 : 1;
  const change = (Math.floor(gameState.random() * 4) + 2) / 10 * sign;
  // Restart from a dead calm in a random direction, otherwise move toward the +/-2.5 speed bounds.
  if (gameState.current === 0) {
    gameState.current = 2 * sign;
  } else {
    gameState.current += change;
    if (Math.abs(gameState.current) < .5) {
      gameState.current *= 2;
    } else if (gameState.current > 2.5) {
      gameState.current = 2.5 - Math.abs(change);
    } else if (gameState.current < -2.5) {
      gameState.current = -2.5 + Math.abs(change);
    }
  }
}
/** Drop or discard the queue head. Correct the original controller's skip-penalty lookup. */
export function act(gameState, action) {
  // Ignore actions while paused, cooling down, or using an unsupported action name.
  if (gameState.status !== 'playing' || gameState.cooldown > 0 || !['drop', 'skip'].includes(action)) {
    return null;
  }
  const type = gameState.queue.shift();
  gameState.queue.push(gameState.pick());
  if (action === 'drop') {
    gameState.drops.push({
      type,
      x: gameState.boatX,
      y: RULES.dropY,
      age: 0,
      imploding: 0
    });
    gameState.cooldown = RULES.dropCooldown;
    return type;
  }
  // Skipping loses penalty points proportional to the cargo's block value.
  gameState.penalties += Math.floor(TYPES[type].block / 4);
  gameState.cooldown = RULES.skipCooldown;
  return null;
}
function frame(gameState, dt, direction) {
  gameState.time = Math.max(0, gameState.time - dt);
  gameState.cooldown = Math.max(0, gameState.cooldown - dt);
  gameState.currentClock += dt;
  if (gameState.currentClock >= RULES.currentInterval) {
    gameState.currentClock -= RULES.currentInterval;
    updateCurrent(gameState);
  }
  gameState.boatX = Math.max(RULES.minX, Math.min(RULES.maxX, gameState.boatX + direction * RULES.boatSpeed * dt));
  gameState.drops = gameState.drops.filter(d => {
    const cargoType = TYPES[d.type];
    d.age += dt;
    // Imploding cargo stays visible briefly before contributing block points.
    if (d.imploding) {
      d.imploding += dt;
      if (d.imploding >= .28) {
        gameState.blocked = Math.min(100, gameState.blocked + cargoType.block);
        gameState.hits++;
        return false;
      }
      return true;
    }
    const previousY = d.y;
    d.x += cargoType.drift * gameState.current * dt;
    d.y += cargoType.speed * dt;
    // Check pipe entry only when the cargo crosses the target height this frame.
    if (previousY < RULES.hitY && d.y >= RULES.hitY) {
      const x = d.x - cargoType.drift * gameState.current * (d.y - RULES.hitY) / cargoType.speed;
      if (x >= RULES.pipeLeft && x <= RULES.pipeRight) {
        d.y = RULES.hitY;
        d.imploding = .001;
      }
    }
    // Cargo that leaves the play area is a miss and incurs a direct penalty.
    if (d.y > 560 || d.x > 740 || d.x < -100) {
      gameState.misses++;
      gameState.penalties += cargoType.block;
      return false;
    }
    return true;
  });
  // Wrap turtles at the side boundaries and respawn turtles that drift beyond the visible play area.
  for (const turtleState of gameState.turtles) {
    turtleState.x += gameState.current * 25 * dt;
    if (turtleState.x < -75) {
      turtleState.x = 640;
    }
    if (turtleState.x > 715) {
      turtleState.x = -75;
    }
    if (turtleState.state < 3 && Math.floor(gameState.random() * ((gameState.blocked + 1) * 100)) < 1) {
      turtleState.state++;
    }
    turtleState.y += Math.floor(gameState.random() * 3) *
      (turtleState.state === 3 ? 4 : Math.floor(gameState.random() * 5) - 2);
    turtleState.y = Math.max(150, turtleState.y);
    if (turtleState.y > 480 + 57 * turtleState.scale) {
      Object.assign(turtleState, turtle(gameState.random));
      turtleState.x = gameState.current < 0 ? 640 : 0;
    }
  }
  // A full blocked meter wins the mission; reaching zero time loses it instead.
  if (gameState.blocked >= 100) {
    gameState.status = 'won';
    gameState.score = Math.max(0, Math.floor(gameState.time * 25 * 100 - gameState.penalties));
    gameState.turtles = [];
  } else if (gameState.time <= 0) {
    gameState.status = 'lost';
    gameState.turtles = [];
  }
}
/** Fixed 25Hz simulation preserves per-frame turtle probabilities across display refresh rates. */
export function step(gameState, elapsedSeconds, direction = 0) {
  if (gameState.status !== 'playing' || !Number.isFinite(elapsedSeconds)) {
    return;
  }
  gameState.accumulator += Math.max(0, elapsedSeconds);
  // Consume elapsed real time in fixed 40 ms frames so rendering speed cannot change outcomes.
  while (gameState.accumulator >= .04 - 1e-9 && gameState.status === 'playing') {
    gameState.accumulator -= .04;
    frame(gameState, Math.min(.04, gameState.time), direction);
  }
}
