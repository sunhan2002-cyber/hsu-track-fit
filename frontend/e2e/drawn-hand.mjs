// 관절이 있는 손을 3차원으로 그려 Chrome의 가짜 카메라에 넣을 영상(Y4M)으로 만든다.
// 사람의 손을 찍은 사진은 쓰지 않는다. 그린 손이므로 실제 손을 얼마나 잘 읽는지는 알 수 없다.
const WIDTH = 320;
const HEIGHT = 240;
const SKIN = [198, 142, 108];
/** 손바닥 뼈의 [손목 쪽 끝, 손가락 쪽 끝], 마디 길이, 옆으로 벌어진 정도. 검지부터 새끼손가락 순서다. */
const FINGERS = [
  { palm: [[1.1, 0.6, 0], [2.5, 8.6, 0]], lengths: [4.2, 2.5, 2.0], spread: 0.13 },
  { palm: [[0.4, 0.4, 0], [0.7, 9.1, 0]], lengths: [4.6, 2.9, 2.1], spread: 0.03 },
  { palm: [[-0.5, 0.4, 0], [-1.1, 8.7, 0]], lengths: [4.3, 2.7, 2.1], spread: -0.07 },
  { palm: [[-1.3, 0.6, 0], [-2.8, 7.8, 0]], lengths: [3.3, 2.0, 1.8], spread: -0.18 },
];
const STRAIGHT = [6, 4, 3]; // 마디마다 굽힌 각도(도)
const CURLED = [78, 98, 55];

/** 손을 이루는 막대 [시작점, 끝점, 시작 반지름, 끝 반지름]. 검지부터 count개를 펴고 엄지로 나머지를 감싼다. */
function hand(count) {
  const palm = [[[0, -14, -0.4], [0, 0, 0], 2.7, 2.2]];
  const fingers = [
    [[1.4, 1.4, 0.4], [3.6, 4.6, 2.6], 1.5, 1.25],
    [[3.6, 4.6, 2.6], [2.9, 6.9, 5.2], 1.1, 0.95],
    [[2.9, 6.9, 5.2], [0.2, 7.6, 6.1], 0.95, 0.75],
  ];
  FINGERS.forEach(({ palm: [base, knuckle], lengths, spread }, finger) => {
    palm.push([base, knuckle, 1.35, 1.15]);
    let from = knuckle;
    let angle = 0;
    lengths.forEach((length, part) => {
      angle += ((finger < count ? STRAIGHT : CURLED)[part] * Math.PI) / 180;
      const [up, front] = [Math.cos(angle) * length, Math.sin(angle) * length];
      const to = [from[0] + spread * Math.abs(up), from[1] + up, from[2] + front];
      fingers.push([from, to, 0.98 - part * 0.11, 0.87 - part * 0.1]);
      from = to;
    });
  });
  return { palm, fingers };
}

const blend = (a, b, width) => Math.min(a, b) - Math.max(width - Math.abs(a - b), 0) ** 2 / (4 * width);

/** 점에서 막대 겉면까지의 거리. */
function toBone([a, b, from, to], x, y, z) {
  const [bx, by, bz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [px, py, pz] = [x - a[0], y - a[1], z - a[2]];
  const at = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)));
  return Math.hypot(px - bx * at, py - by * at, pz - bz * at) - (from + (to - from) * at);
}

function toHand({ palm, fingers }, x, y, z) {
  const toPalm = palm.reduce((near, bone) => blend(near, toBone(bone, x, y, z), 1.6), 1e9);
  return blend(toPalm, fingers.reduce((near, bone) => Math.min(near, toBone(bone, x, y, z)), 1e9), 0.35);
}

/** 화면의 한 점에서 앞에서 뒤로 나아가며 손을 찾아 색을 정한다. 닿지 않으면 벽이다. */
function color(shape, column, row) {
  const wall = 205 - row * 0.12 + column * 0.03;
  if (!shape) return [wall, wall + 3, wall + 6];
  const x = ((column - WIDTH / 2) * 27) / HEIGHT;
  const y = ((HEIGHT / 2 - row) * 27) / HEIGHT + 6;
  let z = 9;
  let gap = toHand(shape, x, y, z);
  for (let step = 0; gap > 0.02 && z > -5 && step < 60; step += 1) {
    z -= gap;
    gap = toHand(shape, x, y, z);
  }
  if (gap > 0.02) return [wall, wall + 3, wall + 6];
  const slope = [[0.05, 0, 0], [0, 0.05, 0], [0, 0, 0.05]].map(([dx, dy, dz]) =>
    toHand(shape, x + dx, y + dy, z + dz) - toHand(shape, x - dx, y - dy, z - dz));
  const [nx, ny, nz] = slope.map((part) => part / (Math.hypot(...slope) || 1));
  const light = Math.max(0, nx * -0.45 + ny * 0.55 + nz * 0.7);
  const open = Math.min(1, Math.max(0, toHand(shape, x + nx * 0.7, y + ny * 0.7, z + nz * 0.7) / 0.7)); // 접힌 틈은 어둡다
  const shade = (0.35 + 0.65 * open) * (0.5 + 0.6 * light);
  return SKIN.map((part) => part * shade);
}

/** 검지부터 count개를 편 손을 보여 주는 한 장면짜리 영상. count가 null이면 손 없이 벽만 나온다. */
export function handVideo(count) {
  const shape = count === null ? null : hand(count);
  const luma = Buffer.alloc(WIDTH * HEIGHT);
  const blue = Buffer.alloc((WIDTH * HEIGHT) / 4);
  const red = Buffer.alloc((WIDTH * HEIGHT) / 4);
  for (let row = 0; row < HEIGHT; row += 1) for (let column = 0; column < WIDTH; column += 1) {
    const [r, g, b] = color(shape, column, row);
    luma[row * WIDTH + column] = 16 + 0.257 * r + 0.504 * g + 0.098 * b;
    if (row % 2 || column % 2) continue;
    const at = (row / 2) * (WIDTH / 2) + column / 2;
    blue[at] = 128 - 0.148 * r - 0.291 * g + 0.439 * b;
    red[at] = 128 + 0.439 * r - 0.368 * g - 0.071 * b;
  }
  return Buffer.concat([Buffer.from(`YUV4MPEG2 W${WIDTH} H${HEIGHT} F30:1 Ip A1:1 C420jpeg\nFRAME\n`), luma, blue, red]);
}
