/**
 * A light approximation of the sun's position, used only to animate the landing page without a server.
 * Everything that reports a number to a signed-in user comes from pvlib through the API.
 */
export function sunPosition(lat: number, dayOfYear: number, solarHour: number) {
  const rad = Math.PI / 180
  const decl = 23.45 * rad * Math.sin((2 * Math.PI * (284 + dayOfYear)) / 365)
  const hour = (solarHour - 12) * 15 * rad
  const phi = lat * rad
  const elevation = Math.asin(Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(hour))
  const azimuth = Math.atan2(Math.sin(hour), Math.cos(hour) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi))
  return { elevation: elevation / rad, azimuth: (azimuth / rad + 180 + 360) % 360 }
}

export function interpolate<K extends string>(points: Record<K, number>[], position: number, keys: K[]): Record<K, number> {
  const i = Math.max(0, Math.min(points.length - 1, Math.floor(position)))
  const a = points[i]
  const b = points[Math.min(points.length - 1, i + 1)]
  const t = Math.max(0, Math.min(1, position - i))
  return Object.fromEntries(
    keys.map((k) => {
      let d = b[k] - a[k]
      if (k === 'azimuth') d = ((d + 540) % 360) - 180 // go the short way round north
      return [k, a[k] + d * t]
    }),
  ) as Record<K, number>
}
