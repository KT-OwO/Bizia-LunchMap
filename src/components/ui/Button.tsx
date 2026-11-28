import type { ButtonHTMLAttributes } from "react";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "tertiary" | "ghost";
  size?: "s" | "m" | "l";
};

export function Button({ variant = "primary", size = "m", className = "", ...props }: Props) {
  return <button className={`mds--btn mds--btn--${variant} mds--btn--${size} ${className}`.trim()} {...props} />;
}
