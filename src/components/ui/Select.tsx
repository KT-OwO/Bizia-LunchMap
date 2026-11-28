import type { SelectHTMLAttributes } from "react";

type Props = SelectHTMLAttributes<HTMLSelectElement> & { label: string };

export function Select({ label, id, children, ...props }: Props) {
  return <div className="field"><label className="field__label" htmlFor={id}>{label}</label><select className="mds--select-input" id={id} {...props}>{children}</select></div>;
}
