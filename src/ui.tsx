import { useState, useEffect, useMemo, useRef } from "react";
import { createRoot } from "react-dom/client";
import Fuse from "fuse.js";
import {
  ClipboardList,
  Layers,
  Pin,
  Terminal,
  CodeXml,
  Regex,
  AlignLeft,
  Search,
  Plus,
  Pencil,
  Trash2,
  Copy,
  Keyboard,
  Folder,
  Check,
  X,
  History,
  ArrowDownWideNarrow,
  CirclePause,
  CirclePlay,
} from "lucide-react";
import hljs from "highlight.js/lib/core";
import ts from "highlight.js/lib/languages/typescript";
import bash from "highlight.js/lib/languages/bash";
import type { Clip } from "./store";
import { examples } from "./samples";
import "@fontsource-variable/inter/index.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "./style.css";
hljs.registerLanguage("typescript", ts);
hljs.registerLanguage("bash", bash);
const icons = { Code: CodeXml, Command: Terminal, Regex, Text: AlignLeft };
const api = window.clips;
function Badge({ kind }: { kind: Clip["kind"] }) {
  const Icon = icons[kind];
  return (
    <span className={"badge " + kind}>
      <Icon />
    </span>
  );
}
function App() {
  const [data, set] = useState({
    clips: [] as Clip[],
    enabled: false,
    shortcut: false,
  });
  const { clips, enabled, shortcut } = data;
  const [q, query] = useState(""),
    [filter, select] = useState("All clips"),
    [id, pick] = useState(0);
  const [draft, edit] = useState<Clip | null>(null),
    [modal, open] = useState(""),
    [copied, mark] = useState(0),
    [alpha, sort] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const reload = async () => set(await api.read());
  const pendingDelete = useRef(0);
  const memberships = (s: string) =>
    s
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
  const spaces = [
    ...new Set(clips.flatMap((c) => memberships(c.space))),
  ].sort();
  const match = (c: Clip, f: string) =>
    f === "All clips" ||
    (f === "Pinned"
      ? !!c.pinned
      : f.startsWith("/")
        ? memberships(c.space).includes(f.slice(1))
        : c.kind === f);
  const index = useMemo(
    () =>
      new Fuse(clips, {
        keys: [{ name: "title", weight: 3 }, "body", "space", "kind"],
        threshold: 0.32,
        ignoreLocation: true,
      }),
    [clips],
  );
  const list = useMemo(() => {
    const rows = (
      q.trim() ? index.search(q.trim()).map((r) => r.item) : clips
    ).filter((c) => match(c, filter));
    return alpha ? rows.sort((a, b) => a.title.localeCompare(b.title)) : rows;
  }, [index, filter, q, alpha]);
  const current = list.find((c) => c.id === id) || list[0];
  function reset(f = "All clips") {
    select(f);
    pick(0);
    query("");
  }
  function create() {
    edit({
      id: 0,
      title: "",
      body: "",
      space: filter.startsWith("/") ? filter.slice(1) : "Personal",
      kind: Object.hasOwn(icons, filter) ? (filter as Clip["kind"]) : "Code",
      pinned: 0,
      updated: 0,
    });
  }
  async function copy() {
    if (current) {
      await api.copy(current.body);
      mark(current.id);
      setTimeout(() => mark(0), 1400);
    }
  }
  async function examplesLoad() {
    for (const [title, kind, space, body] of [...examples].reverse())
      await api.save({
        title,
        kind,
        space,
        body,
        id: 0,
        pinned: Number(
          kind === "Code" &&
            space === "Frontend" &&
            title !== "Format currency",
        ),
        updated: 0,
      });
    reset();
    await reload();
  }
  useEffect(() => {
    reload();
    return api.listen((f) => {
      reload();
      if (f) {
        search.current?.focus();
        search.current?.select();
      }
    });
  }, []);
  useEffect(() => {
    document.querySelector(".selected")?.scrollIntoView({ block: "nearest" });
  }, [current?.id]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") {
        edit(null);
        open("");
        query("");
        return;
      }
      if (modal || draft) return;
      if (e.ctrlKey && e.key === "k") {
        e.preventDefault();
        search.current?.select();
      }
      if (e.ctrlKey && e.key === "n") {
        e.preventDefault();
        create();
      }
      if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        copy();
      }
      if (current && ["ArrowDown", "ArrowUp"].includes(e.key)) {
        e.preventDefault();
        pick(
          list[
            (list.indexOf(current) +
              (e.key === "ArrowDown" ? 1 : -1) +
              list.length) %
              list.length
          ].id,
        );
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  function nav(f: string, Icon: typeof Pin, label = f) {
    return (
      <button
        key={f}
        className={filter === f ? "active" : ""}
        onClick={() => reset(f)}
      >
        <Icon />
        <span>{label}</span>
        <small>{clips.filter((c) => match(c, f)).length}</small>
      </button>
    );
  }
  const c = current;
  const language =
    c?.kind === "Command" ? "bash" : c?.kind === "Code" ? "typescript" : "";
  const preview = useMemo(
    () =>
      c && language && c.body.length < 12000
        ? hljs.highlight(c.body, { language }).value
        : null,
    [c, language],
  );
  return (
    <>
      <header>
        <strong>
          <i>
            <Layers />
          </i>
          ClipSync
        </strong>
        <label className="search">
          <Search />
          <input
            autoFocus
            placeholder="Search clips, commands, and more..."
            value={q}
            ref={search}
            onChange={(e) => {
              query(e.target.value);
              pick(0);
            }}
          />
          {q ? (
            <button onClick={() => query("")}>
              <X />
            </button>
          ) : (
            <kbd>Ctrl K</kbd>
          )}
        </label>
        <button className="primary" onClick={create}>
          <Plus />
          New clip
        </button>
      </header>
      <main>
        <aside>
          <nav>
            <h4>Library</h4>
            {nav("All clips", ClipboardList)}
            {nav("Pinned", Pin)}
            <h4>Types</h4>
            {Object.entries(icons).map(([k, I]) =>
              nav(
                k,
                I,
                (
                  {
                    Code: "Code snippets",
                    Command: "Commands",
                    Regex: "Regex",
                    Text: "Plain text",
                  } as Record<string, string>
                )[k],
              ),
            )}
            <h4>Workspaces</h4>
            {spaces.map((s) => nav("/" + s, Folder, s))}
            {!spaces.length && <p>Save a clip to create a workspace.</p>}
          </nav>
          <footer>
            <button onClick={() => open("Shortcuts")}>
              <Keyboard />
              Shortcuts
            </button>
            <button
              className={enabled ? "on" : ""}
              onClick={async () => {
                if (!enabled) return open("Enable capture?");
                await api.capture(false);
                reload();
              }}
            >
              {enabled ? <CirclePause /> : <CirclePlay />}
              {enabled ? "Capturing" : "Capture off"}
            </button>
          </footer>
        </aside>
        <section>
          <div className="row head">
            <b>{filter.replace(/^\//, "")}</b>
            <small>{list.length}</small>
            <button
              title={alpha ? "Sort by recent" : "Sort alphabetically"}
              onClick={() => sort(!alpha)}
            >
              <ArrowDownWideNarrow />
              {alpha ? "A–Z" : "Recent"}
            </button>
          </div>
          <div className="results">
            {list.map((item) => (
              <button
                key={item.id}
                className={"item " + (item === c ? "selected" : "")}
                onClick={() => pick(item.id)}
                onDoubleClick={() => edit(item)}
              >
                <Badge kind={item.kind} />
                <div>
                  <b>{item.title}</b>
                  <code>{item.body.trim().split("\n")[0]}</code>
                  <small>
                    {item.space} · {item.kind}
                  </small>
                </div>
                {!!item.pinned && <Pin />}
              </button>
            ))}
            {!list.length && (
              <p>
                {clips.length ? "No matching clips" : "Your library is empty"}
              </p>
            )}
          </div>
        </section>
        <article>
          {c ? (
            <>
              <div className="row actions">
                <Badge kind={c.kind} />
                <b>{c.kind}</b>
                <div />
                <button
                  title={c.pinned ? "Unpin" : "Pin"}
                  className={c.pinned ? "lit" : ""}
                  onClick={async () => {
                    await api.save({ ...c, pinned: 1 - c.pinned });
                    pick(c.id);
                    reload();
                  }}
                >
                  <Pin />
                </button>
                <button title="Edit" onClick={() => edit(c)}>
                  <Pencil />
                </button>
                <button
                  title="Delete"
                  onClick={() => {
                    pendingDelete.current = c.id;
                    open("Delete clip?");
                  }}
                >
                  <Trash2 />
                </button>
              </div>
              <h1>{c.title}</h1>
              <div className="row meta">
                <Folder />
                {c.space}
                <History />
                {new Date(c.updated).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
              </div>
              <div className="panel">
                <div className="row bar">
                  <span />
                  {c.kind === "Code" ? "Code snippet" : c.kind}
                  <button onClick={copy}>
                    {copied === c.id ? (
                      <>
                        <Check />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy />
                        Copy
                      </>
                    )}
                  </button>
                </div>
                <pre>
                  {preview ? (
                    <code dangerouslySetInnerHTML={{ __html: preview }} />
                  ) : (
                    <code>{c.body}</code>
                  )}
                </pre>
                <div className="row stats">
                  {c.body.split("\n").length} lines · {c.body.length} characters
                </div>
              </div>
              <div className="row tips">
                <kbd>↑</kbd>
                <kbd>↓</kbd> Navigate <kbd>Enter</kbd> Copy clip
              </div>
            </>
          ) : (
            <div className="empty">
              <i>
                <Layers />
              </i>
              <h1>
                {clips.length ? "No results" : "Your clips, one shortcut away"}
              </h1>
              <p>
                {clips.length
                  ? "Try a different search or workspace."
                  : "Save your first snippet or explore a sample library."}
              </p>
              <button
                className="primary"
                onClick={() => (clips.length ? reset() : examplesLoad())}
              >
                {clips.length ? "Clear filters" : "Load example clips"}
              </button>
            </div>
          )}
        </article>
      </main>
      {(modal || draft) && (
        <div className="veil">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (draft) {
                const saved = await api.save(draft);
                reset();
                pick(saved);
                edit(null);
              }
              if (modal === "Delete clip?" && c) {
                await api.remove(pendingDelete.current);
                reset();
              }
              if (modal === "Enable capture?") await api.capture(true);
              open("");
              reload();
            }}
          >
            <div className="row">
              <h2>{draft ? (draft.id ? "Edit clip" : "New clip") : modal}</h2>
              <button
                type="button"
                onClick={() => {
                  edit(null);
                  open("");
                }}
              >
                <X />
              </button>
            </div>
            {draft ? (
              <>
                <label>
                  Title
                  <input
                    required
                    autoFocus
                    pattern=".*\S.*"
                    maxLength={100}
                    value={draft.title}
                    onChange={(e) => edit({ ...draft, title: e.target.value })}
                  />
                </label>
                <div className="row">
                  <label>
                    Type
                    <select
                      value={draft.kind}
                      onChange={(e) =>
                        edit({ ...draft, kind: e.target.value as Clip["kind"] })
                      }
                    >
                      {Object.keys(icons).map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Workspaces (comma separated)
                    <input
                      required
                      pattern=".*\S.*"
                      list="spaces"
                      maxLength={40}
                      value={draft.space}
                      onChange={(e) =>
                        edit({ ...draft, space: e.target.value })
                      }
                    />
                    <datalist id="spaces">
                      {spaces.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </datalist>
                  </label>
                </div>
                <label>
                  Content
                  <textarea
                    required
                    spellCheck={false}
                    maxLength={50000}
                    value={draft.body}
                    onChange={(e) => edit({ ...draft, body: e.target.value })}
                  />
                </label>
              </>
            ) : (
              <p>
                {modal === "Shortcuts" ? (
                  <>
                    Global search ·{" "}
                    {shortcut ? "Ctrl + Shift + Space" : "Unavailable"}
                    <br />
                    Search · Ctrl + K<br />
                    New clip · Ctrl + N<br />
                    Navigate · ↑ / ↓<br />
                    Copy · Enter
                    <br />
                    Close dialog or clear search · Esc
                  </>
                ) : modal === "Delete clip?" ? (
                  "This permanently removes the selected clip from every workspace."
                ) : (
                  "While ClipSync runs, new clipboard text including passwords and tokens may be saved in plain text on this device. Inbox keeps up to 300 unpinned clips. Click Capturing to pause."
                )}
              </p>
            )}
            <button
              disabled={
                !!draft &&
                (!draft.body.trim() || !memberships(draft.space).length)
              }
              className="primary"
            >
              {draft
                ? "Save clip"
                : modal === "Shortcuts"
                  ? "Done"
                  : modal === "Delete clip?"
                    ? "Delete"
                    : "Enable capture"}
            </button>
          </form>
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
