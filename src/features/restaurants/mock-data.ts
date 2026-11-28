import type { Restaurant } from "./types";

const seeds = [
  ["ひなた食堂", "和食", "焼き魚と季節の小鉢を楽しめる、落ち着いた定食店。"], ["麦の音", "麺", "香りのよい出汁と自家製麺が自慢のうどん店。"], ["喫茶つむぎ", "カフェ", "サンドイッチと深煎りコーヒーの小さな喫茶店。"], ["キッチン青空", "洋食", "昔ながらのオムライスと手ごねハンバーグ。"], ["香彩堂", "多国籍", "野菜たっぷりの日替わりアジアンプレート。"], ["旬菜まどか", "和食", "九州の旬の食材を使った日替わり御膳。"], ["パスタ灯", "洋食", "生パスタと季節のソースを気軽に楽しめる店。"], ["中華そば凪", "麺", "すっきりした醤油スープの中華そば。"],
] as const;
const areas = ["博多駅", "祇園", "中洲川端"] as const;

export const restaurants: Restaurant[] = Array.from({ length: 24 }, (_, index) => {
  const seed = seeds[index % seeds.length];
  const area = areas[index % areas.length];
  const number = Math.floor(index / seeds.length) + 1;
  const budgetUnknown = index === 7 || index === 19;
  const hoursUnknown = index === 10 || index === 21;
  return {
    id: `lunch-${String(index + 1).padStart(2, "0")}`,
    name: `${seed[0]}${number > 1 ? ` ${number}号店` : ""}`,
    area,
    address: `福岡市博多区${area} ${index + 1}-${(index % 7) + 1}`,
    category: seed[1],
    budgetMin: budgetUnknown ? null : 700 + (index % 4) * 150,
    budgetMax: budgetUnknown ? null : 1000 + (index % 5) * 200,
    description: seed[2],
    hours: hoursUnknown ? null : index % 4 === 0 ? "11:00–14:30 / 17:30–21:00" : "11:30–15:00",
    checkedAt: `2026-11-${String(3 + (index % 20)).padStart(2, "0")}`,
    website: index % 3 === 0 ? `https://example.com/restaurants/lunch-${index + 1}` : undefined,
    phone: index % 5 === 0 ? "092-000-0000" : undefined,
    x: 10 + ((index * 31) % 78), y: 12 + ((index * 23) % 72),
  };
});

export const categories = ["和食", "洋食", "麺", "カフェ", "多国籍"];
export const areaOptions = ["博多駅", "祇園", "中洲川端"];
