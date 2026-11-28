"use client";

import { useId, useState } from "react";
import { Button } from "./Button";

export function Disclosure({ label, children }: { label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return <div className="disclosure"><Button type="button" variant="ghost" size="s" aria-expanded={open} aria-controls={id} onClick={() => setOpen((value) => !value)}>{open ? "条件を閉じる" : label}</Button><div id={id} hidden={!open} className="disclosure__content">{children}</div></div>;
}
