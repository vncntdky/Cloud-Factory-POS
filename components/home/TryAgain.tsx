"use client";

// Asks the server for the page again; the button turns while it waits.
import { useRouter } from "next/navigation";
import { useTransition } from "react";

export function TryAgain() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="btn btn--secondary btn--sm"
      aria-busy={pending || undefined}
      disabled={pending}
      onClick={() => start(() => router.refresh())}
    >
      Try again
    </button>
  );
}
