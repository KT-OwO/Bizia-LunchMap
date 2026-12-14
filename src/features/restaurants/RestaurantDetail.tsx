import { type ChangeEvent, type FormEvent, type RefObject, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { api, jsonOptions, useApi } from "./api";
import type { PhotoGallery, RestaurantDetailData } from "./types";

export function RestaurantDetail({ item, onRefresh }: { item: RestaurantDetailData; onRefresh: () => void }) {
  const ratingDialogRef = useRef<HTMLDialogElement>(null);
  const averageLabel = item.rating.average?.toFixed(1);
  const averageScore = Number(averageLabel ?? 0);

  function openRating() {
    const dialog = ratingDialogRef.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    const star = dialog.querySelector<HTMLInputElement>('input[name="score"]:checked:not(:disabled)')
      ?? dialog.querySelector<HTMLInputElement>('input[name="score"]:not(:disabled)');
    (star ?? dialog.querySelector<HTMLElement>(".dialog-close"))?.focus();
  }

  return (
    <>
      <div className="dialog-scroll">
        <div className="dialog-hero">{item.category && <p>ジャンル：{item.category}</p>}</div>
        <div className="dialog-content">
          <h2 id="restaurant-dialog-title">{item.name}</h2>
          {item.tags.length > 0 && <ul className="restaurant-detail-tags" aria-label="小分類タグ">
            {item.tags.map((tag) => <li key={tag}>{tag}</li>)}
          </ul>}
          {item.description && <p className="dialog-lead">{item.description}</p>}
          <dl className="detail-list">
            <div><dt>住所</dt><dd>{item.address}</dd></div>
            <div><dt>BIZIAから徒歩</dt><dd>約{item.walkingMinutes}分（直線距離からの概算）</dd></div>
            <div><dt>営業時間</dt><dd className="business-hours-display">{item.openingHours ?? "未確認"}</dd></div>
            {item.phone && <div><dt>電話</dt><dd>{item.phone}</dd></div>}
          </dl>
          <section className="community-section restaurant-rating" aria-labelledby="ratings-heading">
            <div>
              <h3 id="ratings-heading">利用者の評価</h3>
              <p className="restaurant-rating-summary" aria-live="polite">
                <span className="rating-average-stars" aria-hidden="true">
                  {[0, 1, 2, 3, 4].map((index) => {
                    const fill = Math.max(0, Math.min(100, Math.round((averageScore - index) * 100)));
                    return <span className="rating-average-star" key={index}>☆<span style={{ clipPath: `inset(0 ${100 - fill}% 0 0)` }}>★</span></span>;
                  })}
                </span>
                <span>{averageLabel === undefined ? "まだ評価はありません。" : `${averageLabel} / 5（${item.rating.count}件）`}</span>
              </p>
            </div>
            <Button type="button" variant="secondary" size="s" aria-haspopup="dialog" onClick={openRating}>評価</Button>
          </section>
          <FoodPhotoGallery item={item} />
        </div>
      </div>
      <DetailActions item={item} />
      <RatingDialog item={item} onRefresh={onRefresh} dialogRef={ratingDialogRef} />
    </>
  );
}

function DetailActions({ item }: { item: RestaurantDetailData }) {
  const [copyStatus, setCopyStatus] = useState<"copied" | "manual">();
  const shareUrl = new URL("/", window.location.origin);
  shareUrl.searchParams.set("restaurant", item.id);
  const mapsUrl = new URL("https://www.google.com/maps/search/");
  mapsUrl.searchParams.set("api", "1");
  mapsUrl.searchParams.set("query", `${item.name} ${item.address}`);
  if (mapsUrl.href.length > 2048) mapsUrl.searchParams.set("query", item.name);

  async function shareRestaurant() {
    setCopyStatus(undefined);
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: item.name, url: shareUrl.href });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }

    try {
      await navigator.clipboard.writeText(shareUrl.href);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("manual");
    }
  }

  return (
    <footer className="detail-footer">
      <div className="detail-actions">
        <a className="mds--btn mds--btn--secondary mds--btn--s" href={mapsUrl.href} target="_blank" rel="noreferrer">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M13 5h6v6m0-6-8 8m-1-8H7a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3" />
          </svg>
          <span>Google Maps</span>
        </a>
        <Button type="button" variant="secondary" size="s" onClick={shareRestaurant}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="m8.7 10.5 6.6-3.9m-6.6 6.9 6.6 3.9" />
            <circle cx="6" cy="12" r="3" />
            <circle cx="18" cy="5" r="3" />
            <circle cx="18" cy="19" r="3" />
          </svg>
          <span>共有</span>
        </Button>
      </div>
      {copyStatus === "copied" && <p role="status">店舗詳細のリンクをコピーしました。</p>}
      {copyStatus === "manual" && (
        <label className="field">自動コピーできませんでした。下のURLを選んでコピーしてください。
          <input type="text" value={shareUrl.href} readOnly onFocus={(event) => event.currentTarget.select()} />
        </label>
      )}
    </footer>
  );
}

function RatingDialog({ item, onRefresh, dialogRef }: { item: RestaurantDetailData; onRefresh: () => void; dialogRef: RefObject<HTMLDialogElement | null> }) {
  const [score, setScore] = useState(0);
  const [photo, setPhoto] = useState<{ file: File; preview: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [ratingSent, setRatingSent] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState<string>();
  const pressedOutside = useRef(false);

  useEffect(() => {
    if (photo) return () => URL.revokeObjectURL(photo.preview);
  }, [photo]);

  function choosePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    event.currentTarget.value = "";
    if (!file.size || file.size > 5 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("5 MB以下のJPEG・PNG・WebPの写真を選んでください。");
      setPhoto(null);
      return;
    }
    setPhoto({ file, preview: URL.createObjectURL(file) });
    setError(undefined);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !score || (ratingSent && !photo)) return;
    setSaving(true);
    setError(undefined);
    let accepted = ratingSent;
    try {
      if (!accepted) {
        await api(`/api/restaurants/${item.id}/ratings`, jsonOptions("POST", { score }));
        accepted = true;
        setRatingSent(true);
        onRefresh();
      }
      if (photo) {
        await api(`/api/restaurants/${item.id}/photos`, { method: "POST", body: photo.file, headers: { "Content-Type": photo.file.type } });
      }
      setScore(0);
      setPhoto(null);
      setRatingSent(false);
      setComplete(true);
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : "時間をおいて再度お試しください。";
      setError(accepted ? `写真を投稿できませんでした。${message}「評価」を押すと写真だけを再送信できます。` : `評価を投稿できませんでした。${message}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog ref={dialogRef} className="rating-dialog" aria-labelledby="rating-dialog-title"
      onPointerDown={(event) => { pressedOutside.current = event.target === event.currentTarget; }}
      onClick={(event) => {
        if (pressedOutside.current && event.target === event.currentTarget) event.currentTarget.close();
        pressedOutside.current = false;
      }}
      onCancel={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        // Let the browser handle Escape for this modal without closing the store drawer.
        if (event.key === "Escape") event.stopPropagation();
      }}>
      <form className="rating-dialog-panel" onSubmit={submit}>
        <button type="button" className="dialog-close" aria-label="投稿フォームを閉じる" onClick={() => dialogRef.current?.close()} />
        <div className="rating-dialog-content">
          <h2 id="rating-dialog-title">評価・写真の投稿</h2>
          <p>{item.name}</p>
          <fieldset className="rating-stars" disabled={saving || ratingSent}>
            <legend>評価を選ぶ</legend>
            <div>
              {[1, 2, 3, 4, 5].map((value) => (
                <label key={value}>
                  <input type="radio" name="score" value={value} aria-label={`${value} / 5`} checked={score === value}
                    onChange={() => { setScore(value); setComplete(false); }} />
                  <span aria-hidden="true" data-filled={value <= score}>{value <= score ? "★" : "☆"}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="rating-photo">
            <input type="file" id="food-photo" accept="image/jpeg,image/png,image/webp" onChange={choosePhoto} disabled={saving} aria-describedby="food-photo-help" />
            <label htmlFor="food-photo" className="mds--btn mds--btn--secondary mds--btn--s">写真を選択</label>
            <small id="food-photo-help">任意 · JPEG・PNG・WebP、1枚5 MBまで。確認後に公開します。</small>
            {photo && <img src={photo.preview} alt="選択した食事写真のプレビュー" />}
          </div>
        </div>
        <footer className="rating-dialog-footer">
          <Button type="submit" disabled={saving || !score || (ratingSent && !photo)}>{saving ? "送信中…" : "評価"}</Button>
          {(ratingSent || complete) && <p role="status">ありがとうございます</p>}
          {error && <p role="alert">{error}</p>}
        </footer>
      </form>
    </Dialog>
  );
}

function FoodPhotoGallery({ item }: { item: RestaurantDetailData }) {
  const [page, setPage] = useState(1);
  const result = useApi<PhotoGallery>(page > 1 ? `/api/restaurants/${item.id}/photos?page=${page}` : null);
  const gallery = page === 1 ? item : result.data;

  return (
    <section className="food-photo-gallery" aria-label="食事の写真">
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
    </section>
  );
}
