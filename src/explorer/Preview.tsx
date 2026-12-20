import { useEffect, useState } from "react";
import type { Entry } from "../lib/types";
import { api, errorText } from "../lib/api";
import { formatDate, formatSize, kindOf, SHELL_IMAGE } from "../lib/format";
import { SyncBadge } from "../ui/FileIcon";
import { AppIcon, SysIcon } from "./apps";
import { FilePen, Grid3x3 } from "lucide-react";
import { canEdit } from "../editor/editorText";

const TEXT_PREVIEW_LIMIT = 5 * 1024 * 1024;

/** The last column: a look at the selected file and its details. */
export function Preview({
  entry,
  contents = true,
  onUninstall,
  mediaCount = 0,
  onSeeAll,
  onEdit,
}: {
  entry: Entry;
  contents?: boolean;
  onUninstall?: (entry: Entry) => void;
  /** How many photos/videos the folder has, for the "See all" button. */
  mediaCount?: number;
  onSeeAll?: () => void;
  /** Open a text file in an editor tab. */
  onEdit?: (path: string) => void;
}) {
  if (entry.appId) return <AppPreview entry={entry} onUninstall={onUninstall} />;
  return <FilePreview entry={entry} contents={contents} mediaCount={mediaCount} onSeeAll={onSeeAll} onEdit={onEdit} />;
}

/** An installed app: its icon, name and an Open button. */
function AppPreview({ entry, onUninstall }: { entry: Entry; onUninstall?: (entry: Entry) => void }) {
  return (
    <aside className="preview">
      <div className="preview-media icon-only">
        <AppIcon id={entry.appId!} size={72} fetch={96} />
      </div>
      <h2 className="preview-name">{entry.name}</h2>
      <dl className="preview-meta">
        <dt>Type</dt>
        <dd>App</dd>
      </dl>
      <div className="preview-actions">
        <button className="preview-open" onClick={() => api.launchApp(entry.appId!)}>
          Open
        </button>
        {onUninstall && (
          <button className="preview-open danger" onClick={() => onUninstall(entry)}>
            Uninstall…
          </button>
        )}
      </div>
    </aside>
  );
}

function FilePreview({
  entry,
  contents,
  mediaCount,
  onSeeAll,
  onEdit,
}: {
  entry: Entry;
  contents: boolean;
  mediaCount: number;
  onSeeAll?: () => void;
  onEdit?: (path: string) => void;
}) {
  const kind = kindOf(entry.extension, entry.isDir);
  // Loaded text and thumbnails are kept with their path: another file never shows them.
  const [loaded, setLoaded] = useState<{ path: string; text: string | null } | null>(null);
  const [thumb, setThumb] = useState<{ path: string; url: string | null; error?: string } | null>(null);
  // Online-only files aren't read: that would make the sync app download them.
  const online = entry.sync === "cloud";
  // With "Show preview" off, only the icon, details and open buttons are shown.
  const pdf = contents && kind === "pdf" && !online;
  const media = kind === "image" || kind === "video" || kind === "audio";

  const wantsText = contents && !online && !media && !pdf && kind !== "office" && !(entry.size > TEXT_PREVIEW_LIMIT);
  const text = wantsText && loaded?.path === entry.path ? loaded.text : null;
  useEffect(() => {
    if (!wantsText) return;
    let cancelled = false;
    const path = entry.path;
    api
      .readTextPreview(path)
      .then((t) => !cancelled && setLoaded({ path, text: t }))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [entry.path, entry.size, wantsText]);

  // Online-only photos, videos and PDFs: the sync app (OneDrive, iCloud...) hands Windows a
  // thumbnail from the cloud, the same one Explorer shows, without downloading the file.
  const cloudPicture = online && (kind === "image" || kind === "video" || kind === "pdf");
  // HEIC, TIFF, RAW...: the window can't draw these, so Windows makes the picture.
  const shellPicture = kind === "image" && SHELL_IMAGE.includes(entry.extension ?? "");
  // Anything we can't draw ourselves: ask Windows for the page preview it makes for Explorer.
  const wantsThumb = contents && (cloudPicture || shellPicture || (!media && !pdf && kind !== "text"));
  useEffect(() => {
    if (!wantsThumb) return;
    let cancelled = false;
    api
      .thumbnail(entry.path, 1024, online && !cloudPicture)
      .then((url) => !cancelled && setThumb({ path: entry.path, url }))
      .catch((e) => !cancelled && setThumb({ path: entry.path, url: null, error: errorText(e) }));
    return () => {
      cancelled = true;
    };
  }, [entry.path, wantsThumb, online, cloudPicture]);

  const src = api.fileUrl(entry.path);
  const thumbUrl = thumb?.path === entry.path ? thumb.url : null;
  const thumbLoading = wantsThumb && (thumb?.path !== entry.path || (!thumb.url && !thumb.error));

  return (
    <aside className={`preview ${pdf ? "wide" : ""}`}>
      <div className={`preview-media ${pdf ? "pdf" : ""} ${contents ? "" : "icon-only"}`}>
        {!contents ? (
          <SysIcon path={entry.path} ext={entry.extension} isDir={false} size={64} />
        ) : pdf ? (
          <iframe className="preview-pdf" src={src} title={entry.name} />
        ) : kind === "image" && !online && !shellPicture ? (
          <img src={src} alt={entry.name} />
        ) : kind === "video" && !online ? (
          <video src={src} controls muted />
        ) : kind === "audio" && !online ? (
          <audio src={src} controls />
        ) : text != null ? (
          <pre className="preview-text">{text}</pre>
        ) : thumbUrl ? (
          <img className="preview-page" src={thumbUrl} alt={`Preview of ${entry.name}`} />
        ) : thumbLoading ? (
          <div className="preview-loading">Loading preview…</div>
        ) : online ? (
          <div className="preview-cloud">
            <SyncBadge state="cloud" />
            <span>Online-only. Opening it will download it.</span>
          </div>
        ) : (
          <SysIcon path={entry.path} ext={entry.extension} isDir={false} size={96} />
        )}
      </div>
      <h2 className="preview-name">{entry.name}</h2>
      <dl className="preview-meta">
        <dt>Type</dt>
        <dd>{entry.extension ? `${entry.extension.toUpperCase()} file` : "File"}</dd>
        <dt>Size</dt>
        <dd>{formatSize(entry.size)}</dd>
        {entry.sync && (
          <>
            <dt>Sync</dt>
            <dd>
              {entry.sync === "cloud"
                ? "Online-only"
                : entry.sync === "pinned"
                  ? "Always on this device"
                  : "On this device"}
            </dd>
          </>
        )}
        <dt>Modified</dt>
        <dd>{formatDate(entry.modified)}</dd>
        <dt>Created</dt>
        <dd>{formatDate(entry.created)}</dd>
      </dl>
      <div className="preview-actions">
        <button className="preview-open" onClick={() => api.open(entry.path)}>
          Open
        </button>
        {onEdit && canEdit(entry) && (
          <button className="preview-open secondary" onClick={() => onEdit(entry.path)}>
            <FilePen size={13} /> Edit in tab
          </button>
        )}
        <button className="preview-open secondary" onClick={() => api.openWith(entry.path)}>
          Open with…
        </button>
        {onSeeAll && mediaCount > 1 && (kind === "image" || kind === "video") && (
          <button
            className="preview-open secondary"
            onClick={onSeeAll}
            title="Show every photo and video in this folder (Ctrl+G)"
          >
            <Grid3x3 size={13} /> See all ({mediaCount})
          </button>
        )}
      </div>
    </aside>
  );
}
