import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { api, jsonOptions, useApi } from "./api";
import { budgetLabel } from "./search";
import type { PhotoGallery, RestaurantDetailData } from "./types";

export function RestaurantDetail({ item, onRefresh }: { item: RestaurantDetailData; onRefresh: () => void }) {
  return (
    <>
      <div className="dialog-hero"><p>{[item.area, item.category].filter(Boolean).join(" · ")}</p></div>
      <div className="dialog-content">
        <h2 id="restaurant-dialog-title">{item.name}</h2>
        {item.description && <p className="dialog-lead">{item.description}</p>}
        <dl className="detail-list">
          <div><dt>住所</dt><dd>{item.address}</dd></div>
          <div><dt>ランチ予算</dt><dd>{budgetLabel(item)}</dd></div>
          <div><dt>営業時間</dt><dd className="business-hours-display">{item.hours ?? "未確認（来店前にご確認ください）"}</dd></div>
          {item.phone && <div><dt>電話</dt><dd>{item.phone}</dd></div>}
          <div><dt>情報確認日</dt><dd>{item.checkedAt}</dd></div>
        </dl>
        {item.website && <a className="mds--link" href={item.website} target="_blank" rel="noreferrer">公式サイトを開く ↗</a>}
        <Ratings item={item} onRefresh={onRefresh} />
        <FoodPhotos item={item} />
      </div>
    </>
  );
}

type Status = { text: string; error?: boolean };

function Ratings({ item, onRefresh }: { item: RestaurantDetailData; onRefresh: () => void }) {
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<Status>();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    const score = Number(new FormData(form).get("score"));
    setSaving(true);
    setMessage(undefined);
    try {
      await api(`/api/restaurants/${item.id}/ratings`, jsonOptions("POST", { score }));
      form.reset();
      setMessage({ text: "評価を投稿しました。" });
      onRefresh();
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "評価を投稿できませんでした。", error: true });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="community-section" aria-labelledby="ratings-heading">
      <h3 id="ratings-heading">利用者の評価</h3>
      <p aria-live="polite">{item.rating.average === null ? "まだ評価はありません。" : `${item.rating.average.toFixed(1)} / 5（${item.rating.count}件）`}</p>
      <form className="community-form" onSubmit={submit}>
        <Select id="rating-score" label="評価を選ぶ" name="score" required defaultValue="">
          <option value="">1〜5を選択</option>
          {[5, 4, 3, 2, 1].map((score) => <option key={score} value={score}>{score} / 5</option>)}
        </Select>
        <Button type="submit" size="s" disabled={saving}>{saving ? "投稿中…" : "評価を投稿"}</Button>
      </form>
      {message && <p role={message.error ? "alert" : "status"}>{message.text}</p>}
    </section>
  );
}

function FoodPhotos({ item }: { item: RestaurantDetailData }) {
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<Status>();
  const [page, setPage] = useState(1);
  const result = useApi<PhotoGallery>(page > 1 ? `/api/restaurants/${item.id}/photos?page=${page}` : null);
  const gallery = page === 1 ? item : result.data;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    const file = new FormData(form).get("photo");
    if (!(file instanceof File) || !file.size || file.size > 5 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setMessage({ text: "5 MB以下のJPEG・PNG・WebPの写真を選んでください。", error: true });
      return;
    }
    setSaving(true);
    setMessage(undefined);
    try {
      await api(`/api/restaurants/${item.id}/photos`, { method: "POST", body: file, headers: { "Content-Type": file.type } });
      form.reset();
      setMessage({ text: "写真を受け付けました。確認後に公開されます。" });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "写真を投稿できませんでした。", error: true });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="community-section" aria-labelledby="photos-heading">
      <h3 id="photos-heading">食事の写真</h3>
      {result.loading && <p role="status">写真を読み込んでいます…</p>}
      {result.error && <p role="alert">{result.error.message} <Button type="button" size="s" onClick={result.reload}>再試行</Button></p>}
      {gallery && (gallery.photos.length ? <ul className="food-photo-grid">
        {gallery.photos.map((photo, index) => <li key={photo.id}>
          <a href={photo.url} target="_blank" rel="noreferrer">
            <img src={photo.url} alt={`${item.name}の投稿写真 ${index + 1}`} loading="lazy" />
          </a>
        </li>)}
      </ul> : <p>まだ公開された写真はありません。</p>)}
      {gallery && gallery.photoTotal > gallery.photoPageSize && (
        <nav className="pagination" aria-label="食事写真のページ">
          <Button type="button" size="s" variant="ghost" disabled={gallery.photoPage <= 1} onClick={() => setPage(gallery.photoPage - 1)}>前の写真</Button>
          <span>{gallery.photoPage} / {Math.ceil(gallery.photoTotal / gallery.photoPageSize)}</span>
          <Button type="button" size="s" variant="ghost" disabled={gallery.photoPage >= Math.ceil(gallery.photoTotal / gallery.photoPageSize)}
            onClick={() => setPage(gallery.photoPage + 1)}>次の写真</Button>
        </nav>
      )}
      <form className="community-form" onSubmit={submit}>
        <div className="field">
          <label className="field__label" htmlFor="food-photo">食事の写真を選ぶ</label>
          <input type="file" id="food-photo" name="photo" accept="image/jpeg,image/png,image/webp" required aria-describedby="food-photo-help" />
          <small id="food-photo-help">JPEG・PNG・WebP、1枚5 MBまで。確認後に公開します。</small>
        </div>
        <Button type="submit" size="s" disabled={saving}>{saving ? "送信中…" : "写真を投稿"}</Button>
      </form>
      {message && <p role={message.error ? "alert" : "status"}>{message.text}</p>}
    </section>
  );
}
