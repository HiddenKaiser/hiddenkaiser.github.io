/*
Keep track of levels, written by hand
*/

import { Track } from "./track.js";
import { train } from "./shared-training.js";

(function () {
  'use strict';

  var currentLevel = 1;
  var currentTrack = null;

  const def_turn_speed = 14;
  const def_respawn_time = 2;
  const def_num_cars = 1;

  var num_cars = def_num_cars;
  var turn_speed = def_turn_speed; // degrees per second
  var respawn_time = def_respawn_time; // real-time seconds after a crash


  function calculate_map_size(level) {
    return Math.floor(Math.max(1, level ** 0.5 * 0.75) * 600);
  }

  function calculate_turn_difficulty(level) {
    return level / 10;
  }

  function calculate_obstacle_difficulty(level) {
    return level / 9;
  }

  function buyCarUpgrade() {
    num_cars += 1;
  }

  async function start_level(level) {
    currentLevel = level;
    num_cars = def_num_cars;
    turn_speed = def_turn_speed;
    respawn_time = def_respawn_time;

    currentTrack = new Track({
      size: calculate_map_size(level),
      turn_difficulty: 0.4, //calculate_turn_difficulty(level),
      obstacle_difficulty: 0.2, //calculate_obstacle_difficulty(level),
    });

    const model = await train(currentTrack, null, {
      getCarCount: () => 30,
      rounds: 7,
      turn_speed,
    });

    const canvas = document.getElementById("canvas");
    canvas.width = canvas.height = currentTrack.size;
    const ctx = canvas.getContext("2d");
    currentTrack.draw(ctx);

    await train(currentTrack, ctx, {
      getCarCount: () => num_cars,
      model,
      turn_speed,
      respawn_time,
    });
  }

  start_level(currentLevel).catch(error => {
    console.error("Car training failed", error);
  });
})();
