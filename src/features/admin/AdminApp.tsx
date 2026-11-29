import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/Button";
import { TextInput } from "@/components/ui/TextInput";
import { Select } from "@/components/ui/Select";
import { ApiError, useApi } from "../restaurants/api";
import type { AdminRestaurant, Catalog } from "../restaurants/types";
import { RestaurantEditor } from "./RestaurantEditor";
import { Moderation } from "./Moderation";
import { statusLabels } from "./admin-labels";

const tokenKey = "lunchmap-local-admin-token";
const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);

export default function AdminApp() {
  const [token, setToken] = useState(() => isLocal ? sessionStorage.getItem(tokenKey) ?? "" : "");
  const session = useApi<{ authorized: boolean }>("/api/admin/session", undefined, token);
  const path = window.location.pathname.replace(/\/$/, "");

  function saveToken(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = String(new FormData(event.currentTarget).get("token") ?? "").trim();
    sessionStorage.setItem(tokenKey, input);
    if (token === input) session.reload();
    else setToken(input);
  }

  function logoutLocal() {
    sessionStorage.removeItem(tokenKey);
    setToken("");
  }

  return (
    <main className="admin-shell">
      <header className="admin-header">
        <h1>Bizia LunchMap 管理</h1>
        <a href="/">公開地図へ</a>
      </header>
      {session.loading && <p role="status">管理者認証を確認しています…</p>}
      {session.error && (
        <section className="admin-section">
          <h2>管理者ログイン</h2>
          <p role="alert">{session.error.message}</p>
          {isLocal ? (
            <form className="admin-form" onSubmit={saveToken}>
              <TextInput id="admin-token" label="ローカル管理トークン" name="token" type="password" autoComplete="off" required />
              <Button type="submit">ログイン</Button>
            </form>
          ) : !(session.error instanceof ApiError && session.error.status === 403) && (
            <a href="/admin/restaurants">Cloudflare Accessで認証する</a>
          )}
        </section>
      )}
      {session.data?.authorized && (
        <>
          <nav className="admin-nav" aria-label="管理メニュー">
            <a href="/admin/restaurants">店舗一覧</a>
            <a href="/admin/restaurants/new">店舗登録</a>
            <a href="/admin/posts">投稿管理</a>
            {token && <Button type="button" size="s" variant="ghost" onClick={logoutLocal}>ログアウト</Button>}
          </nav>
          {path === "/admin/posts" ? <Moderation token={token} /> :
            path === "/admin/restaurants/new" ? <EditRoute token={token} /> :
            path.startsWith("/admin/restaurants/") && path.endsWith("/edit") ? <EditRoute token={token} id={path.split("/")[3]} /> :
            <AdminRestaurantList token={token} />}
        </>
      )}
    </main>
  );
}

type Row = Pick<AdminRestaurant, "id" | "name" | "status" | "version">;

function AdminRestaurantList({ token }: { token: string }) {
  const [filters, setFilters] = useState("");
  const result = useApi<Row[]>(`/api/admin/restaurants?${filters}`, undefined, token);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setFilters(new URLSearchParams({ q: String(values.get("q") ?? ""), status: String(values.get("status") ?? "") }).toString());
  }
  return (
    <section className="admin-section">
      <h2>店舗一覧</h2>
      <form className="admin-search" onSubmit={submit}>
        <TextInput id="admin-q" label="店名" name="q" type="search" maxLength={120} />
        <Select id="admin-filter-status" label="掲載状態" name="status">
          <option value="">すべて</option>
          {Object.entries(statusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </Select>
        <Button type="submit">検索</Button>
      </form>
      {result.loading && <p role="status">一覧を読み込んでいます…</p>}
      {result.error && <p role="alert">{result.error.message} <Button type="button" onClick={result.reload}>再試行</Button></p>}
      {result.data && (result.data.length ? <ul className="admin-list">
        {result.data.map((item) => <li key={item.id}>
          <a href={`/admin/restaurants/${item.id}/edit`}>{item.name || "名称未入力"}</a>
          <span>{statusLabels[item.status]}</span>
        </li>)}
      </ul> : <p>該当する店舗がありません。</p>)}
    </section>
  );
}

function EditRoute({ id, token }: { id?: string; token: string }) {
  const detail = useApi<AdminRestaurant>(id ? `/api/admin/restaurants/${encodeURIComponent(id)}` : null, undefined, token);
  const areas = useApi<Catalog["areas"]>("/api/areas");
  const categories = useApi<Catalog["categories"]>("/api/categories");
  const error = detail.error ?? areas.error ?? categories.error;
  if (error) return <p role="alert">{error.message} <Button type="button" onClick={() => { detail.reload(); areas.reload(); categories.reload(); }}>再試行</Button></p>;
  if (detail.loading || !areas.data || !categories.data) return <p role="status">編集画面を読み込んでいます…</p>;
  return <RestaurantEditor item={detail.data} catalog={{ areas: areas.data, categories: categories.data }} token={token} />;
}
