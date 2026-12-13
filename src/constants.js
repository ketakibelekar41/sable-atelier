import { Vector2 } from 'three';

/** Centre of the house footprint on the ground plane (x, z) in model units (metres). */
export const CENTER = new Vector2(2, -5.9);
/** Side length of the square floor-plan sheet (metres). */
export const PLAN_SIZE = 16;
/** Height of the architectural section cut used for the floor plan. */
export const PLAN_CUT = 1.3;
/** House footprint (used to tell "site ground" from "interior floor"). */
export const FOOT = { minX: -4.5, maxX: 8.5, minZ: -12.2, maxZ: 0.5 };
