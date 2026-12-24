"use client";

// English / Spanish switch for the signed-out public pages only (Kelly,
// 2026-12-19): "/", the closed /temp notice, and the staff sign-in, sign-up,
// forgot-password and reset-password pages. Nothing here runs inside the signed-in app: screens without
// a <PublicLangProvider> always read English (the context default).
// Remembers the choice on this device (localStorage "workteams:lang"),
// honors ?lang=es / ?lang=en, and otherwise follows the browser's language.
// Sets <html lang> and the page title/description while a public page is
// open, and puts them back when the visitor leaves for sign-in/sign-up.
// Sign-in pages get their own title in both languages (Sammy's review,
// Dec 20, 2026), not the home page title.
// Customer password recovery (forgot/reset with ?source=customer): the
// language is the customer's own ?lang= from the customer sign-in page, the
// same value those pages already use for their words, links and redirect.
// The page mark and title follow it; the staff choice is neither read nor
// saved there, so the page can never be marked Spanish while showing English.

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { PUBLIC_TEXT, LANG_STORAGE_KEY, pickLang, publicPageDescription } from "../lib/public-i18n.mjs";

const PublicLangContext = createContext({ lang: "en", t: PUBLIC_TEXT.en, setLang: () => {} });

export function usePublicLang() {
  return useContext(PublicLangContext);
}

// English text of every description tag we change, so English can be put back exactly.
const originalDescriptions = new WeakMap();

function setMetaDescription(value) {
  if (typeof value !== "string") return;
  // The root layout and the page can each print a description tag; keep all in step.
  for (const tag of document.querySelectorAll('meta[name="description"]')) {
    const current = tag.getAttribute("content");
    if (current === value) continue;
    if (!originalDescriptions.has(tag)) originalDescriptions.set(tag, current);
    tag.setAttribute("content", value);
  }
}

function restoreDescriptions() {
  for (const tag of document.querySelectorAll('meta[name="description"]')) {
    if (originalDescriptions.has(tag)) {
      tag.setAttribute("content", originalDescriptions.get(tag));
      originalDescriptions.delete(tag);
    }
  }
}

function pageTitle(lang, page) {
  const m = PUBLIC_TEXT[lang].meta;
  if (m.pageTitles[page]) return m.pageTitles[page];
  return page === "temp" ? m.tempTitle : m.homeTitle;
}

function applyMeta(lang, page) {
  const title = pageTitle(lang, page);
  if (document.title !== title) document.title = title;
  // Descriptions: Spanish only, as before; English keeps the page's own.
  if (lang === "es") setMetaDescription(publicPageDescription(lang, page));
}

export function customerRecoveryLang(search) {
  const params = new URLSearchParams(search);
  if (params.get("source") !== "customer") return null;
  return params.get("lang") === "es" ? "es" : "en";
}

export function PublicLangProvider({ page = "home", customerFlow = false, children }) {
  const [lang, setLangState] = useState("en");
  const [locked, setLocked] = useState(false);

  // First visit on this device: work out the starting language.
  useEffect(() => {
    const customerLang = customerFlow ? customerRecoveryLang(window.location.search) : null;
    if (customerLang) {
      setLocked(true);
      setLangState(customerLang);
      return;
    }
    let saved = null;
    try { saved = window.localStorage.getItem(LANG_STORAGE_KEY); } catch {}
    const query = new URLSearchParams(window.location.search).get("lang");
    const start = pickLang({ query, saved, browserLangs: navigator.languages || [navigator.language] });
    if (query && (query === "en" || query === "es")) {
      try { window.localStorage.setItem(LANG_STORAGE_KEY, start); } catch {}
    }
    setLangState(start);
  }, [customerFlow]);

  // Keep <html lang>, title and description in step with the choice.
  // Spanish only: swap the title/description, and since Next.js can write
  // the page's own English title/description into <head> after this runs,
  // watch <head> and put the Spanish back. English leaves <head> untouched.
  // Switching back (or leaving the page) restores the English exactly.
  // Sign-in pages set their own title in English too.
  useEffect(() => {
    document.documentElement.setAttribute("lang", lang);
    if (lang !== "es" && !PUBLIC_TEXT.en.meta.pageTitles[page]) return undefined;
    const savedTitle = document.title;
    applyMeta(lang, page);
    const watcher = new MutationObserver(() => applyMeta(lang, page));
    watcher.observe(document.head, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["content"] });
    return () => {
      watcher.disconnect();
      document.title = savedTitle;
      restoreDescriptions();
    };
  }, [lang, page]);

  // Leaving a public page (e.g. into the signed-in app, which is
  // English-only): <html lang> goes back to English.
  useEffect(() => () => {
    document.documentElement.setAttribute("lang", "en");
  }, []);

  const setLang = useCallback((next) => {
    if (locked) return; // customer recovery: the customer's own ?lang= decides
    if (next !== "en" && next !== "es") return;
    setLangState(next);
    try { window.localStorage.setItem(LANG_STORAGE_KEY, next); } catch {}
    // If the address carries ?lang=, keep it matching the visible choice
    // so a reload or a shared link shows the same language.
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has("lang")) {
        url.searchParams.set("lang", next);
        window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
      }
    } catch {}
  }, [locked]);

  return (
    <PublicLangContext.Provider value={{ lang, t: PUBLIC_TEXT[lang], setLang }}>
      {children}
      <style jsx global>{`/* ---- English / Español switch — public pages only (Kelly, 2026-12-19) ---- */
.wt2-lang-switch {
  display: inline-flex; flex: none; padding: 3px; gap: 3px;
  border: 2px solid #1976d2; border-radius: 999px; background: #fff;
}
.wt2-lang-switch button {
  min-height: 44px; min-width: 44px; padding: 0 14px; border: 0; border-radius: 999px;
  background: transparent; color: #0d47a1; font: inherit; font-weight: 800; font-size: .95rem;
  cursor: pointer;
}
.wt2-lang-switch button[aria-pressed="true"] { background: #1976d2; color: #fff; }
.wt2-lang-switch button:hover { background: #e3f2fd; }
.wt2-lang-switch button[aria-pressed="true"]:hover { background: #1565c0; }
.wt2-lang-switch button:focus-visible { outline: 3px solid #0d47a1; outline-offset: 2px; }
.wt2-m-nav { flex-wrap: wrap; }
@media (max-width: 619px) {
  .wt2-m-nav .wt2-m-nav-lang { order: 3; margin: 0 auto 2px; }
}
.wt2-lang-bar { display: flex; justify-content: flex-end; max-width: 1120px; margin: 12px auto 0; padding: 0 4px; }
`}</style>
    </PublicLangContext.Provider>
  );
}

export function LangSwitch({ className = "" }) {
  const { lang, t, setLang } = usePublicLang();
  return (
    <div className={`wt2-lang-switch ${className}`.trim()} role="group" aria-label={t.switchAria}>
      <button type="button" lang="en" aria-pressed={lang === "en"} onClick={() => setLang("en")}>
        English
      </button>
      <button type="button" lang="es" aria-pressed={lang === "es"} onClick={() => setLang("es")}>
        Español
      </button>
    </div>
  );
}
