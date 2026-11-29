import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { api, apiFetch, jsonOptions, useApi } from "../restaurants/api";

type Photo = { id: string; restaurantId: string; restaurantName: string; status: "pending" | "published"; createdAt: string };
type Rating = { id: string; restaurantId: string; restaurantName: string; score: number; visible: 0 | 1; createdAt: string };
type View = "pending" | "published" | "ratings";

export function Moderation({ token }: { token: string }) {
  const [view, setView] = useState<View>("pending");
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  const [busy, setBusy] = useState<string>();
  const photos = useApi<Photo[]>(view === "ratings" ? null : `/api/admin/photos?status=${view}`, undefined, token);
  const ratings = useApi<Rating[]>(view === "ratings" ? "/api/admin/ratings" : null, undefined, token);
  const current = view === "ratings" ? ratings : photos;

  async function save(path: string, id: string, payload: Record<string, string | boolean>) {
    if (busy) return;
    setBusy(id);
    setMessage(undefined);
    try {
      await api(path, jsonOptions("PATCH", payload, token));
      current.reload();
      setMessage({ text: "投稿の状態を更新しました。" });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "更新できませんでした。", error: true });
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <section className="admin-section">
      <h2>投稿管理</h2>
      <div className="admin-nav" role="group" aria-label="投稿を絞り込む">
        {([{ key: "pending", label: "確認待ちの写真" }, { key: "published", label: "公開中の写真" }, { key: "ratings", label: "評価" }] as const).map(({ key, label }) => (
          <Button key={key} type="button" size="s" aria-pressed={view === key} variant={view === key ? "primary" : "secondary"}
            onClick={() => { setMessage(undefined); setView(key); }} disabled={Boolean(busy)}>{label}</Button>
        ))}
      </div>
      {message && <p role={message.error ? "alert" : "status"}>{message.text}</p>}
      {current.loading && <p role="status">投稿を読み込んでいます…</p>}
      {current.error && <p role="alert">{current.error.message} <Button type="button" onClick={current.reload}>再試行</Button></p>}
      {current.data?.length === 0 && <p>該当する投稿はありません。</p>}
      {view === "ratings" ? (
        <ul className="admin-list">
          {ratings.data?.map((item) => <li key={item.id}>
            <span>{item.restaurantName} · {item.score} / 5 · {item.visible ? "公開" : "非公開"}</span>
            <Button type="button" size="s" variant="secondary" disabled={Boolean(busy)}
              onClick={() => save(`/api/admin/ratings/${item.id}`, item.id, { visible: !item.visible })}>
              {item.visible ? "非公開にする" : "公開する"}
            </Button>
          </li>)}
        </ul>
      ) : (
        <ul className="admin-photo-grid">
          {photos.data?.map((item) => <li key={item.id}>
            <PhotoPreview id={item.id} name={item.restaurantName} token={token} />
            <p>{item.restaurantName}</p>
            <div className="admin-nav">
              {item.status === "pending" && <Button type="button" size="s" disabled={Boolean(busy)}
                onClick={() => save(`/api/admin/photos/${item.id}`, item.id, { status: "published" })}>公開する</Button>}
              <Button type="button" size="s" variant="secondary" disabled={Boolean(busy)} onClick={() => {
                if (window.confirm("この写真を非公開にして削除しますか？")) void save(`/api/admin/photos/${item.id}`, item.id, { status: "rejected" });
              }}>{item.status === "pending" ? "掲載しない" : "削除する"}</Button>
            </div>
          </li>)}
        </ul>
      )}
    </section>
  );
}

function PhotoPreview({ id, name, token }: { id: string; name: string; token: string }) {
  const [source, setSource] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    apiFetch(`/api/admin/photos/${id}`, {
      signal: controller.signal,
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    }).then((response) => response.blob()).then((blob) => {
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setSource(objectUrl);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id, token]);
  if (failed) return <p>写真を読み込めませんでした。</p>;
  return source ? <img src={source} alt={`${name}の投稿写真`} /> : <p>写真を読み込んでいます…</p>;
}
