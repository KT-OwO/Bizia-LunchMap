export const BIZIA_LATITUDE = 33.882213;
export const BIZIA_LONGITUDE = 130.880622;
export const WALK_METERS_PER_MINUTE = 80;
export const LATITUDE_METERS_SQUARED = 111_195 ** 2;
export const LONGITUDE_METERS_SQUARED = LATITUDE_METERS_SQUARED * Math.cos(BIZIA_LATITUDE * Math.PI / 180) ** 2;
export const walkingLimits = [10, 20, 30];

export function distanceSquared(latitude: number, longitude: number) {
  return (latitude - BIZIA_LATITUDE) ** 2 * LATITUDE_METERS_SQUARED +
    (longitude - BIZIA_LONGITUDE) ** 2 * LONGITUDE_METERS_SQUARED;
}

export function walkingMinutes(latitude: number, longitude: number) {
  return Math.max(1, Math.ceil(Math.sqrt(distanceSquared(latitude, longitude)) / WALK_METERS_PER_MINUTE));
}
