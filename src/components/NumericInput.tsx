"use client";

import { useState, type CSSProperties } from "react";

export interface NumericInputProps {
  id?: string;
  ariaLabel?: string;
  value: number;
  min: number;
  max?: number;
  step?: number;
  allowDecimal?: boolean;
  placeholder?: string;
  className?: string;
  style?: CSSProperties;
  onCommit: (next: number) => void;
}

function parseNumericValue(raw: string, allowDecimal: boolean): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return null;
  }
  if (allowDecimal) {
    const normalized = trimmed.replace(",", ".");
    // Jangan commit saat pengguna baru mengetik pemisah desimal di akhir (mis. "0." atau "1,")
    if (/[.,]$/.test(trimmed) || !/^-?\d+(?:\.\d+)?$/.test(normalized)) {
      return null;
    }
    const parsed = Number.parseFloat(normalized);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (!/^-?\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Input angka dengan draft lokal selama fokus agar user dapat menghapus & mengetik ulang tanpa nilai langsung meloncat. */
export function NumericInput({
  id,
  ariaLabel,
  value,
  min,
  max,
  step,
  allowDecimal = false,
  placeholder,
  className,
  style,
  onCommit,
}: NumericInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const displayValue = draft !== null ? draft : String(value);

  return (
    <input
      id={id}
      aria-label={ariaLabel}
      type={allowDecimal ? "text" : "number"}
      inputMode={allowDecimal ? "decimal" : "numeric"}
      min={allowDecimal ? undefined : min}
      max={allowDecimal ? undefined : max}
      step={allowDecimal ? undefined : step}
      value={displayValue}
      placeholder={placeholder}
      style={style}
      onFocus={() => setDraft(String(value))}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const parsed = parseNumericValue(raw, allowDecimal);
        if (parsed !== null && parsed >= min && (max === undefined || parsed <= max)) {
          onCommit(parsed);
        }
      }}
      onBlur={() => {
        if (draft !== null) {
          const normalized = allowDecimal ? draft.trim().replace(",", ".") : draft.trim();
          const parsed = allowDecimal
            ? Number.parseFloat(normalized)
            : Number.parseInt(normalized, 10);
          if (
            normalized !== "" &&
            Number.isFinite(parsed) &&
            parsed >= min &&
            (max === undefined || parsed <= max)
          ) {
            if (parsed !== value) {
              onCommit(parsed);
            }
          }
          setDraft(null);
        }
      }}
      className={className}
    />
  );
}
