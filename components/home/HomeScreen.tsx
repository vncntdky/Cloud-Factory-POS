// Home (/, owners and managers): what to do today, the money, the next batch, this batch and the month, on one page.
// Two reports, asked for at the same time and nothing else: home_today (To do, Can pay out, Next batch) and home_report
// (the other tiles, this batch, the month). When one can't be loaded its blocks say so and the rest still shows.
// The words are in lib/home.ts; the rules and statuses are the database's. Styles: app/css/home.css.
import Link from "next/link";
import { CouldNotLoad } from "@/components/home/CouldNotLoad";
import { HomeTiles } from "@/components/home/HomeTiles";
import { MonthSoFar } from "@/components/home/MonthSoFar";
import { NextBatch } from "@/components/home/NextBatch";
import { ThisBatch } from "@/components/home/ThisBatch";
import { ToDoList } from "@/components/home/ToDoList";
import { Icon } from "@/components/Icon";
import { LinkPending } from "@/components/LinkPending";
import { Main } from "@/components/Main";
import { Topbar } from "@/components/Topbar";
import { isOwner, requireActiveStaff, type ServerSupabase } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { WEEKLY_REVIEW_HREF, asOfText, month, nextBatch, readHome, readToday, thisBatch, tiles, toDo } from "@/lib/home";
import { isReviewDay } from "@/lib/scorecard";
import { manilaToday } from "@/lib/time";

/** Longer than either report ever takes, so a stuck connection can't keep Home from opening. */
const TIME_LIMIT_MS = 8000;

/** One report, or null when it fails, takes too long or isn't what Home needs: it never takes the page down. */
async function load<T>(supabase: ServerSupabase, report: string, read: (data: unknown) => T | null): Promise<T | null> {
  let why: unknown = "not the answer Home needs";
  try {
    const { data, error } = await supabase.rpc(report).abortSignal(AbortSignal.timeout(TIME_LIMIT_MS));
    const answer = error ? null : read(data);
    if (answer) return answer;
    if (error) why = error.message;
  } catch (e) {
    why = e;
  }
  // The page only says "Couldn't load this": the reason goes to the server's log.
  console.error(`Home: ${report} didn't load:`, why);
  return null;
}

export async function HomeScreen() {
  const { supabase, profile } = await requireActiveStaff();
  const owner = isOwner(profile);
  const [now, home] = await Promise.all([
    load(supabase, "home_today", readToday),
    load(supabase, "home_report", readHome),
  ]);
  const runAt = home?.run_at ?? now?.run_at;
  const batch = home && thisBatch(home);

  return (
    <>
      <Topbar
        title="Home"
        actions={
          <>
            {runAt && (
              <time className="t-sm muted home-asof" dateTime={runAt}>
                {asOfText(runAt)}
              </time>
            )}
            {/* On a phone Settings isn't in the bar at the bottom; Help, the Activity log, theme and sign out are on it. */}
            <Link className="btn btn--ghost btn--sm only-phone home-settings" href="/settings">
              <Icon name="settings" />
              Settings
              <LinkPending />
            </Link>
          </>
        }
      />
      <Main>
        {!now && !home ? (
          <CouldNotLoad />
        ) : (
          <div className="home">
            <section className="home__todo" aria-labelledby="home-todo-t">
              <h2 className="sr-only" id="home-todo-t">
                To do today
              </h2>
              {now ? <ToDoList {...toDo(now, owner)} /> : <CouldNotLoad />}
            </section>

            <section className="home__tiles" aria-labelledby="home-money-t">
              <h2 className="sr-only" id="home-money-t">
                Money now
              </h2>
              <HomeTiles tiles={tiles(now, home, owner)} />
            </section>

            <section className="home__next" aria-labelledby="home-next-t">
              {now ? (
                <NextBatch view={nextBatch(now)} titleId="home-next-t" />
              ) : (
                <CouldNotLoad title="Next batch" titleId="home-next-t" />
              )}
            </section>

            {/* Nothing here while no batch has arrived yet. */}
            {(batch || !home) && (
              <section className="home__batch" aria-labelledby="home-batch-t">
                {batch ? (
                  <ThisBatch view={batch} titleId="home-batch-t" compare={can(profile, "seeReports")} />
                ) : (
                  <CouldNotLoad title="This batch" titleId="home-batch-t" />
                )}
              </section>
            )}

            <section className="home__month" aria-labelledby="home-month-t">
              {home ? (
                <MonthSoFar view={month(home)} titleId="home-month-t" />
              ) : (
                <CouldNotLoad title="This month" titleId="home-month-t" />
              )}
            </section>

            <Link className="card pnl-link home__weekly" href={WEEKLY_REVIEW_HREF}>
              <span className="grow card__title">Weekly review</span>
              {isReviewDay(home?.today ?? now?.today ?? manilaToday()) && <span className="chip chip--warn">due</span>}
              <Icon name="chevron-right" size={20} />
              <LinkPending />
            </Link>
          </div>
        )}
      </Main>
    </>
  );
}
