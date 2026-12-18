import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { TextInput } from "@/components/ui/TextInput";
import { ApiError, api, jsonOptions } from "../restaurants/api";
import type { AdminRestaurant, Catalog } from "../restaurants/types";
import { walkingMinutes } from "../restaurants/walking";
import { statusLabels } from "./admin-labels";

type Fields = "name" | "budgetMin" | "budgetMax" | "checkedAt" | "phone" | "website";
type AddressMatch = { label: string; latitude: number; longitude: number };

export function RestaurantEditor({ item, categories, token }: { item?: AdminRestaurant; categories: Catalog["categories"]; token: string }) {
  const [saved, setSaved] = useState(item);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState<Error>();
  const [address, setAddress] = useState(item?.address ?? "");
  const [latitude, setLatitude] = useState(String(item?.latitude ?? ""));
  const [longitude, setLongitude] = useState(String(item?.longitude ?? ""));
  const [lookingUp, setLookingUp] = useState(false);
  const [candidates, setCandidates] = useState<AddressMatch[]>([]);
  const [match, setMatch] = useState<AddressMatch>();
  const [lookupError, setLookupError] = useState("");
  const errors = error instanceof ApiError ? error.fieldErrors ?? {} : {};
  const minutes = latitude && longitude && Math.abs(Number(latitude)) <= 90 && Math.abs(Number(longitude)) <= 180
    ? walkingMinutes(Number(latitude), Number(longitude)) : null;

  function applyMatch(candidate: AddressMatch) {
    setLatitude(String(candidate.latitude));
    setLongitude(String(candidate.longitude));
    setMatch(candidate);
    setCandidates([]);
  }

  async function findCoordinates() {
    if (!address.trim() || lookingUp || busy) return;
    setLookingUp(true);
    setLookupError("");
    setCandidates([]);
    try {
      const matches = await api<AddressMatch[]>("/api/admin/address-lookup", jsonOptions("POST", { address }, token));
      if (matches.length === 1) applyMatch(matches[0]);
      else if (matches.length > 1) setCandidates(matches);
      else setLookupError("小倉北区内の住所が見つかりませんでした。建物名や階数を除いて再検索するか、座標を手入力してください。");
    } catch (caught) {
      setLookupError(caught instanceof ApiError ? caught.message : "住所検索に失敗しました。再試行するか、座標を手入力してください。");
    } finally {
      setLookingUp(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || lookingUp) return;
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
          name: field("name"), address: field("address"), description: field("description"),
          latitude: numberField("latitude"), longitude: numberField("longitude"),
          budgetMin: numberField("budgetMin"), budgetMax: numberField("budgetMax"),
          checkedAt: field("checkedAt"), phone: field("phone"), website: field("website"),
          openingHours: field("openingHours"),
          tags: field("tags")?.split(/[,、，\r\n]/).map((tag) => tag.trim()).filter(Boolean) ?? [],
          status, categoryIds: form.getAll("categoryIds"), version: saved?.version,
        }, token));
      if (!saved) window.history.replaceState(null, "", `/admin/restaurants/${updated.id}/edit`);
      setSaved(updated);
      setMatch(undefined);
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
      <h2>{item ? "店舗を編集" : "店舗を登録"}</h2>
      <form className="admin-form" onSubmit={submit}>
        {input("name", "店名", { maxLength: 120 })}
        <Select id="admin-status" name="status" label="掲載状態" defaultValue={item?.status ?? "draft"}>
          {Object.entries(statusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </Select>
        <TextInput id="admin-address" name="address" label="住所" maxLength={240} value={address} readOnly={lookingUp}
          error={errors.address} onChange={(event) => {
            setAddress(event.target.value);
            setLookupError("");
            setCandidates([]);
            if (match) {
              setMatch(undefined);
              setLatitude("");
              setLongitude("");
            }
          }} />
        {!saved && <>
          <Button type="button" variant="secondary" disabled={!address.trim() || lookingUp || busy} onClick={findCoordinates}>
            {lookingUp ? "住所を検索中…" : "住所から座標を取得"}
          </Button>
          {candidates.length > 0 && <fieldset className="admin-fieldset">
            <legend>該当する住所を選択（地理院地図）</legend>
            <div className="admin-checks">
              {candidates.map((candidate) => <Button key={`${candidate.latitude},${candidate.longitude}`} type="button" variant="secondary"
                disabled={busy} onClick={() => applyMatch(candidate)}>{candidate.label}</Button>)}
            </div>
          </fieldset>}
          {lookupError && <p role="alert">{lookupError}</p>}
          {match && !lookingUp && !lookupError && candidates.length === 0 && <p role="status">
            緯度・経度を入力しました。地理院地図の検索結果は「{match.label}」です。店舗の位置と合っているか確認してください。
          </p>}
        </>}
        <div className="admin-fields">
          <TextInput id="admin-latitude" name="latitude" label="緯度" type="number" step="any" min={-90} max={90} value={latitude}
            readOnly={lookingUp} error={errors.latitude} onChange={(event) => { setLatitude(event.target.value); setMatch(undefined); }} />
          <TextInput id="admin-longitude" name="longitude" label="経度" type="number" step="any" min={-180} max={180} value={longitude}
            readOnly={lookingUp} error={errors.longitude} onChange={(event) => { setLongitude(event.target.value); setMatch(undefined); }} />
        </div>
        <div className="field">
          <label className="field__label" htmlFor="admin-walking-minutes">BIZIAから徒歩（目安）</label>
          <output id="admin-walking-minutes" htmlFor="admin-latitude admin-longitude">
            {minutes === null ? "座標を入力すると自動で計算されます。" : `約${minutes}分（直線距離からの概算）`}
          </output>
        </div>
        <div className="admin-fields">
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
            {categories.map(({ id, name }) => <label key={id}>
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
        <div className="admin-nav">
          <Button type="submit" disabled={busy || lookingUp}>{busy ? "保存中…" : "保存する"}</Button>
          {!item && (
            <>
              <Button type="button" variant="secondary" disabled={!saved || busy || Boolean(error)}
                onClick={() => window.location.assign("/admin/restaurants/new")}>続けて登録</Button>
              <Button type="button" variant="ghost" disabled={busy}
                onClick={() => window.location.assign("/admin/restaurants")}>閉じる</Button>
            </>
          )}
        </div>
      </form>
    </section>
  );
}
