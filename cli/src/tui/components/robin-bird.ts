import { TextRenderable, StyledText, fg, type CliRenderer } from "@opentui/core";
import { palette } from "../theme";
import {
  CROUCH, LIFT, NOD_HALF, NOD_LOW, NOD_SHALLOW, PERCHED, TURN, WINGS_DOWN, WINGS_LEVEL, WINGS_UP, type RobinSprite,
} from "./robin-sprite";

const featherTone: Record<string, string> = {
  g: "#7F7768", // crown
  s: "#747F7B", // cool feathers at the cheek
  l: "#9B9182", // light belly
  m: "#8D7F6E", // wing coverts
  w: "#72675A", // wing
  f: "#62594E", // tail and feet
  k: "#38302A", // eye and bill
  h: "#CE792A", // golden throat
  o: palette.chest,
  r: "#9C481F", // darker orange at the shoulder
};

function frame(
  rows: RobinSprite,
  { x = 0, y = 0, eye = "●", revealChest = true } = {},
): StyledText {
  const neutral = fg(palette.feathers);
  const chunks = [neutral("\n".repeat(Math.max(0, y)))];
  for (const [glyphs, tones] of rows.slice(Math.max(0, -y))) {
    chunks.push(neutral(" ".repeat(x)));
    let column = 0;
    for (const glyph of glyphs) {
      const tone = tones[column++] ?? "";
      const color = !revealChest && "hor".includes(tone)
        ? palette.feathers
        : featherTone[tone] ?? palette.feathers;
      chunks.push(fg(color)(glyph === "●" ? eye : glyph));
    }
    chunks.push(neutral("\n"));
  }
  return new StyledText(chunks);
}

const perched = frame(PERCHED);
const halfEye = frame(PERCHED, { eye: "◒" });
const closedEye = frame(PERCHED, { eye: "━" });
const inkOnly = frame(PERCHED, { revealChest: false });
const blinkFrames = [
  { image: halfEye, duration: 48 },
  { image: closedEye, duration: 82 },
  { image: halfEye, duration: 58 },
];
const nodShallow = frame(NOD_SHALLOW);
const nodHalf = frame(NOD_HALF);
const nodLow = frame(NOD_LOW);
const nodFrames = [
  { image: nodShallow, duration: 48 },
  { image: nodHalf, duration: 66 },
  { image: nodLow, duration: 110 },
  { image: nodHalf, duration: 70 },
  { image: nodShallow, duration: 60 },
];
type PoseFrame = (typeof blinkFrames)[number];
type MotionTimer = ReturnType<CliRenderer["clock"]["setTimeout"]>;

export const robinBirdWidth = 34;
const birdHeight = 13;
const perchBottom = 4;

const takeoff = [
  { pose: CROUCH, dx: 0, rise: 0, duration: 108 },
  { pose: TURN, dx: 1, rise: 0, duration: 84 },
  { pose: LIFT, dx: 2, rise: 0, duration: 70 },
  { pose: WINGS_UP, dx: 4, rise: 1, duration: 62 },
  { pose: WINGS_LEVEL, dx: 7, rise: 2, duration: 49 },
  { pose: WINGS_DOWN, dx: 10, rise: 3, duration: 65 },
  { pose: WINGS_LEVEL, dx: 14, rise: 4, duration: 45 },
  { pose: WINGS_UP, dx: 18, rise: 5, duration: 63 },
  { pose: WINGS_LEVEL, dx: 22, rise: 6, duration: 48 },
  { pose: WINGS_DOWN, dx: 27, rise: 7, duration: 58 },
  { pose: WINGS_LEVEL, dx: 32, rise: 8, duration: 40 },
  { pose: WINGS_LEVEL, dx: 38, rise: 9, duration: 36 },
];

export function canShowRobin(width: number, height: number): boolean {
  return width >= 76 && height >= 21;
}

export function createRobinBird(renderer: CliRenderer, reduced: boolean) {
  const view = new TextRenderable(renderer, {
    id: "robin-bird",
    position: "absolute",
    width: robinBirdWidth,
    height: birdHeight,
    right: 2,
    bottom: perchBottom,
    content: reduced ? perched : inkOnly,
    wrapMode: "none",
    visible: false,
  });
  let introTimer: MotionTimer | undefined;
  let waitTimer: MotionTimer | undefined;
  let frameTimer: MotionTimer | undefined;
  let waiting = false;
  let nodding = false;

  function schedule(callback: () => void, delay: number): MotionTimer {
    const timer = renderer.clock.setTimeout(callback, delay);
    if (typeof timer !== "number") timer.unref();
    return timer;
  }

  function cancel(timer: MotionTimer | undefined) {
    if (timer !== undefined) renderer.clock.clearTimeout(timer);
  }

  function clear() {
    waiting = false;
    nodding = false;
    cancel(introTimer);
    cancel(waitTimer);
    cancel(frameTimer);
  }

  function playPoses(poses: readonly PoseFrame[], done: () => void, index = 0) {
    if (view.isDestroyed || renderer.isDestroyed) return;
    const pose = poses[index];
    if (pose === undefined) {
      view.content = perched;
      done();
      return;
    }
    view.content = pose.image;
    frameTimer = schedule(() => playPoses(poses, done, index + 1), pose.duration);
  }

  function scheduleBlink(delay: number) {
    waitTimer = schedule(() => {
      if (waiting && view.visible && !nodding) playPoses(blinkFrames, () => scheduleBlink(3600));
    }, delay);
  }

  function finishNod() {
    if (!nodding) return;
    nodding = false;
    cancel(frameTimer);
    view.content = perched;
    if (waiting) {
      cancel(waitTimer);
      scheduleBlink(560);
    }
  }

  if (!reduced) {
    introTimer = schedule(() => {
      if (!view.isDestroyed) view.content = perched;
    }, 95);
  }

  return {
    view,
    setWaiting(active: boolean) {
      waiting = active;
      cancel(waitTimer);
      if (reduced || nodding) return;
      if (waiting) scheduleBlink(560);
      else {
        cancel(frameTimer);
        view.content = perched;
      }
    },
    nod() {
      if (reduced) return;
      cancel(introTimer);
      cancel(waitTimer);
      cancel(frameTimer);
      nodding = true;
      playPoses(nodFrames, finishNod);
    },
    cancelNod: finishNod,
    async flyAway() {
      clear();
      if (reduced || view.isDestroyed) return;
      // Grow the flight area toward the top and left, keeping the initial perch fixed.
      const flightWidth = Math.min(54, renderer.width - 4);
      const flightHeight = Math.min(26, renderer.height - perchBottom - 3);
      view.width = flightWidth;
      view.height = flightHeight;
      view.visible = true;
      for (const step of takeoff) {
        if (view.isDestroyed || renderer.isDestroyed) return;
        view.content = frame(step.pose, {
          x: flightWidth - robinBirdWidth + step.dx,
          y: flightHeight - birdHeight - step.rise,
        });
        await Bun.sleep(step.duration);
      }
      view.visible = false;
    },
    stop: clear,
  };
}
