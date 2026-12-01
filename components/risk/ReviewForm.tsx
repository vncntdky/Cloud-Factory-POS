"use client";

// Owner, at the Monday review: how likely a risk the records can't give is (R3 tax, R5 supplier, R6 payout).
// Closed it is one text button under the risk; open, a likelihood, an optional note and "Save likelihood".
// Keeps what was typed when the server says no (lib/use-form-action.ts). Focus follows the form: opening it moves focus
// to "How likely this week"; Cancel puts it back on "Set how likely", so a keyboard or screen-reader user keeps their place.
import { useEffect, useRef, useState } from "react";
import { reviewRisk, type RiskFormState } from "@/app/(staff)/sales/risk/actions";
import { Icon } from "@/components/Icon";
import { likelihoodOptions } from "@/lib/risk";
import { useFormAction } from "@/lib/use-form-action";

export function ReviewForm({
  id,
  title,
  current,
  note,
}: {
  id: string;
  /** The risk's title, for the form's name. */
  title: string;
  /** The likelihood now, in whole percent. */
  current: number;
  /** The owner's last note, to start from. */
  note?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [state, onSubmit, pending] = useFormAction<RiskFormState>(reviewRisk, null);
  const openRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open) openRef.current?.focus();
    wasOpen.current = open;
  }, [open]);
  const sel = `risk-${id}-likelihood`;
  const txt = `risk-${id}-note`;
  if (!open) {
    return (
      <button
        ref={openRef}
        type="button"
        className="text-btn risk-review__open"
        onClick={() => setOpen(true)}
        aria-label={`Set how likely: ${id}`}
      >
        Set how likely
      </button>
    );
  }
  return (
    <form onSubmit={onSubmit} className="stack stack-3 risk-review" aria-label={`How likely: ${id}, ${title}`}>
      <input type="hidden" name="id" value={id} />
      <div className="risk-review__fields">
        <div className="field">
          <label className="field__label" htmlFor={sel}>
            How likely this week
          </label>
          <div className="select-wrap">
            <select
              id={sel}
              name="likelihood"
              className="select"
              defaultValue={String(current)}
              autoFocus
              aria-invalid={state?.field === "likelihood" || undefined}
            >
              {likelihoodOptions(current).map((v) => (
                <option key={v} value={v}>
                  {v}%
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="field">
          <label className="field__label" htmlFor={txt}>
            Note <span className="optional">(optional)</span>
          </label>
          <input
            id={txt}
            name="note"
            className="input"
            maxLength={300}
            defaultValue={note ?? ""}
            aria-invalid={state?.field === "note" || undefined}
          />
        </div>
      </div>
      <p className="field__hint">What you know this week, e.g. what the supplier or the accountant said.</p>
      {state?.error && (
        <p className="field__error" role="alert">
          <Icon name="alert" />
          {state.error}
        </p>
      )}
      <div className="btn-row">
        <button type="submit" className="btn btn--primary btn--sm" disabled={pending} aria-busy={pending || undefined}>
          Save likelihood
        </button>
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen(false)} disabled={pending}>
          Cancel
        </button>
      </div>
    </form>
  );
}
