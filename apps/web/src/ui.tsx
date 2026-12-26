import { useEffect, useRef, type ReactNode } from "react";

export type Tone = "neutral" | "brand" | "amber" | "success" | "danger" | "violet";
const TONE: Record<Tone, string> = {
  neutral: "bg-surface-2 text-muted",
  brand: "bg-brand-weak text-brand-ink",
  amber: "bg-amber-weak text-amber-ink",
  success: "bg-success-weak text-success-ink",
  danger: "bg-danger-weak text-danger-ink",
  violet: "bg-violet-weak text-violet-ink",
};
export const Chip = ({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) => (
  <span
    className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${TONE[tone]}`}
  >
    {children}
  </span>
);
export const Card = ({
  title,
  aside,
  children,
  className = "",
}: {
  title?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) => (
  <section className={`rounded-w-lg border border-border bg-surface p-5 ${className}`}>
    {title && (
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-brand text-lg font-semibold">{title}</h2>
        {aside}
      </div>
    )}
    {children}
  </section>
);
export const Stat = ({
  label,
  value,
  note,
  tone = "brand",
}: {
  label: string;
  value: ReactNode;
  note?: string;
  tone?: Tone;
}) => (
  <div className={`rounded-w-lg p-4 ${TONE[tone]}`}>
    <div className="text-sm">{label}</div>
    <div className="font-brand text-3xl font-semibold tabular-nums">{value}</div>
    {note && <div className="mt-0.5 text-xs">{note}</div>}
  </div>
);
export const Button = ({
  kind = "primary",
  className = "",
  ...p
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: "primary" | "quiet" }) => (
  <button
    type="button"
    {...p}
    className={`inline-flex min-h-10 items-center justify-center rounded-w px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${kind === "primary" ? "bg-brand text-brand-fg hover:brightness-110" : "border border-border bg-surface text-fg hover:bg-surface-2"} ${className}`}
  />
);
export const Field = ({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) => (
  <label className="block text-sm font-medium">
    {label}
    <div className="mt-1 font-normal">{children}</div>
    {hint && <span className="mt-1 block text-xs font-normal text-muted">{hint}</span>}
  </label>
);
export const inputClass =
  "w-full min-h-10 rounded-w border border-border bg-surface px-3 py-2 text-sm text-fg placeholder:text-muted";
export const Failure = ({ error }: { error: Error | null }) =>
  error ? (
    <p role="alert" className="rounded-w bg-danger-weak px-3 py-2 text-sm text-danger-ink">
      {error.message}
    </p>
  ) : null;
export const Empty = ({ children }: { children: ReactNode }) => (
  <p className="py-6 text-center text-sm text-muted">{children}</p>
);
export function Loading({ of }: { of: { isPending: boolean; error: Error | null } }) {
  return of.error ? (
    <Failure error={of.error} />
  ) : of.isPending ? (
    <p className="py-10 text-center text-sm text-muted">Đang tải…</p>
  ) : null;
}
export function Drawer({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (typeof d.showModal === "function") d.showModal();
    else d.setAttribute("open", "");
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current.close()}
      className="m-0 ml-auto h-full max-h-none w-full max-w-lg overflow-y-auto border-l border-border bg-surface p-6 text-fg backdrop:bg-black/40"
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <h2 className="break-words font-brand text-lg font-semibold">{title}</h2>
        <Button kind="quiet" onClick={onClose}>
          Đóng
        </Button>
      </div>
      {children}
    </dialog>
  );
}
