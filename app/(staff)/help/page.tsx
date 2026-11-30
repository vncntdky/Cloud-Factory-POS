// Help: the app handbook (screens in pictures, words, what to do when something looks wrong), the shop's SOPs,
// and Planning (owner and manager: how the app plans the next batch and reads what empty shelves and risks
// cost). Everyone; staff only see what applies to them. Content lives in lib/help.ts.
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { LinkPending } from "@/components/LinkPending";
import { Main } from "@/components/Main";
import { Topbar } from "@/components/Topbar";
import { requireActiveStaff } from "@/lib/auth";
import {
  GOLDEN_RULES,
  PICTURES,
  PLANNING,
  PROBLEMS,
  SCREENS,
  SOPS,
  WHO_DOES_WHAT,
  WORDS,
  type PlanPart,
  type Sop,
  type Step,
} from "@/lib/help";
import { ragChipClass, ragLabel, type Rag } from "@/lib/report-status";

export const dynamic = "force-dynamic";

function Steps({ steps }: { steps: Step[] }) {
  return (
    <ol className="help-steps">
      {steps.map((s, i) =>
        typeof s === "string" ? (
          <li key={i}>{s}</li>
        ) : (
          <li key={i}>
            {s.text}
            <ul>
              {s.sub.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </li>
        ),
      )}
    </ol>
  );
}

/** One part of a Planning topic: its paragraphs, steps and table, in that order. */
function PlanPartView({ part }: { part: PlanPart }) {
  const head = part.table?.head ?? [];
  return (
    <div className="stack stack-2">
      {part.title && <h3 className="help-sop__part">{part.title}</h3>}
      {part.text?.map((t) => <p key={t}>{t}</p>)}
      {part.steps && <Steps steps={part.steps} />}
      {part.table && (
        <div className="table-wrap">
          <table className="table table--stack" role="table">
            <thead role="rowgroup">
              <tr role="row">
                {head.map((h, i) => (
                  <th key={h} scope="col" role="columnheader">
                    {i === 0 ? h : <span className={ragChipClass(RAGS[i - 1])}>{h}</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody role="rowgroup">
              {part.table.rows.map((r) => (
                <tr key={r[0]} role="row">
                  {r.map((c, i) => (
                    <td key={i} role="cell" data-label={i === 0 ? "" : head[i]} className={i === 0 ? "cell-primary" : undefined}>
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** The Colours table's columns after "What": green, amber, red. */
const RAGS: Rag[] = ["green", "amber", "red"];

function roleChip(sop: Sop) {
  if (sop.roles.length === 3) return "Everyone";
  if (sop.roles.length === 1) return "Owner";
  return "Owner & manager";
}

export default async function HelpPage({ searchParams }: { searchParams: Promise<{ tab?: string; sop?: string; topic?: string }> }) {
  const { profile } = await requireActiveStaff();
  const sp = await searchParams;
  const manager = profile.role !== "cashier";
  // Planning is for owners and managers; staff asking for it get the handbook.
  const tab = sp.tab === "sops" ? "sops" : sp.tab === "planning" && manager ? "planning" : "guide";
  const openSop = Number(sp.sop) || null;
  const openTopic = sp.topic ?? null;
  // Managers see every procedure (owner-only ones are marked Owner); staff see the ones they do.
  const sops = manager ? SOPS : SOPS.filter((s) => s.roles.includes(profile.role));
  const sopHref = (no: number) => `/help?tab=sops&sop=${no}#sop-${no}`;
  const canSee = (x: { managers?: boolean }) => manager || !x.managers;

  return (
    <>
      <Topbar title="Help" />
      <Main>
        <div className="stack stack-6 narrow help">
          <nav className="segmented" aria-label="Help">
            <Link className="segmented__option" style={{ position: "relative" }} href="/help" aria-current={tab === "guide" ? "page" : undefined}>
              Handbook
              <LinkPending />
            </Link>
            <Link className="segmented__option" style={{ position: "relative" }} href="/help?tab=sops" aria-current={tab === "sops" ? "page" : undefined}>
              SOPs
              <LinkPending />
            </Link>
            {manager && (
              <Link
                className="segmented__option"
                style={{ position: "relative" }}
                href="/help?tab=planning"
                aria-current={tab === "planning" ? "page" : undefined}
              >
                Planning
                <LinkPending />
              </Link>
            )}
          </nav>

          {tab === "planning" ? (
            <>
              <p className="t-sm muted">
                How the app plans the next batch, and how to read what empty shelves and risks cost: Restock → Next batch, and
                Sales → Finance → Scorecard, Opportunity cost and Risk. Figures dated 30 Nov 2026 are examples; the pages show
                today&apos;s.
              </p>
              <section className="stack stack-2" aria-labelledby="plan-t">
                <h2 className="eyebrow" id="plan-t">
                  Planning and risk
                </h2>
                {PLANNING.map((t) => (
                  <details key={t.id} className="cat" id={t.id} open={openTopic === t.id}>
                    <summary className="cat__head">
                      <span className="cat__main">
                        <span className="cat__name">{t.title}</span>
                      </span>
                      <Icon name="chevron-down" className="cat__chevron" />
                    </summary>
                    <div className="help-sop stack">
                      {t.id === "plan-colours" && (
                        <p className="cluster" aria-label="The three statuses">
                          {RAGS.map((r) => (
                            <span key={r} className={ragChipClass(r)}>
                              {ragLabel(r)}
                            </span>
                          ))}
                        </p>
                      )}
                      {t.parts.map((p, i) => (
                        <PlanPartView key={i} part={p} />
                      ))}
                      {t.href && (
                        <Link className="text-btn" style={{ position: "relative" }} href={t.href}>
                          {t.open}
                          <Icon name="chevron-right" />
                          <LinkPending />
                        </Link>
                      )}
                    </div>
                  </details>
                ))}
              </section>
            </>
          ) : tab === "guide" ? (
            <>
              <p className="t-sm muted">
                What each screen is for, the words the app uses, and what to do when something looks wrong. Step-by-step tasks
                are under <Link href="/help?tab=sops">SOPs</Link>
                {manager ? (
                  <>
                    ; how the app plans the next batch and reads risks is under <Link href="/help?tab=planning">Planning</Link>.
                  </>
                ) : (
                  "."
                )}
              </p>

              <section className="stack stack-2" aria-labelledby="pics-t">
                <h2 className="eyebrow" id="pics-t">
                  The app in pictures
                </h2>
                <p className="t-sm muted">Sample products shown. The red numbers match the steps.</p>
                {PICTURES.filter(canSee).map((p) => (
                  <details key={p.id} className="cat" id={p.id}>
                    <summary className="cat__head">
                      <span className="cat__main">
                        <span className="cat__name">{p.title}</span>
                        <span className="cat__meta">SOP {p.sop}</span>
                      </span>
                      <Icon name="chevron-down" className="cat__chevron" />
                    </summary>
                    <div className="help-pic">
                      <img src={p.img} alt={p.alt} width={390} height={844} loading="lazy" decoding="async" />
                      <div className="stack stack-2">
                        <Steps steps={p.steps} />
                        <Link className="text-btn" href={sopHref(p.sop)}>
                          Full steps: SOP {p.sop}
                        </Link>
                      </div>
                    </div>
                  </details>
                ))}
              </section>

              <section className="card card--flush" aria-labelledby="screens-t">
                <div className="card__head">
                  <h2 className="card__title" id="screens-t">
                    The screens
                  </h2>
                </div>
                <ul className="list list--plain" role="list">
                  {SCREENS.filter(canSee).map((s) => (
                    <li key={s.href}>
                      <Link className="list-row" href={s.href}>
                        <span className="list-row__main">
                          <span className="list-row__title">
                            <span>{s.screen}</span>
                          </span>
                          <span className="list-row__meta">{s.what}</span>
                          <span className="t-caption muted">{s.who}</span>
                        </span>
                        <Icon name="chevron-right" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="card stack" aria-labelledby="words-t">
                <h2 className="card__title" id="words-t">
                  Words the app uses
                </h2>
                <dl className="help-words">
                  {WORDS.filter(canSee).map((w) => (
                    <div key={w.word}>
                      <dt>{w.word}</dt>
                      <dd>{w.meaning}</dd>
                    </div>
                  ))}
                </dl>
              </section>

              <section className="card stack" aria-labelledby="wrong-t">
                <h2 className="card__title" id="wrong-t">
                  When something looks wrong
                </h2>
                <dl className="help-words">
                  {PROBLEMS.filter(canSee).map((p) => (
                    <div key={p.see}>
                      <dt>{p.see}</dt>
                      <dd>{p.doThis}</dd>
                    </div>
                  ))}
                </dl>
                <p className="t-sm muted">
                  Anything not covered here: write down what you tapped and what the screen said, and tell the owner the same
                  day.
                </p>
              </section>
            </>
          ) : (
            <>
              <section className="card stack" aria-labelledby="rules-t">
                <h2 className="card__title" id="rules-t">
                  Golden rules
                </h2>
                <ol className="help-steps">
                  {GOLDEN_RULES.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ol>
              </section>

              {manager && (
                <section className="card card--flush" aria-labelledby="who-t">
                  <div className="card__head">
                    <h2 className="card__title" id="who-t">
                      Who does what
                    </h2>
                  </div>
                  <div className="table-wrap help-who">
                    <table className="table">
                      <thead>
                        <tr>
                          <th scope="col">Task</th>
                          <th scope="col">Owner</th>
                          <th scope="col">Manager</th>
                          <th scope="col">Staff</th>
                        </tr>
                      </thead>
                      <tbody>
                        {WHO_DOES_WHAT.map((r) => (
                          <tr key={r.task}>
                            <td>{r.task}</td>
                            {[r.owner, r.manager, r.staff].map((ok, i) => (
                              <td key={i} className="help-who__mark">
                                {ok ? <Icon name="check" size={18} /> : <span className="muted">–</span>}
                                <span className="sr-only">{ok ? "Yes" : "No"}</span>
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              <section className="stack stack-2" aria-labelledby="sops-t">
                <h2 className="eyebrow" id="sops-t">
                  {manager ? "All procedures" : "Your procedures"}
                </h2>
                {sops.map((s) => (
                  <details key={s.no} className="cat" id={`sop-${s.no}`} open={openSop === s.no}>
                    <summary className="cat__head">
                      <span className="cat__main">
                        <span className="cat__name">
                          SOP {s.no}: {s.title}
                        </span>
                        <span className="cat__meta">{roleChip(s)}</span>
                      </span>
                      <Icon name="chevron-down" className="cat__chevron" />
                    </summary>
                    <div className="help-sop stack">
                      <p className="t-sm">
                        <strong>Who:</strong> {s.who} <strong>When:</strong> {s.when}
                      </p>
                      {s.parts.map((p, i) => (
                        <div key={i} className="stack stack-2">
                          {p.title && <h3 className="help-sop__part">{p.title}</h3>}
                          <Steps steps={p.steps} />
                        </div>
                      ))}
                      {s.notes?.map((n) => (
                        <p key={n.label} className="t-sm">
                          <strong>{n.label}:</strong> {n.text}
                        </p>
                      ))}
                      <p className="help-check t-sm">
                        <Icon name="check" size={18} />
                        <span>
                          <strong>Check:</strong> {s.check}
                        </span>
                      </p>
                    </div>
                  </details>
                ))}
              </section>
            </>
          )}
        </div>
      </Main>
    </>
  );
}
