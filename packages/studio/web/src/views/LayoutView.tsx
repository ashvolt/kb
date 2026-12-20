import { useEffect, useMemo, useState } from "react";
import { ApiError, api, type LayoutFile, type LayoutFileKind, type LayoutPage } from "../api";
import { Editor } from "../Editor";
import { Markdown } from "../Markdown";
import { TemplateEditor } from "../TemplateEditor";
import { go, href, useKb } from "../store";

const KIND: Record<LayoutFileKind, { icon: string; label: string; hint: string }> = {
  generated: { icon: "", label: "from the KB", hint: "Rebuilt from the knowledge base on every run. Change the KB pages it lists to change its content, or Edit layout to change the page itself." },
  document: { icon: "doc", label: "document", hint: "A composed document (BRD, HLD…) rendered from the knowledge base. Change the KB pages it lists to change its content, or Edit template to change the document." },
  people: { icon: "people", label: "written by people", hint: "kbx cannot find this in code. Add pages to this folder: they are listed here." },
  template: { icon: "template", label: "template", hint: "Copied once from the layout; yours to change. New pages in this folder start from it." },
  sample: { icon: "sample", label: "sample", hint: "An example page, copied once from the layout; yours to change." },
  page: { icon: "page", label: "page", hint: "A page people added to this folder." },
};

interface Folder {
  dir: string;
  readme?: LayoutFile;
  folders: Folder[];
  files: LayoutFile[];
}

function buildTree(files: LayoutFile[]): Folder {
  const root: Folder = { dir: ".", folders: [], files: [] };
  const byDir = new Map<string, Folder>([[".", root]]);
  const folder = (dir: string): Folder => {
    let f = byDir.get(dir);
    if (f) return f;
    f = { dir, folders: [], files: [] };
    byDir.set(dir, f);
    const parent = dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : ".";
    folder(parent).folders.push(f);
    return f;
  };
  for (const file of files) {
    const dir = file.path.includes("/") ? file.path.slice(0, file.path.lastIndexOf("/")) : ".";
    const f = folder(dir);
    if (file.path.split("/").pop() === "README.md") f.readme = file;
    else f.files.push(file);
  }
  const sort = (f: Folder) => {
    f.folders.sort((a, b) => a.dir.localeCompare(b.dir));
    f.folders.forEach(sort);
  };
  sort(root);
  return root;
}

const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : ".");
const folderName = (dir: string) => (dir === "." ? "Home" : dir.split("/").pop()!.replace(/-/g, " "));

/** A documentation tree (e.g. the SDLC tree in kb/_sdlc), rendered live from the KB. */
export function LayoutView({ name, path }: { name: string; path?: string }) {
  const { version } = useKb();
  const [files, setFiles] = useState<LayoutFile[] | null>(null);
  const [dir, setDir] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const current = path ?? "README.md";

  useEffect(() => {
    setErr(null);
    api.layoutFiles(name).then(
      (r) => {
        setFiles(r.files);
        setDir(r.dir);
      },
      (e: Error) => setErr(e.message),
    );
  }, [name, version]);

  const tree = useMemo(() => (files ? buildTree(files) : null), [files]);

  if (err) return <p className="error">{err}</p>;
  if (!tree) return <p className="empty">Loading…</p>;
  return (
    <div className="layout">
      <nav className="layout-tree">
        <div className="muted small layout-root">
          kb/{dir}/ <span className="pill">{name}</span>
        </div>
        <FolderItem name={name} folder={tree} current={current} depth={0} />
      </nav>
      <LayoutPageView key={`${name}/${current}`} name={name} path={current} files={files!} onCreated={(p) => api.layoutFiles(name).then((r) => (setFiles(r.files), go("tree", name, p)))} />
    </div>
  );
}

function FolderItem({ name, folder, current, depth }: { name: string; folder: Folder; current: string; depth: number }) {
  const inside = current === folder.readme?.path || (folder.dir !== "." && current.startsWith(folder.dir + "/"));
  const [open, setOpen] = useState(depth === 0 || inside);
  useEffect(() => {
    if (inside) setOpen(true);
  }, [inside]);
  const hasChildren = folder.folders.length + folder.files.length > 0;
  const readme = folder.readme;
  return (
    <div>
      {depth > 0 && (
        <div className={`tree-row ${readme && current === readme.path ? "active" : ""}`} style={{ paddingLeft: depth * 12 - 8 }}>
          <button className="caret link" onClick={() => setOpen(!open)} disabled={!hasChildren}>
            {hasChildren ? (open ? "▾" : "▸") : ""}
          </button>
          {readme ? (
            <a href={href("tree", name, readme.path)} title={KIND[readme.kind].hint}>
              {folderName(folder.dir)} {readme.kind !== "generated" && <span className="kind">{KIND[readme.kind].icon}</span>}
            </a>
          ) : (
            <span className="muted">{folderName(folder.dir)}</span>
          )}
        </div>
      )}
      {open && (
        <>
          {depth === 0 && readme && (
            <div className={`tree-row ${current === readme.path ? "active" : ""}`}>
              <a href={href("tree", name, readme.path)}>Overview</a>
            </div>
          )}
          {folder.folders.map((f) => (
            <FolderItem key={f.dir} name={name} folder={f} current={current} depth={depth + 1} />
          ))}
          {folder.files.map((f) => (
            <div key={f.path} className={`tree-row ${current === f.path ? "active" : ""}`} style={{ paddingLeft: (depth + 1) * 12 + 4 }}>
              <a href={href("tree", name, f.path)} title={KIND[f.kind].hint}>
                {f.title} {KIND[f.kind].icon && <span className="kind">{KIND[f.kind].icon}</span>}
              </a>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

function LayoutPageView({ name, path, files, onCreated }: { name: string; path: string; files: LayoutFile[]; onCreated: (path: string) => void }) {
  const { version } = useKb();
  const [page, setPage] = useState<LayoutPage | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (editing) return; // keep the person's edits; a save checks for changes on disk
    setErr(null);
    api.layoutPage(name, path).then(setPage, (e: Error) => setErr(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, path, version, reload]);

  if (err) return <p className="error">{err}</p>;
  if (!page) return <p className="empty">Loading…</p>;
  const kind = KIND[page.kind];
  const folder = dirOf(page.path);
  const readme = files.find((f) => f.path === (folder === "." ? "README.md" : `${folder}/README.md`));
  const canAdd = page.path.endsWith("README.md") && page.kind !== "document" && !/(^|\/)(Templates|Samples)$/.test(folder);

  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api.saveLayoutPage(name, path, draft, page.rev);
      setPage({ ...page, markdown: draft, rev: r.rev });
      setEditing(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setConflict(true);
      else setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    const title = prompt(`Title of the new page in ${folderName(folder)}:`)?.trim();
    if (!title) return;
    try {
      const r = await api.newLayoutPage(name, folder, title);
      onCreated(r.path);
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  if (editingTemplate)
    return (
      <article className="page">
        <TemplateEditor
          target={{ layout: name, path: page.path }}
          onDone={(changed) => {
            setEditingTemplate(false);
            if (changed) setReload((x) => x + 1);
          }}
        />
      </article>
    );

  return (
    <article className="page">
      {conflict && (
        <div className="banner warn">
          This page changed on disk while you were editing.{" "}
          <button
            onClick={() => {
              setConflict(false);
              setEditing(false);
              api.layoutPage(name, path).then(setPage);
            }}
          >
            Reload (discard my edits)
          </button>
        </div>
      )}
      <div className="crumbs">
        <span className="type">
          {kind.icon} {kind.label}
        </span>
        <code>kb/{page.out}</code>
        {readme && readme.path !== page.path && (
          <a href={href("tree", name, readme.path)}>↑ {folderName(folder)}</a>
        )}
        <span className="grow" />
        {canAdd && (
          <button onClick={() => void add()} title="Add a page to this folder (starts from the folder's template)">
            + Add page here
          </button>
        )}
        {!page.editable && (
          <button
            onClick={() => setEditingTemplate(true)}
            title={page.kind === "document" ? "Change the document's template (headings, text, tables)" : "Change this page's layout: its text and which tables and lists it shows from the KB"}
          >
            {page.kind === "document" ? "Edit template" : "Edit layout"}
          </button>
        )}
        {page.editable &&
          (editing ? (
            <>
              <button onClick={() => setEditing(false)} disabled={busy}>
                Cancel
              </button>
              <button className="primary" onClick={() => void save()} disabled={busy}>
                {busy ? "Saving…" : "Save"}
              </button>
            </>
          ) : (
            <button
              className="primary"
              onClick={() => {
                setDraft(page.markdown);
                setEditing(true);
              }}
            >
              Edit
            </button>
          ))}
      </div>
      <div className="hint">{kind.hint}</div>
      {err && <div className="banner error">{err}</div>}
      {page.needs.length > 0 && (
        <div className="banner warn needs">
          <strong>Parts of this page are empty</strong> because the KB has no pages of these types yet:
          <ul>
            {page.needs.map((n) => (
              <li key={n.type}>
                <b>{n.type}</b>: {n.how}
              </li>
            ))}
          </ul>
        </div>
      )}
      {page.warnings.length > 0 && (
        <details className="warnings">
          <summary>{page.warnings.length} warning(s)</summary>
          <ul>
            {page.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </details>
      )}
      {editing ? <Editor key={page.rev} md={draft} basePath={page.out} onChange={setDraft} /> : <Markdown md={page.markdown} basePath={page.out} />}
    </article>
  );
}
