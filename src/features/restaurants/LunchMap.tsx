"use client";

import { type FormEvent, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Select } from "@/components/ui/Select";
import { TextInput } from "@/components/ui/TextInput";
import { ApiError, useApi } from "./api";
import { areaOptions, categories } from "./areas";
import { MapPanel } from "./MapPanel";
import { RestaurantDetail } from "./RestaurantDetail";
import { budgetLabel } from "./search";
import type { Bounds, Nearby, RestaurantDetailData, RestaurantPage, RestaurantSummary, SearchFilters } from "./types";

const noRestaurants: RestaurantSummary[] = [];
const SEARCH_CHANGE = "lunchmap:searchchange";
const documentScope = window.performance.timeOrigin;

function subscribeToSearch(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  window.addEventListener(SEARCH_CHANGE, onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(SEARCH_CHANGE, onChange);
  };
}

function getSearch() {
  const state = window.history.state;
  const storedSearch = state?.lunchMapDocument === documentScope && typeof state.lunchMapSearch === "string" ? state.lunchMapSearch : "";
  return window.location.search || storedSearch;
}

function getServerSearch() {
  return "";
}

function paramsToFilters(params: URLSearchParams): SearchFilters {
  return {
    area: areaOptions.find((area) => area === params.get("area")) ?? "",
    q: params.get("q") ?? "",
    category: params.get("category") === "麺" ? "麺類" : params.get("category") ?? "",
    maxBudget: params.get("maxBudget") ?? "",
    sort: params.get("sort") ?? "name",
  };
}

export function LunchMap() {
  const search = useSyncExternalStore(subscribeToSearch, getSearch, getServerSearch);
  const searchParams = useMemo(() => new URLSearchParams(search), [search]);
  const browsingSearch = useMemo(() => {
    const params = new URLSearchParams(search);
    params.delete("restaurant");
    return params.toString();
  }, [search]);
  const filters = useMemo(() => paramsToFilters(new URLSearchParams(browsingSearch)), [browsingSearch]);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const modalEntry = useRef<string | null>(null);
  const [nearby, setNearby] = useState<Nearby>();
  const [locationMessage, setLocationMessage] = useState("");
  const [locating, setLocating] = useState(false);

  const requestParams = new URLSearchParams(browsingSearch);
  requestParams.delete("view");
  const results = useApi<RestaurantPage>(`/api/restaurants${nearby ? "/nearby" : ""}?${requestParams}`, nearby && JSON.stringify(nearby));
  const pageItems = results.data?.items ?? noRestaurants;
  const page = results.data?.page ?? 1;
  const pageCount = results.data ? Math.ceil(results.data.total / results.data.pageSize) : 0;
  const selectedId = searchParams.get("restaurant");
  const detail = useApi<RestaurantDetailData>(selectedId ? `/api/restaurants/${encodeURIComponent(selectedId)}` : null);
  const selected = detail.data ?? pageItems.find((item) => item.id === selectedId);
  const view = searchParams.get("view") === "list" ? "list" : "map";

  function navigate(updates: Record<string, string | null>, method: "push" | "replace" = "push", modalToken?: string) {
    const params = new URLSearchParams(getSearch());
    const previousSearch = params.toString();
    Object.entries(updates).forEach(([key, value]) => value ? params.set(key, value) : params.delete(key));
    const url = params.size ? `/?${params.toString()}` : "/";
    // Closing detail may leave the list and filter state in history at the bare top URL.
    if (url === window.location.pathname + window.location.search && params.toString() === previousSearch) return;
    const previousState = window.history.state;
    const state = modalToken ? {
      lunchMapModal: modalToken,
      lunchMapFromTop: method === "replace"
        ? previousState?.lunchMapModal === modalToken && previousState.lunchMapFromTop
        : window.location.pathname === "/" && !window.location.search,
    } : null;
    if (method === "push") window.history.pushState(state, "", url);
    else window.history.replaceState(state, "", url);
    window.dispatchEvent(new Event(SEARCH_CHANGE));
  }

  function openRestaurant(item: RestaurantSummary, trigger: HTMLElement) {
    triggerRef.current = trigger;
    modalEntry.current ??= String(window.performance.timeOrigin);
    navigate({ restaurant: item.id }, selectedId ? "replace" : "push", modalEntry.current);
  }

  function searchNearby() {
    if (!navigator.geolocation) {
      setLocationMessage("このブラウザーでは現在地を取得できません。");
      return;
    }
    setLocating(true);
    setLocationMessage("現在地を取得中です。");
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      setNearby({ latitude: coords.latitude, longitude: coords.longitude, radius: 1000 });
      setLocationMessage("現在地から約1 kmの店舗を検索しています。");
      setLocating(false);
      navigate({ area: null, bounds: null, page: null, sort: "distance" });
    }, (error) => {
      setLocating(false);
      setLocationMessage(error.code === 1 ? "現在地の利用が許可されませんでした。エリアを選んで検索できます。" : "現在地を取得できませんでした。もう一度お試しください。");
    }, { timeout: 8000, maximumAge: 30_000 });
  }

  function searchBounds(bounds: Bounds) {
    setNearby(undefined);
    setLocationMessage("");
    navigate({ bounds: bounds.map((value) => value.toFixed(7)).join(","), area: null, sort: filters.sort === "distance" ? null : filters.sort, page: null, view: "list" });
  }

  function clearSearch() {
    setNearby(undefined);
    setLocationMessage("");
    navigate({ area: null, q: null, category: null, maxBudget: null, sort: null, page: null, bounds: null });
  }

  function closeRestaurant() {
    if (!selectedId) return;
    const state = window.history.state;
    if (modalEntry.current && state?.lunchMapModal === modalEntry.current && state.lunchMapFromTop) {
      window.history.back();
    } else {
      // Keep the visible results and map view when the address returns to the top page.
      window.history.replaceState(browsingSearch ? { lunchMapSearch: browsingSearch, lunchMapDocument: documentScope } : null, "", "/");
      window.dispatchEvent(new Event(SEARCH_CHANGE));
    }
  }

  const dismissOnEscape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === "Escape" && !event.defaultPrevented) {
      event.preventDefault();
      closeRestaurant();
    }
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (selectedId) {
      if (!dialog.open) dialog.show();
      window.addEventListener("keydown", dismissOnEscape);
      return () => window.removeEventListener("keydown", dismissOnEscape);
    } else if (!selectedId && dialog.open) {
      dialog.close();
      const focusTarget = triggerRef.current?.isConnected ? triggerRef.current : document.querySelector<HTMLElement>("#results-heading");
      focusTarget?.focus({ preventScroll: true });
    }
  }, [selectedId]);

  return (
    <div className="app-shell" data-detail-open={selectedId ? "" : undefined}>
      <main className="map-workspace" data-view={view}>
        <div className="map-sidebar">
          <header className="site-header">
            <h1 className="brand-heading">
              <a className="brand" href="/" aria-label="Bizia LunchMap ホーム">
                <span className="brand__mark" aria-hidden="true">B</span>
                <span>Bizia <strong>LunchMap</strong><small>北九州市小倉北区</small></span>
              </a>
            </h1>
            <div className="view-switch" role="group" aria-label="表示切り替え">
              <Button type="button" size="s" variant={view === "map" ? "secondary" : "ghost"} aria-pressed={view === "map"} onClick={() => navigate({ view: null }, "replace")}>地図</Button>
              <Button type="button" size="s" variant={view === "list" ? "secondary" : "ghost"} aria-pressed={view === "list"} onClick={() => navigate({ view: "list" }, "replace")}>一覧</Button>
            </div>
          </header>

          <div className="sidebar-content">
            <SearchPanel key={JSON.stringify([filters, Boolean(nearby)])} filters={filters} navigate={navigate} nearby={Boolean(nearby)}
              locating={locating} locationMessage={locationMessage} onNearby={searchNearby} onClearNearby={() => {
                setNearby(undefined);
                setLocationMessage("");
                navigate({ sort: filters.sort === "distance" ? null : filters.sort, page: null });
              }} />
            <div className="results-toolbar">
              <h2 id="results-heading" tabIndex={-1}>検索結果 <span aria-live="polite">{results.data && `${results.data.total}件`}</span></h2>
              {searchParams.has("bounds") && <Button type="button" size="s" variant="ghost" onClick={() => navigate({ bounds: null, page: null })}>範囲を解除</Button>}
            </div>
            <section className="restaurant-list" aria-labelledby="results-heading">
              {results.loading ? <p role="status">店舗を読み込んでいます…</p> : results.error ? (
                <div className="empty-state"><p role="alert">{results.error.message}</p><Button type="button" onClick={results.reload}>再試行</Button></div>
              ) : pageItems.length ? pageItems.map((item) => (
                <RestaurantCard key={item.id} item={item} selected={item.id === selectedId} onOpen={openRestaurant} />
              )) : (
                <div className="empty-state">
                  <h3>条件に合うお店がありません</h3>
                  <p>エリアや予算を広げるか、キーワードを短くしてお試しください。</p>
                  {(browsingSearch || nearby) && <Button type="button" variant="secondary" onClick={clearSearch}>条件をクリア</Button>}
                </div>
              )}
              {pageCount > 1 && (
                <nav className="pagination" aria-label="検索結果のページ">
                  <Button type="button" variant="ghost" disabled={page <= 1} onClick={() => navigate({ page: String(page - 1) })}>前へ</Button>
                  <span>{page} / {pageCount}ページ</span>
                  <Button type="button" variant="ghost" disabled={page >= pageCount} onClick={() => navigate({ page: String(page + 1) })}>次へ</Button>
                </nav>
              )}
            </section>
          </div>
        </div>
        <MapPanel items={pageItems} area={filters.area} selected={selected} nearby={nearby} dialogRef={dialogRef} onOpen={openRestaurant} onSearchBounds={searchBounds} />
      </main>

      <Dialog ref={dialogRef} className="restaurant-drawer" aria-labelledby="restaurant-dialog-title" onCancel={(event) => { event.preventDefault(); closeRestaurant(); }}>
        <div className="dialog-card">
          <button type="button" className="dialog-close" aria-label="詳細を閉じる" onClick={closeRestaurant} autoFocus />
          {detail.data ? <RestaurantDetail key={detail.data.id} item={detail.data} onRefresh={detail.reload} /> : (
            <div className="dialog-error">
              <h2 id="restaurant-dialog-title">{selected?.name ?? "店舗詳細"}</h2>
              {detail.loading && <p role="status">店舗詳細を読み込んでいます…</p>}
              {detail.error && <p role="alert">{detail.error.message}</p>}
              {detail.error && !(detail.error instanceof ApiError && detail.error.status === 404) && <Button type="button" onClick={detail.reload}>再試行</Button>}
            </div>
          )}
        </div>
      </Dialog>
    </div>
  );
}
function SearchPanel({ filters, navigate, nearby, locating, locationMessage, onNearby, onClearNearby }: {
  filters: SearchFilters;
  navigate: (updates: Record<string, string | null>) => void;
  nearby: boolean;
  locating: boolean;
  locationMessage: string;
  onNearby: () => void;
  onClearNearby: () => void;
}) {
  const [draft, setDraft] = useState({ ...filters, sort: !nearby && filters.sort === "distance" ? "name" : filters.sort });

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    navigate({ ...draft, page: null });
  }

  return (
    <form className="search-panel" onSubmit={submitSearch} aria-label="ランチ検索条件">
      <TextInput label="店名・キーワード" id="query" type="search" maxLength={120} placeholder="うどん、定食など" value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} />
      <div className="filter-fields">
        <Select label="エリア" id="area" value={draft.area} onChange={(e) => setDraft({ ...draft, area: e.target.value })}>
          <option value="">小倉北区全体</option>
          {areaOptions.map((area) => <option key={area}>{area}</option>)}
        </Select>
        <Select label="ジャンル" id="category" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })}>
          <option value="">すべて</option>
          {categories.map((category) => <option key={category}>{category}</option>)}
        </Select>
        <Select label="予算上限" id="max-budget" value={draft.maxBudget} onChange={(e) => setDraft({ ...draft, maxBudget: e.target.value })}>
          <option value="">指定なし</option><option value="1000">1,000円</option><option value="1400">1,400円</option><option value="1800">1,800円</option>
        </Select>
        <Select label="並び順" id="sort" value={draft.sort} onChange={(e) => setDraft({ ...draft, sort: e.target.value })}>
          <option value="name">店名順</option><option value="budget">予算が低い順</option>
          {nearby && <option value="distance">現在地に近い順</option>}
        </Select>
      </div>
      <Button type="submit" className="search-submit">検索する</Button>
      <Button type="button" variant="secondary" onClick={nearby ? onClearNearby : onNearby} disabled={locating}>
        {nearby ? "現在地の検索を解除" : "現在地の近くを検索"}
      </Button>
      {locationMessage && <p className="search-message" role="status">{locationMessage}</p>}
    </form>
  );
}

function RestaurantCard({ item, selected, onOpen }: { item: RestaurantSummary; selected: boolean; onOpen: (item: RestaurantSummary, trigger: HTMLElement) => void }) {
  return (
    <article className="restaurant-card">
      <button type="button" className={`restaurant-card__button ${selected ? "is-selected" : ""}`} onClick={(event) => onOpen(item, event.currentTarget)}>
        <span className="restaurant-card__category">{item.category.split(" / ")[0] || "店舗"}</span>
        <span className="restaurant-card__info"><strong>{item.name}</strong><small>{item.area} · {budgetLabel(item)}</small></span>
        <span className="restaurant-card__arrow" aria-hidden="true">›</span>
      </button>
    </article>
  );
}
