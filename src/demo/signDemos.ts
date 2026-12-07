import type { SignId } from '../signs/catalog.ts'
import { SHAPES, type Shape } from './handModel.ts'

/*
 * Как Айгерим показывает каждый жест: ключевые кадры движения правой руки «как в зеркале».
 * pos: где запястье, в координатах тела (0,0 нос, единица ширина плеч, y вниз).
 * rot: наклон кисти [pitch, yaw, roll] в градусах. Места и повороты взяты из замеров
 * словарных видео в lab.html, поэтому показ совпадает с тем, что проверяет распознавание.
 */

export interface Key {
  t: number
  shape: Shape
  pos: [number, number]
  rot?: [number, number, number]
  alpha?: number
  /** Рука касается лица или тела (1) или висит перед грудью (0). Нужно только 3D-Айгерим. */
  touch?: number
}

export interface Demo {
  keys: Key[]
}

const REST: [number, number] = [0.55, 1.6]

export const DEMOS: Record<SignId, Demo> = {
  privet: {
    keys: [
      { t: 0, shape: SHAPES.rest, pos: REST, rot: [0, -25, 0] },
      { t: 0.5, shape: SHAPES.open, pos: [0.56, 0.52], rot: [0, -25, -12] },
      { t: 0.75, shape: SHAPES.open, pos: [0.58, 0.52], rot: [0, -25, 14] },
      { t: 1.0, shape: SHAPES.open, pos: [0.54, 0.52], rot: [0, -25, -14] },
      { t: 1.25, shape: SHAPES.open, pos: [0.58, 0.52], rot: [0, -25, 14] },
      { t: 1.5, shape: SHAPES.open, pos: [0.54, 0.52], rot: [0, -25, -14] },
      { t: 1.75, shape: SHAPES.open, pos: [0.56, 0.52], rot: [0, -25, 8] },
      { t: 2.3, shape: SHAPES.open, pos: [0.56, 0.54], rot: [0, -25, 0] },
      { t: 2.9, shape: SHAPES.rest, pos: REST, rot: [0, -25, 0] },
      { t: 3.4, shape: SHAPES.rest, pos: REST, rot: [0, -25, 0] },
    ],
  },
  poka: {
    keys: [
      { t: 0, shape: SHAPES.rest, pos: REST, rot: [0, -25, 0] },
      { t: 0.5, shape: SHAPES.open, pos: [0.56, 0.5], rot: [0, -25, 0] },
      { t: 0.75, shape: SHAPES.squeeze, pos: [0.56, 0.5], rot: [0, -25, 0] },
      { t: 1.0, shape: SHAPES.open, pos: [0.56, 0.5], rot: [0, -25, 0] },
      { t: 1.25, shape: SHAPES.squeeze, pos: [0.56, 0.5], rot: [0, -25, 0] },
      { t: 1.5, shape: SHAPES.open, pos: [0.56, 0.5], rot: [0, -25, 0] },
      { t: 1.75, shape: SHAPES.squeeze, pos: [0.56, 0.5], rot: [0, -25, 0] },
      { t: 2.0, shape: SHAPES.open, pos: [0.56, 0.5], rot: [0, -25, 0] },
      { t: 2.4, shape: SHAPES.open, pos: [0.56, 0.5], rot: [0, -25, 0] },
      { t: 2.9, shape: SHAPES.rest, pos: REST, rot: [0, -25, 0] },
      { t: 3.3, shape: SHAPES.rest, pos: REST, rot: [0, -25, 0] },
    ],
  },
  spasibo: {
    keys: [
      { t: 0, shape: SHAPES.rest, pos: REST, rot: [0, 180, 0] },
      { t: 0.55, shape: SHAPES.fist, pos: [0.13, 0.03], rot: [0, 180, 8], touch: 1 },
      { t: 0.95, shape: SHAPES.fist, pos: [0.13, 0.03], rot: [0, 180, 8], touch: 1 },
      { t: 1.45, shape: SHAPES.fist, pos: [0.04, 0.5], rot: [0, 180, 5], touch: 1 },
      { t: 1.95, shape: SHAPES.fist, pos: [0.04, 0.5], rot: [0, 180, 5], touch: 1 },
      { t: 2.5, shape: SHAPES.rest, pos: REST, rot: [0, 180, 0] },
      { t: 3.0, shape: SHAPES.rest, pos: REST, rot: [0, 180, 0] },
    ],
  },
  da: {
    keys: [
      { t: 0, shape: SHAPES.rest, pos: REST, rot: [0, -15, 0] },
      { t: 0.5, shape: SHAPES.two, pos: [0.36, 0.84], rot: [0, -15, 0] },
      { t: 1.0, shape: SHAPES.two, pos: [0.36, 0.84], rot: [0, -15, 0] },
      { t: 1.3, shape: SHAPES.fist, pos: [0.37, 0.98], rot: [35, -15, 0] },
      { t: 1.9, shape: SHAPES.fist, pos: [0.37, 0.98], rot: [35, -15, 0] },
      { t: 2.4, shape: SHAPES.rest, pos: REST, rot: [0, -15, 0] },
      { t: 2.9, shape: SHAPES.rest, pos: REST, rot: [0, -15, 0] },
    ],
  },
  net: {
    keys: [
      { t: 0, shape: SHAPES.rest, pos: REST, rot: [0, -25, 20] },
      { t: 0.55, shape: SHAPES.open, pos: [-0.12, 0.95], rot: [0, -25, 20] },
      { t: 1.0, shape: SHAPES.open, pos: [-0.12, 0.95], rot: [0, -25, 20] },
      { t: 1.3, shape: SHAPES.open, pos: [0.95, 1.0], rot: [0, -25, -12] },
      { t: 1.9, shape: SHAPES.open, pos: [0.95, 1.0], rot: [0, -25, -12] },
      { t: 2.4, shape: SHAPES.rest, pos: REST, rot: [0, -25, 20] },
      { t: 2.9, shape: SHAPES.rest, pos: REST, rot: [0, -25, 20] },
    ],
  },
  khorosho: {
    keys: [
      { t: 0, shape: SHAPES.rest, pos: REST, rot: [0, -90, -90] },
      { t: 0.55, shape: SHAPES.thumbUp, pos: [0.5, 0.95], rot: [0, -90, -90] },
      { t: 0.8, shape: SHAPES.thumbUp, pos: [0.5, 0.92], rot: [0, -90, -90] },
      { t: 1.1, shape: SHAPES.thumbUp, pos: [0.5, 0.95], rot: [0, -90, -90] },
      { t: 2.2, shape: SHAPES.thumbUp, pos: [0.5, 0.95], rot: [0, -90, -90] },
      { t: 2.7, shape: SHAPES.rest, pos: REST, rot: [0, -90, -90] },
      { t: 3.1, shape: SHAPES.rest, pos: REST, rot: [0, -90, -90] },
    ],
  },
  otlichno: {
    keys: [
      { t: 0, shape: SHAPES.rest, pos: REST, rot: [0, -35, 20] },
      { t: 0.55, shape: SHAPES.ring, pos: [0.42, 0.7], rot: [0, -35, 20] },
      { t: 0.75, shape: SHAPES.ring, pos: [0.44, 0.68], rot: [0, -35, 20] },
      { t: 0.95, shape: SHAPES.ring, pos: [0.42, 0.7], rot: [0, -35, 20] },
      { t: 2.2, shape: SHAPES.ring, pos: [0.42, 0.7], rot: [0, -35, 20] },
      { t: 2.7, shape: SHAPES.rest, pos: REST, rot: [0, -35, 20] },
      { t: 3.1, shape: SHAPES.rest, pos: REST, rot: [0, -35, 20] },
    ],
  },
  plokho: {
    keys: [
      { t: 0, shape: SHAPES.rest, pos: REST, rot: [0, -50, 0] },
      { t: 0.55, shape: SHAPES.pinky, pos: [0.4, 0.95], rot: [0, -50, 0] },
      { t: 2.2, shape: SHAPES.pinky, pos: [0.4, 0.95], rot: [0, -50, 0] },
      { t: 2.7, shape: SHAPES.rest, pos: REST, rot: [0, -50, 0] },
      { t: 3.1, shape: SHAPES.rest, pos: REST, rot: [0, -50, 0] },
    ],
  },

  // ── Домашний словарь. Положения сняты с видео Spreadthesign в lab.html.
  est: {
    keys: [
      { t: 0, shape: SHAPES.rest, pos: REST, rot: [0, 180, 0] },
      { t: 0.5, shape: SHAPES.bunch, pos: [0.06, 0.62], rot: [-10, 180, 0], touch: 0.55 },
      { t: 0.75, shape: SHAPES.bunch, pos: [0.04, 0.52], rot: [-10, 180, 0], touch: 1 },
      { t: 1.0, shape: SHAPES.bunch, pos: [0.06, 0.62], rot: [-10, 180, 0], touch: 0.55 },
      { t: 1.25, shape: SHAPES.bunch, pos: [0.04, 0.52], rot: [-10, 180, 0], touch: 1 },
      { t: 1.55, shape: SHAPES.bunch, pos: [0.06, 0.6], rot: [-10, 180, 0], touch: 0.6 },
      { t: 2.1, shape: SHAPES.rest, pos: REST, rot: [0, 180, 0] },
      { t: 2.6, shape: SHAPES.rest, pos: REST, rot: [0, 180, 0] },
    ],
  },
  pit: {
    keys: [
      { t: 0, shape: SHAPES.rest, pos: REST, rot: [0, -60, 0] },
      { t: 0.55, shape: SHAPES.cup, pos: [0.26, 0.42], rot: [0, -60, 0], touch: 0.8 },
      { t: 0.9, shape: SHAPES.cup, pos: [0.25, 0.4], rot: [0, -60, 8], touch: 0.85 },
      { t: 1.9, shape: SHAPES.cup, pos: [0.25, 0.4], rot: [0, -60, 8], touch: 0.85 },
      { t: 2.4, shape: SHAPES.rest, pos: REST, rot: [0, -60, 0] },
      { t: 2.9, shape: SHAPES.rest, pos: REST, rot: [0, -60, 0] },
    ],
  },
  spat: {
    keys: [
      { t: 0, shape: SHAPES.rest, pos: REST, rot: [0, 180, 0] },
      { t: 0.55, shape: SHAPES.open, pos: [0.3, 0.16], rot: [0, 180, -22], touch: 0.85 },
      { t: 0.9, shape: SHAPES.open, pos: [0.3, 0.16], rot: [0, 180, -22], touch: 0.85 },
      { t: 1.5, shape: SHAPES.open, pos: [0.26, 0.46], rot: [0, 180, -12], touch: 0.85 },
      { t: 2.0, shape: SHAPES.open, pos: [0.26, 0.46], rot: [0, 180, -12], touch: 0.85 },
      { t: 2.5, shape: SHAPES.rest, pos: REST, rot: [0, 180, 0] },
      { t: 3.0, shape: SHAPES.rest, pos: REST, rot: [0, 180, 0] },
    ],
  },
  khvatit: {
    keys: [
      { t: 0, shape: SHAPES.rest, pos: REST, rot: [90, 0, 90] },
      { t: 0.55, shape: SHAPES.open, pos: [0.25, 0.36], rot: [90, 0, 90], touch: 0.9 },
      { t: 2.0, shape: SHAPES.open, pos: [0.25, 0.36], rot: [90, 0, 90], touch: 0.9 },
      { t: 2.5, shape: SHAPES.rest, pos: REST, rot: [90, 0, 90] },
      { t: 3.0, shape: SHAPES.rest, pos: REST, rot: [90, 0, 90] },
    ],
  },
  tualet: {
    keys: [
      { t: 0, shape: SHAPES.rest, pos: REST, rot: [0, -35, 0] },
      { t: 0.6, shape: SHAPES.two, pos: [0.32, 0.1], rot: [0, -35, 22], touch: 0.9 },
      { t: 2.0, shape: SHAPES.two, pos: [0.32, 0.1], rot: [0, -35, 22], touch: 0.9 },
      { t: 2.5, shape: SHAPES.rest, pos: REST, rot: [0, -35, 0] },
      { t: 3.0, shape: SHAPES.rest, pos: REST, rot: [0, -35, 0] },
    ],
  },
  zuby: {
    keys: [
      { t: 0, shape: SHAPES.rest, pos: REST, rot: [0, 180, 0] },
      { t: 0.5, shape: SHAPES.index, pos: [0.12, 0.6], rot: [0, 180, 0], touch: 1 },
      { t: 0.85, shape: SHAPES.index, pos: [-0.1, 0.6], rot: [0, 180, 0], touch: 1 },
      { t: 1.2, shape: SHAPES.index, pos: [0.12, 0.6], rot: [0, 180, 0], touch: 1 },
      { t: 1.55, shape: SHAPES.index, pos: [-0.1, 0.6], rot: [0, 180, 0], touch: 1 },
      { t: 1.9, shape: SHAPES.index, pos: [0.04, 0.6], rot: [0, 180, 0], touch: 1 },
      { t: 2.4, shape: SHAPES.rest, pos: REST, rot: [0, 180, 0] },
      { t: 2.9, shape: SHAPES.rest, pos: REST, rot: [0, 180, 0] },
    ],
  },
  mama: {
    keys: [
      { t: 0, shape: SHAPES.rest, pos: REST, rot: [0, 180, 0] },
      { t: 0.5, shape: SHAPES.open, pos: [0.42, 0.56], rot: [0, 200, 0], touch: 0.6 },
      { t: 1.0, shape: SHAPES.open, pos: [-0.3, 0.5], rot: [0, 150, 0], touch: 1 },
      { t: 1.8, shape: SHAPES.open, pos: [-0.3, 0.5], rot: [0, 150, 0], touch: 1 },
      { t: 2.3, shape: SHAPES.rest, pos: REST, rot: [0, 180, 0] },
      { t: 2.8, shape: SHAPES.rest, pos: REST, rot: [0, 180, 0] },
    ],
  },
  papa: {
    keys: [
      { t: 0, shape: SHAPES.rest, pos: REST, rot: [90, 0, 90] },
      { t: 0.55, shape: SHAPES.open, pos: [0.36, -0.26], rot: [90, 0, 90], touch: 1 },
      { t: 0.95, shape: SHAPES.open, pos: [0.36, -0.26], rot: [90, 0, 90], touch: 1 },
      { t: 1.5, shape: SHAPES.open, pos: [0.3, 0.33], rot: [90, 0, 90], touch: 0.9 },
      { t: 2.0, shape: SHAPES.open, pos: [0.3, 0.33], rot: [90, 0, 90], touch: 0.9 },
      { t: 2.5, shape: SHAPES.rest, pos: REST, rot: [90, 0, 90] },
      { t: 3.0, shape: SHAPES.rest, pos: REST, rot: [90, 0, 90] },
    ],
  },
  liubliu: {
    keys: [
      { t: 0, shape: SHAPES.rest, pos: REST, rot: [0, 180, 0] },
      { t: 0.55, shape: SHAPES.open, pos: [0.05, 0.6], rot: [0, 180, 0], touch: 1 },
      { t: 0.9, shape: SHAPES.open, pos: [0.05, 0.6], rot: [0, 180, 0], touch: 1 },
      { t: 1.5, shape: SHAPES.open, pos: [0.05, 1.08], rot: [0, 180, 0], touch: 1 },
      { t: 2.1, shape: SHAPES.open, pos: [0.05, 1.08], rot: [0, 180, 0], touch: 1 },
      { t: 2.6, shape: SHAPES.rest, pos: REST, rot: [0, 180, 0] },
      { t: 3.1, shape: SHAPES.rest, pos: REST, rot: [0, 180, 0] },
    ],
  },
  strashno: {
    keys: [
      { t: 0, shape: SHAPES.rest, pos: REST, rot: [0, 180, 0] },
      { t: 0.55, shape: SHAPES.claw, pos: [0.1, 0.88], rot: [-25, 180, 0], touch: 1 },
      { t: 2.0, shape: SHAPES.claw, pos: [0.1, 0.88], rot: [-25, 180, 0], touch: 1 },
      { t: 2.5, shape: SHAPES.rest, pos: REST, rot: [0, 180, 0] },
      { t: 3.0, shape: SHAPES.rest, pos: REST, rot: [0, 180, 0] },
    ],
  },
  ia: {
    keys: [
      { t: 0, shape: SHAPES.rest, pos: REST, rot: [60, 180, 0] },
      { t: 0.55, shape: SHAPES.index, pos: [0.1, 1.05], rot: [60, 180, 0], touch: 0.8 },
      { t: 2.0, shape: SHAPES.index, pos: [0.1, 1.05], rot: [60, 180, 0], touch: 0.8 },
      { t: 2.5, shape: SHAPES.rest, pos: REST, rot: [60, 180, 0] },
      { t: 3.0, shape: SHAPES.rest, pos: REST, rot: [60, 180, 0] },
    ],
  },
  ty: {
    keys: [
      { t: 0, shape: SHAPES.rest, pos: REST, rot: [60, 0, 0] },
      { t: 0.55, shape: SHAPES.index, pos: [0.17, 0.62], rot: [60, 0, 0] },
      { t: 2.0, shape: SHAPES.index, pos: [0.17, 0.62], rot: [60, 0, 0] },
      { t: 2.5, shape: SHAPES.rest, pos: REST, rot: [60, 0, 0] },
      { t: 3.0, shape: SHAPES.rest, pos: REST, rot: [60, 0, 0] },
    ],
  },
  ponimat: {
    keys: [
      { t: 0, shape: SHAPES.rest, pos: REST, rot: [0, 180, -25] },
      { t: 0.55, shape: SHAPES.index, pos: [0.42, 0.36], rot: [25, 180, -25], touch: 1 },
      { t: 2.0, shape: SHAPES.index, pos: [0.42, 0.36], rot: [25, 180, -25], touch: 1 },
      { t: 2.5, shape: SHAPES.rest, pos: REST, rot: [0, 180, -25] },
      { t: 3.0, shape: SHAPES.rest, pos: REST, rot: [0, 180, -25] },
    ],
  },
}
