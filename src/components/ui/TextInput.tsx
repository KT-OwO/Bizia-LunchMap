import type { InputHTMLAttributes } from "react";

type Props = InputHTMLAttributes<HTMLInputElement> & { label: string; helperText?: string; error?: string };

export function TextInput({ label, helperText, error, id, ...props }: Props) {
  const helpId = `${id}-help`;
  return <div className="field"><label className="field__label" htmlFor={id}>{label}</label><input className="mds--text-input" id={id} aria-invalid={error ? true : undefined} aria-describedby={(helperText || error) ? helpId : undefined} {...props} />{(helperText || error) && <span className={error ? "field__error" : "field__helper"} id={helpId}>{error ?? helperText}</span>}</div>;
}
