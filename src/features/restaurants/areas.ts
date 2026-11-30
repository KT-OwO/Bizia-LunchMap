import type { Restaurant, RestaurantArea } from "./types";

export const areaCenters: Record<RestaurantArea, Restaurant["location"]> = {
  小倉駅: [33.8862, 130.8826],
  西小倉駅: [33.8872, 130.8731],
  旦過: [33.8804, 130.8812],
};
export const areaOptions = Object.keys(areaCenters) as RestaurantArea[];
export const categories = ["和食", "洋食", "麺類", "カフェ", "多国籍"];
