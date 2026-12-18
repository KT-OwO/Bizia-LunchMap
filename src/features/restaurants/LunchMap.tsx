"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Select } from "@/components/ui/Select";
import { TextInput } from "@/components/ui/TextInput";
import { ApiError, useApi } from "./api";
import { categories } from "./categories";
import { details, prefetchRestaurants, useCachedDetail } from "./detail-cache";
import { MapPanel } from "./MapPanel";
import { RestaurantDetail } from "./RestaurantDetail";
import { budgetLabel } from "./search";
import type { RestaurantPage, RestaurantSummary, SearchFilters } from "./types";
import { walkingLimits } from "./walking";

const noRestaurants: RestaurantSummary[] = [];
const budgetLimits = [1000, 1500, 2000];
const SEARCH_CHANGE = "lunchmap:searchchange";
const documentScope = window.performance.timeOrigin;
const mobileLayout = window.matchMedia("(max-width: 720px)");

function subscribeToLayout(onChange: () => void) {
  mobileLayout.addEventListener("change", onChange);
  return () => mobileLayout.removeEventListener("change", onChange);
}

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
  const minutes = Number(params.get("maxWalkMinutes"));
  const budget = Number(params.get("maxBudget"));
  const sort = params.get("sort");
  return {
    maxWalkMinutes: walkingLimits.includes(minutes) ? String(minutes) : "",
    q: params.get("q") ?? "",
    category: params.get("category") === "麺" ? "麺類" : params.get("category") ?? "",
    maxBudget: budgetLimits.includes(budget) ? String(budget) : "",
    sort: sort === "budget" || sort === "distance" ? sort : "name",
  };
}

export function LunchMap() {
  const isMobile = useSyncExternalStore(subscribeToLayout, () => mobileLayout.matches);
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
  const requestParams = new URLSearchParams(browsingSearch);
  requestParams.delete("view");
  requestParams.delete("area");
  if (!filters.maxWalkMinutes) requestParams.delete("maxWalkMinutes");
  if (!filters.maxBudget) requestParams.delete("maxBudget");
  if (filters.sort === "name") requestParams.delete("sort");
  const results = useApi<RestaurantPage>(`/api/restaurants?${requestParams}`, { delay: filters.q ? 250 : 0 });
  const pageItems = results.data?.items ?? noRestaurants;
  const page = results.data?.page ?? 1;
  const pageCount = results.data ? Math.ceil(results.data.total / results.data.pageSize) : 0;
  const selectedId = searchParams.get("restaurant");
  useEffect(prefetchRestaurants, []);
  const detail = useCachedDetail(details, selectedId);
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

  function changeFilter(key: keyof SearchFilters, value: string) {
    if (value === filters[key]) return;
    navigate({ [key]: value, area: null, page: null }, key === "q" ? "replace" : "push");
  }

  function clearSearch() {
    navigate({ area: null, maxWalkMinutes: null, q: null, category: null, maxBudget: null, sort: null, page: null, bounds: null });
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
              <Button type="button" size="s" variant={view === "map" ? "secondary" : "ghost"} aria-pressed={view === "map"} onClick={() => navigate({ view: null }, "replace")}>
                <svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
                  <path fill="none" d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15" />
                </svg>
                地図
              </Button>
              <Button type="button" size="s" variant={view === "list" ? "secondary" : "ghost"} aria-pressed={view === "list"} onClick={() => navigate({ view: "list" }, "replace")}>
                <svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <circle fill="none" cx="10.5" cy="10.5" r="7.5" />
                  <path d="m16 16 5 5" />
                </svg>
                検索
              </Button>
            </div>
          </header>

          <div className="sidebar-content">
            <SearchPanel filters={filters} onChange={changeFilter} />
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
                  <p>徒歩分数や予算の条件を変えるか、キーワードを短くしてお試しください。</p>
                  {requestParams.size > 0 && <Button type="button" variant="secondary" onClick={clearSearch}>条件をクリア</Button>}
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
        <MapPanel items={pageItems} selected={selected} dialogRef={dialogRef} onOpen={openRestaurant}
          inert={isMobile && !!selectedId} />
      </main>

      <Dialog ref={dialogRef} className="restaurant-drawer" aria-labelledby="restaurant-dialog-title" onCancel={(event) => { event.preventDefault(); closeRestaurant(); }}>
        <div className="dialog-card">
          <button type="button" className="dialog-close" aria-label="詳細を閉じる" onClick={closeRestaurant} autoFocus />
          {detail.data ? <RestaurantDetail key={detail.data.id} item={detail.data} /> : (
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
function SearchPanel({ filters, onChange }: {
  filters: SearchFilters;
  onChange: (key: keyof SearchFilters, value: string) => void;
}) {
  const [composingQuery, setComposingQuery] = useState<string | null>(null);
  const isComposing = useRef(false);

  return (
    <div className="search-panel" role="search" aria-label="ランチ検索条件">
      <TextInput label="店名・キーワード" id="query" type="search" maxLength={120} placeholder="うどん、定食など"
        value={composingQuery ?? filters.q}
        onCompositionStart={(e) => {
          isComposing.current = true;
          setComposingQuery(e.currentTarget.value);
        }}
        onCompositionEnd={(e) => {
          isComposing.current = false;
          setComposingQuery(null);
          onChange("q", e.currentTarget.value);
        }}
        onChange={(e) => {
          if (isComposing.current) setComposingQuery(e.currentTarget.value);
          else onChange("q", e.currentTarget.value);
        }} />
      <div className="filter-fields">
        <Select label="BIZIAから徒歩（目安）" id="max-walk-minutes" value={filters.maxWalkMinutes} onChange={(e) => onChange("maxWalkMinutes", e.target.value)}>
          <option value="">指定なし</option>
          {walkingLimits.map((minutes) => <option key={minutes} value={minutes}>{minutes}分以内</option>)}
        </Select>
        <Select label="ジャンル" id="category" value={filters.category} onChange={(e) => onChange("category", e.target.value)}>
          <option value="">すべて</option>
          {categories.map((category) => <option key={category}>{category}</option>)}
        </Select>
        <Select label="予算上限" id="max-budget" value={filters.maxBudget} onChange={(e) => onChange("maxBudget", e.target.value)}>
          <option value="">指定なし</option>
          {budgetLimits.map((budget) => <option key={budget} value={budget}>{budget.toLocaleString("ja-JP")}円</option>)}
        </Select>
        <Select label="並び順" id="sort" value={filters.sort} onChange={(e) => onChange("sort", e.target.value)}>
          <option value="name">店名順</option>
          <option value="budget">予算が低い順</option>
          <option value="distance">距離が近い順</option>
        </Select>
      </div>
    </div>
  );
}

function RestaurantCard({ item, selected, onOpen }: { item: RestaurantSummary; selected: boolean; onOpen: (item: RestaurantSummary, trigger: HTMLElement) => void }) {
  return (
    <article className="restaurant-card">
      <button type="button" className={`restaurant-card__button ${selected ? "is-selected" : ""}`} onClick={(event) => onOpen(item, event.currentTarget)}>
        <span className="restaurant-card__category">{item.category.split(" / ")[0] || "店舗"}</span>
        <span className="restaurant-card__info"><strong>{item.name}</strong><small>BIZIAから徒歩約{item.walkingMinutes}分 · {budgetLabel(item)}</small></span>
        <span className="restaurant-card__arrow" aria-hidden="true">›</span>
      </button>
    </article>
  );
}
