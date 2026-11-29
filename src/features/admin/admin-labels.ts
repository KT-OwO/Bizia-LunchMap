import type { AdminRestaurant } from "../restaurants/types";

export const statusLabels: Record<AdminRestaurant["status"], string> = {
  draft: "下書き",
  published: "公開",
  archived: "非公開・アーカイブ",
};
