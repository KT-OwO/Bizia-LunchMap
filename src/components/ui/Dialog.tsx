"use client";

import { forwardRef, type DialogHTMLAttributes } from "react";

export const Dialog = forwardRef<HTMLDialogElement, DialogHTMLAttributes<HTMLDialogElement>>(function Dialog({ className = "", children, ...props }, ref) {
  return <dialog ref={ref} className={`mds--modal app-dialog ${className}`.trim()} {...props}>{children}</dialog>;
});
