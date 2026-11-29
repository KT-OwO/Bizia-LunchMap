import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { TextInput } from "@/components/ui/TextInput";
import { ApiError, api, jsonOptions } from "../restaurants/api";
import type { AdminRestaurant, BusinessDay, Catalog } from "../restaurants/types";
import { statusLabels } from "./admin-labels";

const weekdays = ["日", "月", "火", "水", "木", "金", "土"];
const defaultRange = { opens: 660, closes: 900, nextDay: false };
const clock = (value: number) => `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
const minutes = (value: string) => {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
};

type Fields = "name" | "address" | "latitude" | "longitude" | "budgetMin" | "budgetMax" | "checkedAt" | "phone" | "website";

export function RestaurantEditor({ item, catalog, token }: { item?: AdminRestaurant; catalog: Catalog; token: string }) {
  const [saved, setSaved] = useState(item);
  const [days, setDays] = useState(item?.businessDays ?? []);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState<Error>();
  const errors = error instanceof ApiError ? error.fieldErrors ?? {} : {};

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    function field(key: string) {
      return String(form.get(key) ?? "").trim() || null;
    }
    function numberField(key: string) {
      const value = field(key);
      return value === null ? null : Number(value);
    }
    const status = field("status");
    if (saved?.status === "published" && status !== "published" && !window.confirm("この店舗を非公開にしますか？")) return;
    setBusy(true);
    setNotice("");
    setError(undefined);
    try {
      const updated = await api<AdminRestaurant>(saved ? `/api/admin/restaurants/${saved.id}` : "/api/admin/restaurants",
        jsonOptions(saved ? "PATCH" : "POST", {
          name: field("name"), areaId: field("areaId"), address: field("address"), description: field("description"),
          latitude: numberField("latitude"), longitude: numberField("longitude"),
          budgetMin: numberField("budgetMin"), budgetMax: numberField("budgetMax"),
          checkedAt: field("checkedAt"), phone: field("phone"), website: field("website"),
          status, categoryIds: form.getAll("categoryIds"), businessDays: days, version: saved?.version,
        }, token));
      if (!saved) window.history.replaceState(null, "", `/admin/restaurants/${updated.id}/edit`);
      setSaved(updated);
      setNotice("店舗情報を保存しました。");
    } catch (caught) {
      setError(caught instanceof Error ? caught : new Error("保存に失敗しました。"));
    } finally {
      setBusy(false);
    }
  }

  function updateDay(weekday: number, ranges?: BusinessDay["ranges"]) {
    setDays((previous) => {
      const otherDays = previous.filter((day) => day.weekday !== weekday);
      return ranges ? [...otherDays, { weekday, ranges }] : otherDays;
    });
  }

  function input(name: Fields, label: string, attrs?: { type?: string; maxLength?: number; step?: string; min?: number; max?: number }) {
    return <TextInput key={name} id={`admin-${name}`} name={name} label={label} defaultValue={item?.[name] ?? ""} error={errors[name]} {...attrs} />;
  }

  return (
    <section className="admin-section">
      <h2>{saved ? "店舗を編集" : "店舗を登録"}</h2>
      <form className="admin-form" onSubmit={submit}>
        {input("name", "店名", { maxLength: 120 })}
        <div className="admin-fields">
          <Select id="admin-area" name="areaId" label="エリア" defaultValue={item?.areaId ?? ""} aria-invalid={Boolean(errors.areaId)}>
            <option value="">選択してください</option>
            {catalog.areas.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </Select>
          <Select id="admin-status" name="status" label="掲載状態" defaultValue={item?.status ?? "draft"}>
            {Object.entries(statusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </Select>
        </div>
        {errors.areaId && <p className="field__error">{errors.areaId}</p>}
        {input("address", "住所", { maxLength: 240 })}
        <div className="admin-fields">
          {input("latitude", "緯度", { type: "number", step: "any", min: -90, max: 90 })}
          {input("longitude", "経度", { type: "number", step: "any", min: -180, max: 180 })}
          {input("budgetMin", "ランチ予算の下限（円）", { type: "number", step: "1", min: 0 })}
          {input("budgetMax", "ランチ予算の上限（円）", { type: "number", step: "1", min: 0 })}
          {input("checkedAt", "情報確認日", { type: "date" })}
          {input("phone", "電話", { type: "tel", maxLength: 40 })}
        </div>
        {input("website", "公式サイト", { type: "url", maxLength: 500 })}
        <div className="field">
          <label className="field__label" htmlFor="admin-description">説明</label>
          <textarea id="admin-description" name="description" defaultValue={item?.description ?? ""} rows={4} maxLength={3000} />
          {errors.description && <span className="field__error">{errors.description}</span>}
        </div>
        <fieldset className="admin-fieldset">
          <legend>ジャンル</legend>
          <div className="admin-checks">
            {catalog.categories.map(({ id, name }) => <label key={id}>
              <input type="checkbox" name="categoryIds" value={id} defaultChecked={item?.categoryIds.includes(id)} /> {name}
            </label>)}
          </div>
          {errors.categoryIds && <p className="field__error">{errors.categoryIds}</p>}
        </fieldset>
        <fieldset className="admin-fieldset">
          <legend>営業時間（日本時間）</legend>
          {weekdays.map((name, weekday) => <HoursEditor key={weekday} name={name} ranges={days.find((day) => day.weekday === weekday)?.ranges}
            onChange={(ranges) => updateDay(weekday, ranges)} />)}
          {errors.businessDays && <p className="field__error">{errors.businessDays}</p>}
        </fieldset>
        {error && <p role="alert">{error.message}</p>}
        {notice && <p role="status">{notice}</p>}
        <Button type="submit" disabled={busy}>{busy ? "保存中…" : "保存する"}</Button>
      </form>
    </section>
  );
}

function HoursEditor({ name, ranges, onChange }: {
  name: string;
  ranges?: BusinessDay["ranges"];
  onChange: (ranges?: BusinessDay["ranges"]) => void;
}) {
  const status = !ranges ? "unknown" : ranges.length ? "open" : "closed";
  return (
    <fieldset className="hours-row">
      <legend>{name}曜日</legend>
      <select className="mds--select-input" aria-label={`${name}曜日の営業状況`} value={status} onChange={(event) => {
        switch (event.target.value) {
          case "open": onChange([defaultRange]); break;
          case "closed": onChange([]); break;
          default: onChange(undefined); break;
        }
      }}>
        <option value="unknown">未確認</option><option value="closed">定休日</option><option value="open">営業</option>
      </select>
      {ranges?.map((range, index) => {
        function change(key: "opens" | "closes" | "nextDay", value: number | boolean) {
          onChange(ranges?.map((current, offset) => offset === index ? { ...current, [key]: value } : current));
        }
        return (
          <div className="hours-range" key={index}>
            <label>開店 <input type="time" required value={clock(range.opens)} onChange={(event) => change("opens", minutes(event.target.value))} /></label>
            <label>閉店 <input type="time" required value={clock(range.closes)} onChange={(event) => change("closes", minutes(event.target.value))} /></label>
            <label><input type="checkbox" checked={range.nextDay} onChange={(event) => change("nextDay", event.target.checked)} /> 翌日</label>
            {ranges.length > 1 && <Button type="button" size="s" variant="ghost" onClick={() => onChange(ranges.filter((_, offset) => offset !== index))}>時間帯を削除</Button>}
          </div>
        );
      })}
      {ranges && ranges.length > 0 && ranges.length < 6 &&
        <Button type="button" variant="ghost" size="s" onClick={() => onChange([...ranges, { opens: 1020, closes: 1260, nextDay: false }])}>時間帯を追加</Button>}
    </fieldset>
  );
}
