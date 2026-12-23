/** Marmaray'ın denizin altındaki parçası: Sarayburnu'ndan Üsküdar'a. */
export const TUBE: [number, number][] = [[28.9858, 41.0172], [28.9877, 41.0181], [28.9898, 41.0189], [29.009, 41.0248], [29.0106, 41.0252], [29.0122, 41.0255]];
export function underSea(lon: number, lat: number): boolean {
  const [a, b] = [TUBE[0], TUBE[TUBE.length - 1]];
  if (lon < a[0] || lon > b[0]) return false;
  return Math.abs(lat - (a[1] + ((lon - a[0]) / (b[0] - a[0])) * (b[1] - a[1]))) < 0.0028;
}
