// Opportunity cost: each empty stretch, newest first, as a card: when, batch · days · pesos, and one paragraph
// that says why ("Ordered late …. Then the supplier was slower than usual …" in the same paragraph). Owner: P5.
// The heading and the paragraph come from lib/opportunity.ts (stretchHead, stretchStory).
export type StretchItem = { key: string; when: string; meta: string; story: string; open: boolean };

export function StretchList({ items }: { items: StretchItem[] }) {
  return (
    <ol className="opp-stretches" role="list">
      {items.map((s) => (
        <li key={s.key} className={`card opp-stretch${s.open ? " opp-stretch--open" : ""}`}>
          <h3 className="opp-stretch__when">{s.when}</h3>
          <p className="opp-stretch__meta">{s.meta}</p>
          <p className="opp-stretch__story">{s.story}</p>
        </li>
      ))}
    </ol>
  );
}
