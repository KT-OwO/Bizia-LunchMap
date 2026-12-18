import { type ChangeEvent, type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { api, jsonOptions, useApi } from "./api";
import { posts, useCachedDetail } from "./detail-cache";
import { DetailHeader } from "./DetailHeader";
import { REVIEW_MAX_LENGTH, type PhotoGallery, type RestaurantInfo, type ReviewPage } from "./types";

type PostMode = "review" | "photo";

export function RestaurantDetail({ item }: { item: RestaurantInfo }) {
  const [activeSection, setActiveSection] = useState<PostMode>("photo");
  const [postMode, setPostMode] = useState<PostMode>();
  const [photoPage, setPhotoPage] = useState(1);
  const [reviewPage, setReviewPage] = useState(1);

  return (
    <>
      <DetailHeader item={item} />
      <DetailScroll>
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
          <div className="community-section">
            <div className="community-heading">
              <div className="community-menu" role="group" aria-label="掲載済みの投稿の表示切り替え">
                <Button id="photos-menu" type="button" size="s"
                  aria-pressed={activeSection === "photo"} variant={activeSection === "photo" ? "primary" : "secondary"}
                  onClick={() => setActiveSection("photo")}>写真</Button>
                <Button id="reviews-menu" type="button" size="s"
                  aria-pressed={activeSection === "review"} variant={activeSection === "review" ? "primary" : "secondary"}
                  onClick={() => setActiveSection("review")}>口コミ</Button>
              </div>
              <Button type="button" variant="secondary" size="s" aria-haspopup="dialog" onClick={() => setPostMode(activeSection)}>
                {activeSection === "photo" ? "写真を投稿" : "口コミを書く"}
              </Button>
            </div>
            {activeSection === "photo" ? <FoodPhotoGallery item={item} page={photoPage} setPage={setPhotoPage} />
              : <RestaurantReviews item={item} page={reviewPage} setPage={setReviewPage} />}
          </div>
        </div>
      </DetailScroll>
      <DetailActions item={item} />
      {postMode && <PostDialog item={item} mode={postMode} onClose={() => setPostMode(undefined)} />}
    </>
  );
}

function DetailScroll({ children }: { children: ReactNode }) {
  const mouse = useRef<{ x: number; y: number; scrollTop: number } | null>(null);

  function stopDrag() {
    mouse.current = null;
  }

  return (
    <div className="dialog-scroll" id="restaurant-detail-content"
      onPointerDown={(event) => {
        if (event.pointerType !== "mouse" || event.button !== 0 || event.shiftKey) return;
        if (event.target === event.currentTarget || (event.target as Element).closest("a, button, input, textarea, select")) return;
        mouse.current = { x: event.clientX, y: event.clientY, scrollTop: event.currentTarget.scrollTop };
      }}
      onPointerMove={(event) => {
        const start = mouse.current;
        if (!start || event.pointerType !== "mouse" || !(event.buttons & 1)) return;
        const panel = event.currentTarget;
        const dy = event.clientY - start.y;
        if (!panel.hasPointerCapture(event.pointerId)) {
          // Leave horizontal drags to the browser for selecting text.
          const dx = event.clientX - start.x;
          if (Math.max(Math.abs(dx), Math.abs(dy)) < 5) return;
          if (Math.abs(dx) > Math.abs(dy)) return stopDrag();
          panel.setPointerCapture(event.pointerId);
        }
        window.getSelection()?.removeAllRanges();
        panel.scrollTop = start.scrollTop - dy;
      }}
      onPointerUp={stopDrag} onPointerCancel={stopDrag} onPointerLeave={stopDrag} onLostPointerCapture={stopDrag}>
      {children}
    </div>
  );
}

function DetailActions({ item }: { item: RestaurantInfo }) {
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

function PostDialog({ item, mode, onClose }: { item: RestaurantInfo; mode: PostMode; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [body, setBody] = useState("");
  const [photo, setPhoto] = useState<{ file: File; preview: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState<string>();
  const pressedOutside = useRef(false);
  const canSubmit = mode === "review" ? Boolean(body.trim()) : photo !== null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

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
    if (saving || complete || !canSubmit) return;
    setSaving(true);
    setError(undefined);
    try {
      if (mode === "review") {
        await api(`/api/restaurants/${item.id}/reviews`, jsonOptions("POST", { body: body.trim() }));
      } else if (photo) {
        await api(`/api/restaurants/${item.id}/photos`, { method: "POST", body: photo.file, headers: { "Content-Type": photo.file.type } });
      }
      setComplete(true);
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : "時間をおいて再度お試しください。";
      setError(message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog ref={dialogRef} className="post-dialog" aria-labelledby="post-dialog-title" onClose={onClose}
      onPointerDown={(event) => { pressedOutside.current = event.target === event.currentTarget; }}
      onClick={(event) => {
        if (!saving && pressedOutside.current && event.target === event.currentTarget) event.currentTarget.close();
        pressedOutside.current = false;
      }}
      onCancel={(event) => { event.stopPropagation(); if (saving) event.preventDefault(); }}
      onKeyDown={(event) => {
        // Let the browser handle Escape for this modal without closing the store drawer.
        if (event.key === "Escape") event.stopPropagation();
      }}>
      <form className="post-dialog-panel" onSubmit={submit}>
        <button type="button" className="dialog-close" aria-label="投稿フォームを閉じる" disabled={saving} onClick={() => dialogRef.current?.close()} />
        <div className="post-dialog-content">
          <h2 id="post-dialog-title">{mode === "review" ? "口コミの投稿" : "食事写真の投稿"}</h2>
          <p>{item.name}</p>
          {complete ? <p role="status">投稿を受け付けました。運営の確認後に公開されます。</p> : mode === "review" ? (
            <div className="field">
              <label className="field__label" htmlFor="review-body">口コミ本文</label>
              <textarea id="review-body" rows={5} maxLength={REVIEW_MAX_LENGTH} autoFocus value={body} disabled={saving}
                aria-describedby="review-body-help" onChange={(event) => setBody(event.target.value)} />
              <small id="review-body-help">{REVIEW_MAX_LENGTH}文字まで。確認後に公開します。</small>
            </div>
          ) : (
            <div className="post-photo">
              <input type="file" id="food-photo" accept="image/jpeg,image/png,image/webp" onChange={choosePhoto} disabled={saving} aria-describedby="food-photo-help" />
              <label htmlFor="food-photo" className="mds--btn mds--btn--secondary mds--btn--s">写真を選択</label>
              <small id="food-photo-help">JPEG・PNG・WebP、1枚5 MBまで。確認後に公開します。</small>
              {photo && <img src={photo.preview} alt="選択した食事写真のプレビュー" />}
            </div>
          )}
        </div>
        <footer className="post-dialog-footer">
          {complete ? <Button type="button" onClick={() => dialogRef.current?.close()}>閉じる</Button>
            : <Button type="submit" disabled={saving || !canSubmit}>{saving ? "送信中…" : "投稿する"}</Button>}
          {error && <p role="alert">{error}</p>}
        </footer>
      </form>
    </Dialog>
  );
}

type PublishedPostsProps = { item: RestaurantInfo; page: number; setPage: (page: number) => void };

function RestaurantReviews({ item, page, setPage }: PublishedPostsProps) {
  const first = useCachedDetail(posts, page === 1 ? item.id : null);
  const later = useApi<ReviewPage>(page > 1 ? `/api/restaurants/${item.id}/reviews?page=${page}` : null);
  const result = page === 1 ? first : later;
  const data = result.data;

  return (
    <section aria-labelledby="reviews-menu">
      {result.loading && <p role="status">口コミを読み込んでいます…</p>}
      {result.error && <p role="alert">{result.error.message} <Button type="button" size="s" onClick={result.reload}>再試行</Button></p>}
      {data && (data.reviews.length ? <ul className="review-list">
        {data.reviews.map((review) => <li key={review.id}><p className="review-body">{review.body}</p></li>)}
      </ul> : <p>まだ公開された口コミはありません。</p>)}
      {data && (data.reviewPage > 1 || data.reviewTotal > data.reviewPageSize) && (
        <nav className="pagination" aria-label="口コミのページ">
          <Button type="button" size="s" variant="ghost" disabled={data.reviewPage <= 1} onClick={() => setPage(data.reviewPage - 1)}>前へ</Button>
          <span>{data.reviewPage} / {Math.ceil(data.reviewTotal / data.reviewPageSize)}</span>
          <Button type="button" size="s" variant="ghost" disabled={data.reviewPage >= Math.ceil(data.reviewTotal / data.reviewPageSize)}
            onClick={() => setPage(data.reviewPage + 1)}>次へ</Button>
        </nav>
      )}
    </section>
  );
}

function FoodPhotoGallery({ item, page, setPage }: PublishedPostsProps) {
  const first = useCachedDetail(posts, page === 1 ? item.id : null);
  const later = useApi<PhotoGallery>(page > 1 ? `/api/restaurants/${item.id}/photos?page=${page}` : null);
  const result = page === 1 ? first : later;
  const gallery = result.data;

  return (
    <section aria-labelledby="photos-menu">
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
