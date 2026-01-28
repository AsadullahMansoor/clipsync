import { DatabaseSync } from "node:sqlite";
export const kinds = ["Code", "Command", "Regex", "Text"] as const;
export interface Clip {
  id: number;
  title: string;
  body: string;
  kind: (typeof kinds)[number];
  space: string;
  pinned: number;
  updated: number;
}
export class Library {
  db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`CREATE TABLE IF NOT EXISTS clips(
   id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL,
   kind TEXT NOT NULL, space TEXT NOT NULL, pinned INTEGER DEFAULT 0,
   updated INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY);`);
  }
  list() {
    return this.db
      .prepare("SELECT * FROM clips ORDER BY updated DESC,id DESC")
      .all() as unknown as Clip[];
  }
  save(c: Omit<Clip, "updated">) {
    if (
      !kinds.includes(c.kind) ||
      !c.body.trim() ||
      c.body.length > 50000 ||
      !c.title.trim() ||
      c.title.length > 100 ||
      !c.space.replaceAll(",", "").trim() ||
      c.space.length > 40 ||
      !Number.isSafeInteger(c.id)
    )
      throw Error("Invalid clip");
    const fields = [
      c.title.trim(),
      c.body,
      c.kind,
      c.space
        .trim()
        .replace(/^,+|,+$/g, "")
        .trim(),
      Number(!!c.pinned),
      Date.now(),
    ];
    if (c.id) {
      this.db
        .prepare(
          "UPDATE clips SET title=?,body=?,kind=?,space=?,pinned=?,updated=? WHERE id=?",
        )
        .run(...fields, c.id);
      return c.id;
    }
    return Number(
      this.db
        .prepare(
          "INSERT INTO clips(title,body,kind,space,pinned,updated) VALUES(?,?,?,?,?,?)",
        )
        .run(...fields).lastInsertRowid,
    );
  }
  remove(id: number) {
    this.db.prepare("DELETE FROM clips WHERE id=?").run(id);
  }
  capture(body: string) {
    if (
      !body.trim() ||
      body.length > 50000 ||
      this.db.prepare("SELECT id FROM clips WHERE body=?").get(body)
    )
      return false;
    this.save({
      id: 0,
      title: body.trim().split("\n")[0].slice(0, 80),
      body,
      kind: "Text",
      space: "Inbox",
      pinned: 0,
    });
    this.db.exec(
      "DELETE FROM clips WHERE id IN (SELECT id FROM clips WHERE space='Inbox' AND pinned=0 ORDER BY updated DESC,id DESC LIMIT -1 OFFSET 300)",
    );
    return true;
  }
  get enabled() {
    return !!this.db
      .prepare("SELECT * FROM settings WHERE key='capture'")
      .get();
  }
  set enabled(on: boolean) {
    this.db.exec(
      on
        ? "INSERT OR IGNORE INTO settings VALUES('capture')"
        : "DELETE FROM settings WHERE key='capture'",
    );
  }
}
