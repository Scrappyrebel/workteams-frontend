"use client";
import { useState } from "react";
import { findCases, cases } from "../lib/workplace-answers.mjs";
import styles from "./FieldPractice.module.css";

export default function WorkplaceAnswers({ question, spanish }) {
  const [es, language] = useState(spanish);
  const [search, setSearch] = useState({ source: question, text: question });
  const [drafts, write] = useState({});
  const [pending, only] = useState(false);
  const [limit, show] = useState(6);
  if (search.source !== question) {
    setSearch({ source: question, text: question });
    only(false);
    show(6);
  }
  const t = (en, sp) => (es ? sp : en),
    offset = es ? 1 : 0;
  const done = cases.filter(([id]) => drafts[id]?.reviewed).length;
  const found = findCases(search.text).filter(
    ([id]) => !pending || !drafts[id]?.reviewed,
  );
  function edit(id, patch) {
    write((old) => ({ ...old, [id]: { ...old[id], ...patch } }));
  }
  const summary = cases
    .filter(([id]) => drafts[id]?.text?.trim() || drafts[id]?.reviewed)
    .map((row) =>
      [
        row[2 + offset],
        drafts[row[0]].text?.trim(),
        row[4 + offset],
        drafts[row[0]].reviewed
          ? t("Reviewed", "Revisado")
          : t("Review again", "Repasar"),
      ]
        .filter(Boolean)
        .join("\n"),
    )
    .join("\n\n");
  return (
    <details className={"card " + styles.practice} lang={es ? "es" : "en"}>
      <summary>
        {t("Common questions and practice", "Preguntas frecuentes y práctica")}{" "}
        · English / Español
        {question.trim()
          ? " · " +
            findCases(question).length +
            " " +
            t("related", "relacionadas")
          : ""}
      </summary>
      <button type="button" onClick={() => language(!es)}>
        {t("Español", "English")}
      </button>
      <p>
        {t(
          "Use a fictional example. Write what you would check, then compare your answer. Your role and site determine which pages and requirements apply. Copy your notes before leaving. Nothing here changes a record or awards course credit.",
          "Use un ejemplo ficticio. Escriba qué revisaría y compare su respuesta. Su rol y sitio determinan las páginas y requisitos aplicables. Copie sus notas antes de salir. Esta práctica no cambia registros ni otorga créditos.",
        )}
      </p>
      <label>
        {t(
          "Find a workplace question in either language",
          "Buscar una pregunta en ambos idiomas",
        )}
        <input
          type="search"
          value={search.text}
          onChange={(e) => {
            setSearch({ source: question, text: e.target.value });
            show(6);
          }}
        />
      </label>
      <button
        type="button"
        aria-pressed={pending}
        onClick={() => {
          only(!pending);
          show(6);
        }}
      >
        {pending
          ? t("Include reviewed questions", "Incluir preguntas revisadas")
          : t("Show only questions left", "Ver solo pendientes")}
      </button>
      <p role="status">
        {found.length} {t("matches", "resultados")} · {done}/{cases.length}{" "}
        {t("reviewed this visit", "revisadas en esta visita")}
      </p>
      {!found.length && (
        <p>
          {t(
            "Try fewer words or browse all questions.",
            "Pruebe menos palabras o vea todas las preguntas.",
          )}
        </p>
      )}
      {(search.text || pending) && (
        <button
          type="button"
          onClick={() => {
            setSearch({ source: question, text: "" });
            only(false);
            show(6);
          }}
        >
          {t("Browse all questions", "Ver todas las preguntas")}
        </button>
      )}
      {found.slice(0, limit).map((row) => {
        const id = row[0],
          draft = drafts[id] || {};
        return (
          <details key={id}>
            <summary>
              {row[offset]} · {row[2 + offset]}
            </summary>
            <label>
              {t("What would you check?", "¿Qué revisaría?")}
              <textarea
                value={draft.text || ""}
                onChange={(e) => edit(id, { text: e.target.value })}
              />
            </label>
            <details>
              <summary>
                {t("Compare your answer", "Compare su respuesta")}
              </summary>
              <p>{row[4 + offset]}</p>
              <button
                type="button"
                aria-pressed={!!draft.reviewed}
                onClick={() => edit(id, { reviewed: !draft.reviewed })}
              >
                {draft.reviewed
                  ? t("Review again", "Repasar")
                  : t("Mark reviewed", "Marcar como revisada")}
              </button>
            </details>
          </details>
        );
      })}
      {found.length > limit && (
        <button type="button" onClick={() => show(limit + 6)}>
          {t("More questions", "Más preguntas")}
        </button>
      )}
      {summary && (
        <label>
          {t(
            "Copy your practice notes across all topics",
            "Copie sus notas de todos los temas",
          )}
          <textarea
            readOnly
            value={summary}
            rows={7}
            onFocus={(e) => e.currentTarget.select()}
          />
        </label>
      )}
    </details>
  );
}
