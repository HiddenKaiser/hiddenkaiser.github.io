import { Car } from "./car.js";

const DT = 1 / 60;
const MIN_TIME_LIMIT = 30;
const STEPS_PER_FRAME = 4;
const HIDDEN_CARS_PER_CAR = 5;
const SIGMA = 0.25;
const LEARNING_RATE = 0.06;
const EVALUATION_STARTS = [0.375, 0.5, 0.625];
const EVALUATION_STEPS_PER_FRAME = 240;

function parameters(network) {
  return [
    ...network.connections.map(connection => [connection, "weight"]),
    ...network.nodes.slice(network.input).map(node => [node, "bias"]),
  ];
}

function addChange(params, direction, scale) {
  params.forEach(([object, key], i) => {
    object[key] += scale * direction[i];
  });
}

function normalRandom() {
  const u = 1 - Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random());
}

function rankScores(drivers) {
  const ranked = [...drivers].sort((a, b) => a.score - b.score);
  const scores = new Map();
  // Equal scores get the same rank, including when every trial ties.
  for (let start = 0; start < ranked.length;) {
    let end = start + 1;
    while (end < ranked.length && ranked[end].score === ranked[start].score) end++;
    const rank = (start + end - 1) / (2 * (ranked.length - 1)) - 0.5;
    for (let i = start; i < end; i++) scores.set(ranked[i], rank);
    start = end;
  }
  return scores;
}

export async function train(track, ctx, {
  getCarCount,
  rounds = 100,
  model = null,
  turn_speed = 2.5 * 180 / Math.PI,
  respawn_time = 1,
}) {
  const { Network, architect } = window.neataptic;
  if (model && model.input !== Car.MODEL_INPUTS) {
    throw new RangeError("The steering model must accept x, y, elapsed time, and two heading errors.");
  }
  const shared = model ?? new architect.Perceptron(Car.MODEL_INPUTS, 8, 1);
  const sharedParams = parameters(shared);
  const timeLimit = Math.max(MIN_TIME_LIMIT, 1.25 * track.lapLength / Car.SPEED);
  const maxTicks = Math.ceil(timeLimit / DT);
  const turnRate = turn_speed * Math.PI / 180;
  const respawnDelayMs = respawn_time * 1000;
  const slots = [];
  let tick = 0;

  function spawn(network, startPosition) {
    const { x, y } = track.get_start_coords(startPosition);
    return new Car(x, y, track, network);
  }

  async function runTrials(drivers) {
    let active = drivers;
    for (let step = 0; step < maxTicks && active.length > 0; step++) {
      for (const car of active) car.update(DT, timeLimit, turnRate);
      active = active.filter(car => car.alive && !car.finishedLap);
      if (ctx && active.length > 0 && (step + 1) % EVALUATION_STEPS_PER_FRAME === 0) {
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
    }
  }

  async function evaluate(networks) {
    const trials = networks.map(network => EVALUATION_STARTS.map(startPosition =>
      spawn(Network.fromJSON(network.toJSON()), startPosition),
    ));
    await runTrials(trials.flat());
    return trials.map(cars => cars.reduce((sum, car) => sum + car.score, 0) / cars.length);
  }

  async function runVisibleTrials(drivers, carCount) {
    while (slots.length < carCount) slots.push({ car: null, readyAt: 0 });
    const activeSlots = slots.slice(0, carCount);
    let nextDriver = 0;
    let remaining = drivers.length;

    while (remaining > 0) {
      const frameTime = await new Promise(resolve => requestAnimationFrame(resolve));

      for (let step = 0; step < STEPS_PER_FRAME && remaining > 0; step++, tick++) {
        for (const slot of activeSlots) {
          if (!slot.car && frameTime >= slot.readyAt && nextDriver < drivers.length) {
            slot.car = drivers[nextDriver++];
            slot.endAt = tick + maxTicks;
          }
          if (!slot.car) continue;

          slot.car.update(DT, timeLimit, turnRate);
          if (!slot.car.alive || slot.car.finishedLap || tick + 1 >= slot.endAt) {
            // Use browser time so accelerated physics does not shorten the delay.
            slot.readyAt = slot.car.alive ? frameTime : frameTime + respawnDelayMs;
            slot.car = null;
            remaining--;
          }
        }
      }

      track.draw(ctx);
      for (const { car } of activeSlots) {
        if (car) car.draw(ctx);
      }
    }
  }

  let [sharedScore] = rounds > 0 ? await evaluate([shared]) : [0];
  for (let round = 1; round <= rounds; round++) {
    const carCount = Math.max(1, Math.floor(getCarCount()));
    const trialCount = ctx ? carCount * (1 + HIDDEN_CARS_PER_CAR) : carCount;
    const pairCount = Math.ceil(trialCount / 2);
    const snapshot = shared.toJSON();

    function makeDriver(start_pos, noise, sign) {
      const network = Network.fromJSON(snapshot);
      addChange(parameters(network), noise, sign * SIGMA);
      return spawn(network, start_pos);
    }


    const pairs = Array.from({ length: pairCount }, () => {
      const start_pos = 0.25 + 0.5 * Math.random();
      const noise = sharedParams.map(normalRandom);
      return {
        noise,
        plus: makeDriver(start_pos, noise, 1),
        minus: makeDriver(start_pos, noise, -1),
      };
    });

    const drivers = pairs.flatMap(({ plus, minus }) => [plus, minus]);
    if (ctx) {
      // Show one trial from each group and score the other five offscreen.
      const visible = [];
      const hidden = [];
      for (let i = 0; i < drivers.length; i++) {
        const groupStart = i % (1 + HIDDEN_CARS_PER_CAR) === 0;
        (groupStart ? visible : hidden).push(drivers[i]);
      }
      await Promise.all([runVisibleTrials(visible, carCount), runTrials(hidden)]);
    } else {
      await runTrials(drivers);
    }

    const update = sharedParams.map(() => 0);
    const ranks = rankScores(drivers);
    for (const { noise, plus, minus } of pairs) {
      const advantage = ranks.get(plus) - ranks.get(minus);
      noise.forEach((value, i) => {
        update[i] += advantage * value;
      });
    }

    const proposed = Network.fromJSON(snapshot);
    addChange(parameters(proposed), update, LEARNING_RATE / (2 * SIGMA * pairCount));
    const bestDriver = drivers.reduce((best, car) => car.score > best.score ? car : best);
    const candidates = [proposed, bestDriver.network];
    const scores = await evaluate(candidates);
    const bestIndex = scores[1] > scores[0] ? 1 : 0;
    if (scores[bestIndex] > sharedScore) {
      // Keep the shared model instance so callers retain their learned model.
      parameters(candidates[bestIndex]).forEach(([source, key], index) => {
        const [target] = sharedParams[index];
        target[key] = source[key];
      });
      sharedScore = scores[bestIndex];
    }
  }

  return shared;
}
