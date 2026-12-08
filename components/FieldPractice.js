"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { useCompany } from "../lib/company-context";
import { topics, calculate, findTopics } from "../lib/field-practice.mjs";
import WorkplaceAnswers from "./WorkplaceAnswers";
import styles from "./FieldPractice.module.css";

export default function FieldPractice({
  initial = "training",
  spanish = false,
  question = "",
}) {
  const { company, member, loading } = useCompany();
  const { companyId } = useParams();
  if (loading || !member || !company || company.id !== companyId) return null;
  const scope = JSON.stringify([companyId, member.id, member.role]);
  return (
    <>
      <Workbook
        key={"practice" + scope}
        initial={initial}
        spanish={spanish}
        question={question}
      />
      {initial === "training" && (
        <WorkplaceAnswers
          key={"answers" + scope}
          question={question}
          spanish={spanish}
        />
      )}
    </>
  );
}

function Workbook({ initial, spanish, question }) {
  const [es, setEs] = useState(spanish);
  const [filter, setFilter] = useState("");
  const [selected, select] = useState(initial);
  const [drafts, update] = useState({});
  const t = (s) => s.split("|")[es ? 1 : 0];
  const matches = findTopics(filter);
  const suggestions = question.trim() ? findTopics(question) : [];
  const topic = matches.find((x) => x.id === selected) || matches[0];
  const draft = drafts[topic?.id] || {};
  const values = draft.values || topic?.fields.map(() => "") || [];
  const change = (patch) =>
    update((prev) => ({
      ...prev,
      [topic.id]: { ...prev[topic.id], ...patch },
    }));
  const result = topic ? calculate(topic, values) : null;
  const validAnswer = /^\d{1,16}$/.test((draft.answer || "").trim());
  const practice = topic ? calculate(topic, topic.example) : null;
  const pending = t("Pending|Pendiente");
  const output =
    result === null
      ? t(
          "Check every field and the totals.|Revise todos los campos y los totales.",
        )
      : t(topic.unit) + " — " + result;
  const notes = topic
    ? [
        topic.prompt,
        "Next action, responsible person and review date|Próxima acción, responsable y fecha de revisión",
        "Local or site requirements to verify|Requisitos locales o del sitio por verificar",
      ]
    : [];
  const summary = topic
    ? [
        t("Planning worksheet|Hoja de planificación"),
        t(topic.title),
        t(topic.tools),
        ...topic.fields.map((f, i) => t(f) + " — " + (values[i] || pending)),
        output,
        ...(draft.prediction?.trim()
          ? [
              t("Prediction and explanation|Predicción y explicación") +
                " — " +
                draft.prediction.trim(),
            ]
          : []),
        ...notes.map(
          (n, i) => t(n) + " — " + (draft["note" + i]?.trim() || pending),
        ),
        t(topic.check),
      ].join("\n")
    : "";
  return (
    <details className={"card " + styles.practice} lang={es ? "es" : "en"}>
      <summary>
        {t(
          "Practice and planning worksheets|Práctica y hojas de planificación",
        )}{" "}
        · {t("English / Español|Español / English")}
        {suggestions.length > 0
          ? " · " + suggestions.length + " " + t("related|relacionadas")
          : ""}
      </summary>
      <button type="button" onClick={() => setEs(!es)}>
        {es ? "English" : "Español"}
      </button>
      <p>
        {t(
          "Practice here without changing company records or course credit. Copy your worksheet before leaving. Use references only and leave out private details.|Practique sin cambiar registros ni créditos. Copie la hoja antes de salir. Use solo referencias y omita datos privados.",
        )}
      </p>
      {suggestions.length > 0 && (
        <div>
          <strong>
            {t("Related to your question|Relacionado con su pregunta")}
          </strong>
          {suggestions.map((x) => (
            <button
              type="button"
              key={x.id}
              onClick={() => {
                setFilter("");
                select(x.id);
              }}
            >
              {t(x.title)}
            </button>
          ))}
        </div>
      )}
      <label>
        {t("Search both languages|Buscar en ambos idiomas")}
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </label>
      <p role="status">
        {matches.length} {t("topics found|temas encontrados")}
      </p>
      {filter && (
        <button type="button" onClick={() => setFilter("")}>
          {t("Show all topics|Ver todos los temas")}
        </button>
      )}
      {topic && (
        <>
          <label>
            {t("Choose a question|Elija una pregunta")}
            <select value={topic.id} onChange={(e) => select(e.target.value)}>
              {matches.map((x) => (
                <option key={x.id} value={x.id}>
                  {t(x.title)}
                </option>
              ))}
            </select>
          </label>
          <article key={topic.id}>
            <h3>{t(topic.title)}</h3>
            <h4>
              {t("Beginner · Set up the task|Inicial · Prepare la tarea")}
            </h4>
            <p>{t(topic.start)}</p>
            <strong>{t("Tools and records|Herramientas y registros")}</strong>
            <p>{t(topic.tools)}</p>
            <h4>
              {t(
                "Intermediate · Try an example|Intermedio · Practique con un ejemplo",
              )}
            </h4>
            <ul>
              {topic.fields.map((f, i) => (
                <li key={f}>
                  {t(f)} — {topic.example[i]}
                </li>
              ))}
            </ul>
            <label>
              {t(topic.unit)}
              <input
                inputMode="numeric"
                value={draft.answer || ""}
                onChange={(e) =>
                  change({ answer: e.target.value, checked: false })
                }
              />
            </label>
            <button type="button" onClick={() => change({ checked: true })}>
              {t("Check my answer|Verificar mi respuesta")}
            </button>
            <div role="status">
              {draft.checked &&
                (!validAnswer ? (
                  t("Enter a whole number.|Escriba un número entero.")
                ) : (
                  <p>
                    <strong>
                      {Number(draft.answer) === practice
                        ? t("Correct.|Correcto.")
                        : t("Try again.|Inténtelo de nuevo.")}
                    </strong>{" "}
                    {t(topic.explain)}
                  </p>
                ))}
            </div>
            <details>
              <summary>{t("Show the worked answer|Ver la solución")}</summary>
              <p>{t(topic.explain)}</p>
            </details>
            <h4>
              {t("Advanced · Check exceptions|Avanzado · Revise excepciones")}
            </h4>
            <p>{t(topic.check)}</p>
            <details>
              <summary>
                {t(
                  "Practice with one changed assumption|Practique con un supuesto diferente",
                )}
              </summary>
              <p>
                {t(
                  "Load the example into an empty worksheet. Predict what changes if one input increases by one. Try it, compare the result with the worked answer and explain any unchanged or invalid total.|Cargue el ejemplo en una hoja vacía. Prediga qué cambia si aumenta un dato en una unidad. Pruébelo, compare con la solución y explique cualquier total igual o inválido.",
                )}
              </p>
              <button
                type="button"
                disabled={values.some((v) => v !== "")}
                onClick={() => change({ values: topic.example.map(String) })}
              >
                {t(
                  "Fill empty worksheet with example|Llenar hoja vacía con el ejemplo",
                )}
              </button>
              {values.some((v) => v !== "") && (
                <p>
                  {t(
                    "Clear the number fields first if you want to load the example.|Borre primero los campos numéricos si desea cargar el ejemplo.",
                  )}
                </p>
              )}
              <label>
                {t("Prediction and explanation|Predicción y explicación")}
                <textarea
                  value={draft.prediction || ""}
                  onChange={(e) => change({ prediction: e.target.value })}
                />
              </label>
            </details>
            <h4>{t("Your worksheet|Su hoja")}</h4>
            <p>
              {t(
                "Use whole numbers up to six digits. Enter zero where applicable. Check that parts fit the total. Fields marked + need a number above zero.|Use números enteros de hasta seis cifras. Escriba cero cuando corresponda. Compruebe los totales. Los campos con + requieren un número mayor que cero.",
              )}
            </p>
            {topic.fields.map((f, i) => (
              <label key={f}>
                {t(f)}
                {topic.positive?.includes(i) ? " (+)" : ""}
                <input
                  inputMode="numeric"
                  value={values[i]}
                  onChange={(e) =>
                    change({
                      values: values.map((v, j) =>
                        i === j ? e.target.value : v,
                      ),
                    })
                  }
                />
              </label>
            ))}
            <p className={styles.result} role="status">
              {output}
            </p>
            {notes.map((n, i) => (
              <label key={n}>
                {t(n)}
                <textarea
                  value={draft["note" + i] || ""}
                  onChange={(e) => change({ ["note" + i]: e.target.value })}
                />
              </label>
            ))}
            <label>
              {t("Select and copy your worksheet|Seleccione y copie su hoja")}
              <textarea
                readOnly
                rows={8}
                value={summary}
                onFocus={(e) => e.currentTarget.select()}
              />
            </label>
          </article>
        </>
      )}
    </details>
  );
}
