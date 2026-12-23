import { useEffect, useMemo, useState } from "react";
import { type Index, loadLine } from "../api";
import { alive, useAlive } from "../alive/state";
import { t, useLang } from "../i18n";
import { GROUP_OF, labelOf } from "../lines";
import type { Group, LineDetail, LineInfo, Pattern } from "../types";
import { mainPattern } from "./LinePanel";
import { Badge, Notice } from "./ui";

const ROUNDS = 8;
const CHOICES = 4;
/** Hangi türden ne sıklıkta sorulacağı. */
const MIX: Group[] = ["rail", "bus", "ferry", "rail", "bus", "bus", "rail", "ferry"];

export interface Quiz {
  line: LineDetail;
  pattern: Pattern;
  secret: boolean;
}
interface Question {
  answer: LineInfo;
  choices: LineInfo[];
}

const shuffle = <T,>(list: T[]): T[] =>
  list
    .map((v) => [Math.random(), v] as const)
    .sort((a, b) => a[0] - b[0])
    .map((x) => x[1]);

function ask(index: Index): Question[] {
  const pool = {} as Record<Group, LineInfo[]>;
  const pick = (group: Group, most: number) =>
    index.lines
      .filter((l) => GROUP_OF[l.mode] === group && l.weekdayTrips > 0 && (l.name || l.code))
      .sort((a, b) => b.weekdayTrips - a.weekdayTrips)
      .slice(0, most);
  // En çok sefer yapanlar: insanların bilebileceği hatlar.
  pool.rail = pick("rail", 40);
  pool.bus = pick("bus", 140);
  pool.ferry = pick("ferry", 16);
  const used = new Set<string>();
  return shuffle(MIX).map((group) => {
    const answer = shuffle(pool[group].filter((l) => !used.has(l.id)))[0];
    used.add(answer.id);
    const seen = new Set([answer.name || answer.code]);
    const others = shuffle(pool[group]).filter((l) => {
      const name = l.name || l.code;
      if (seen.has(name)) return false;
      seen.add(name);
      return true;
    });
    return { answer, choices: shuffle([answer, ...others.slice(0, CHOICES - 1)]) };
  });
}

/** "Hangi hat bu?": haritada adsız bir rota çizilir, dört hattan doğrusu seçilir. */
export function GamePanel(props: { index: Index; onQuiz: (quiz: Quiz | null) => void; onPerfect: () => void }) {
  useLang();
  const { best } = useAlive();
  const [game, setGame] = useState(0);
  const questions = useMemo(() => ask(props.index), [game, props.index]);
  const [round, setRound] = useState(0);
  const [score, setScore] = useState(0);
  const [chosen, setChosen] = useState<string | null>(null);
  const [line, setLine] = useState<LineDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const over = round >= ROUNDS;
  const question = questions[Math.min(round, ROUNDS - 1)];

  useEffect(() => {
    if (over) return;
    const abort = new AbortController();
    setLine(null);
    setFailed(false);
    loadLine(question.answer.id, abort.signal).then(setLine, () => !abort.signal.aborted && setFailed(true));
    return () => abort.abort();
  }, [question, over]);

  useEffect(() => {
    if (!line || over) props.onQuiz(null);
    else props.onQuiz({ line, pattern: mainPattern(line, null, 0), secret: chosen === null });
  }, [line, chosen, over]);
  useEffect(() => () => props.onQuiz(null), []);

  const next = () => {
    if (round + 1 === ROUNDS) {
      if (score > best) alive.set({ best: score });
      if (score === ROUNDS) props.onPerfect();
    }
    setChosen(null);
    setRound(round + 1);
  };

  if (over)
    return (
      <div className="game">
        <h1>{t(score === ROUNDS ? "Kusursuz!" : score >= 5 ? "Güzel oyundu" : "Bir daha dene")}</h1>
        <p className="game-score">
          <b>{score}</b>/{ROUNDS}
        </p>
        <p className="hint flat">
          {score > 0 && score >= best ? t("Rekorun bu.") : t("Rekorun {n}/8.", { n: Math.max(best, score) })}
        </p>
        <button
          type="button"
          className="more primary"
          onClick={() => {
            setRound(0);
            setScore(0);
            setGame(game + 1);
          }}
        >
          {t("Yeniden oyna")}
        </button>
      </div>
    );

  return (
    <div className="game">
      <h1>{t("Hangi hat bu?")}</h1>
      <ol className="game-dots" aria-label={t("Soru {n}/8", { n: round + 1 })}>
        {questions.map((_, i) => (
          <li key={i} data-state={i < round ? "done" : i === round ? "now" : undefined} />
        ))}
      </ol>
      {failed ? (
        <Notice>{t("Hat yüklenemedi, tekrar dene.")}</Notice>
      ) : (
        <ul className="game-choices" data-answered={chosen !== null || undefined}>
          {question.choices.map((c) => {
            const right = c.id === question.answer.id;
            const state = chosen === null ? undefined : right ? "right" : c.id === chosen ? "wrong" : "other";
            return (
              <li key={c.id}>
                <button
                  type="button"
                  disabled={!line || chosen !== null}
                  data-state={state}
                  onClick={() => {
                    setChosen(c.id);
                    if (right) setScore(score + 1);
                  }}
                >
                  <Badge id={c.id} />
                  <span>{c.name || labelOf(c)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="game-foot" aria-live="polite">
        <p>
          {chosen === null
            ? t("Haritadaki rotaya bak.")
            : chosen === question.answer.id
              ? t("Bildin!")
              : t("Doğrusu {line}.", { line: question.answer.code || question.answer.name })}
        </p>
        <span>{t("{n} doğru", { n: score })}</span>
      </div>
      {(chosen !== null || failed) && (
        <button type="button" className="more primary" onClick={next} autoFocus>
          {round + 1 === ROUNDS ? t("Sonucu gör") : t("Sıradaki")}
        </button>
      )}
    </div>
  );
}
