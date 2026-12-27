/** The shared parts of S08 to S13, with made-up days and figures. */
import { useState } from "react";
import { Button } from "../../src/components/controls/button";
import { HoldButton } from "../../src/components/controls/hold-button";
import { Magnetic } from "../../src/components/controls/magnetic";
import { useTiltDrag } from "../../src/components/controls/use-tilt-drag";
import { Chart, type ChartPoint } from "../../src/components/figures/chart";
import { Figure, Figures } from "../../src/components/figures/figure";
import { createStore } from "../../src/components/identity/store";
import { CalendarGrid, calendarViews, type CalendarView } from "../../src/components/planning/calendar-grid";
import { readyTimer } from "../../src/components/planning/focus-timer";
import { FocusTimerPanel } from "../../src/components/planning/focus-timer-panel";
import type { Locale } from "../../src/i18n/locales";
import type { Messages } from "../../src/i18n/messages";

type Props = { m: Messages; locale: Locale };
const timer = createStore(readyTimer);

function HoldExample({ m }: Props) {
  const [count, setCount] = useState(0);
  return (
    <div data-testid="hold">
      <HoldButton label={m.shared.holdToDelete} question={m.shared.deleteQuestion} yes={m.action.delete} no={m.action.cancel} onConfirm={() => setCount((before) => before + 1)} />{" "}
      <output data-testid="confirmed">{count}</output>
    </div>
  );
}

function CalendarExample({ m, locale }: Props) {
  const [view, setView] = useState<CalendarView>("week");
  const [day, setDay] = useState("2027-01-05");
  const { thing, handle } = useTiltDrag<HTMLDivElement>(setDay);
  return (
    <section data-testid="calendar" style={{ display: "grid", gap: "0.75rem" }}>
      <h2>{m.nav.calendar}</h2>
      <div>
        {calendarViews.map((other) => (
          <Button key={other} variant="outline" aria-pressed={view === other} onPress={() => setView(other)}>
            {m.shared.views[other]}
          </Button>
        ))}
      </div>
      <CalendarGrid locale={locale} view={view} day="2027-01-05" today="2027-01-05" todayLabel={m.shared.today}>
        {(other) =>
          other === day && (
            <div ref={thing} data-testid="entry" style={{ background: "var(--color-sand)" }}>
              <span {...handle} data-testid="handle" aria-hidden="true" style={{ touchAction: "none", cursor: "grab" }}>
                ⠿
              </span>{" "}
              {m.nav.practice}
            </div>
          )
        }
      </CalendarGrid>
    </section>
  );
}

export function OperationsParts(props: Props) {
  const { m } = props;
  const [session, setSession] = useState("");
  const points: ChartPoint[] = [
    { id: "a", label: "A", value: 40, shown: "40%" },
    { id: "b", label: "B", value: null, shown: m.shared.notEnough },
    { id: "c", label: "C", value: 0, shown: "0%" },
    { id: "d", label: "D", value: 80, shown: "80%" },
  ];
  return (
    <>
      <HoldExample {...props} />
      <div>
        <a href="#magnetic" data-testid="magnetic" style={{ display: "inline-block" }}>
          <Magnetic>{m.nav.exploreCourses}</Magnetic>
        </a>
      </div>
      <CalendarExample {...props} />
      <FocusTimerPanel timer={timer} labels={m.shared.timer} studyMinutes={30} breakMinutes={5} onFinish={(finished) => setSession(JSON.stringify(finished))} />
      <output data-testid="session">{session}</output>
      <Figures>
        <Figure label={m.nav.performance} value="75%" notEnough={m.shared.notEnough} source="20" />
        <Figure label={m.nav.practice} value={null} notEnough={m.shared.notEnough} source="3 / 10" />
      </Figures>
      <Chart kind="bar" title={m.nav.mockTests} columns={[m.nav.courses, m.nav.performance]} points={points} highest={100} />
      <Chart kind="line" title={m.nav.practice} columns={[m.nav.calendar, m.nav.performance]} points={points} highest={100} />
    </>
  );
}
