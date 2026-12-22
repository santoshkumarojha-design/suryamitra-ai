import type { Rect } from './types'

export type HouseSpec = {
  length: number
  width: number
  floors: number
  height: number
  roofType: 'flat' | 'sloped'
  roofTilt: number
  orientation: number
}

/** The stair room found on most RCC terraces. Sent to the layout service too, so panels avoid it. */
export function stairRoom(length: number, width: number): Rect | null {
  if (length < 6 || width < 5) return null
  const w = Math.min(2.8, length * 0.28)
  const d = Math.min(2.6, width * 0.32)
  return { x: -length / 2 + w / 2, y: -width / 2 + d / 2, width: w, depth: d }
}
