import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { TextInput } from "@/components/ui/TextInput";
import { ApiError, api, jsonOptions } from "../restaurants/api";
import type { AdminRestaurant, Catalog } from "../restaurants/types";
import { statusLabels } from "./admin-labels";

type Fields = "name" | "address" | "latitude" | "longitude" | "budgetMin" | "budgetMax" | "checkedAt" | "phone" | "website";

export function RestaurantEditor({ item, catalog, token }: { item?: AdminRestaurant; catalog: Catalog; token: string }) {
  const [saved, setSaved] = useState(item);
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
          openingHours: field("openingHours"),
          tags: field("tags")?.split(/[,、，\r\n]/).map((tag) => tag.trim()).filter(Boolean) ?? [],
          status, categoryIds: form.getAll("categoryIds"), version: saved?.version,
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
        <TextInput id="admin-tags" name="tags" label="小分類タグ" defaultValue={item?.tags.join("、") ?? ""} maxLength={400}
          helperText="例：ラーメン、豚骨。複数ある場合は読点で区切ります。" error={errors.tags} />
        <div className="field">
          <label className="field__label" htmlFor="admin-opening-hours">営業時間</label>
          <textarea id="admin-opening-hours" name="openingHours" rows={2} maxLength={240}
            placeholder="11:00〜15:00 / 17:00〜21:00" defaultValue={item?.openingHours ?? ""}
            aria-invalid={errors.openingHours ? true : undefined} aria-describedby={errors.openingHours ? "admin-opening-hours-error" : undefined} />
          {errors.openingHours && <span className="field__error" id="admin-opening-hours-error">{errors.openingHours}</span>}
        </div>
        {error && <p role="alert">{error.message}</p>}
        {notice && <p role="status">{notice}</p>}
        <Button type="submit" disabled={busy}>{busy ? "保存中…" : "保存する"}</Button>
      </form>
    </section>
  );
}
