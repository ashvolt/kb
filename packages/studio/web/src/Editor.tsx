import { useEffect, useRef } from "react";
import { Crepe } from "@milkdown/crepe";
import "@milkdown/crepe/theme/common/style.css";
import "@milkdown/crepe/theme/frame.css";
import { assetUrl, uploadImage } from "./assets";

/**
 * WYSIWYG Markdown editor (Milkdown Crepe). Markdown in, Markdown out:
 * the file on disk stays plain, diffable Markdown.
 */
export function Editor({ md, onChange, placeholder, basePath }: { md: string; onChange: (md: string) => void; placeholder?: string; basePath: string }) {
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef(onChange);
  latest.current = onChange;

  useEffect(() => {
    if (!host.current) return;
    const crepe = new Crepe({
      root: host.current,
      defaultValue: md,
      featureConfigs: {
        [Crepe.Feature.Placeholder]: { text: placeholder ?? "Write here…  Type / for blocks", mode: "doc" },
        // Images are stored in the KB (_assets/images) with relative links, so files stay portable.
        [Crepe.Feature.ImageBlock]: {
          proxyDomURL: (url) => assetUrl(basePath, url),
          onUpload: (file) => uploadImage(basePath, file),
        },
      },
    });
    let ready = false;
    crepe.on((l) => {
      l.markdownUpdated((_ctx, markdown, prev) => {
        if (ready && markdown !== prev) latest.current(markdown);
      });
    });
    crepe.create().then(() => {
      ready = true;
    });
    return () => {
      void crepe.destroy();
    };
    // The editor owns its content after mount; remount (via `key`) to load new markdown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div className="editor" ref={host} />;
}
