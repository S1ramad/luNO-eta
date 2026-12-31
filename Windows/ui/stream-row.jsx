import { streamMetadata } from "../../WebCore/src/streams.js";
import { Icon } from "./kit.jsx";
import { DOUBT } from "../../WebCore/src/versiones.js";

export function StreamRow({ version, active, onClick }) {
  const m = version.meta || streamMetadata({ name: version.name, behaviorHints: { filename: version.filename, videoSize: version.size } });
  const release = version.filename || m.release;
  return <button type="button" class={"stream-row " + (active ? "chosen" : "")} aria-pressed={active} onClick={onClick}>
    <span class="stream-main"><b>{m.provider}{m.cache && <small class="cache-tag">{m.cache}</small>}</b>
      <span class="stream-tags">{m.tags.map(t => <small key={t}>{t}</small>)}</span>
      {release && <small class="stream-file" title={release}>{release}</small>}
      {(version.limit || version.doubt) && <small class={version.doubt || !version.limit?.turns ? "bad" : ""}>{version.limit?.text || DOUBT}</small>}
    </span>
    <span class="stream-meta">
      {!!m.languages.length && <small class="stream-languages">{m.languages.join(" · ")}</small>}
      {m.sizeLabel && <strong class={m.heavy ? "heavy" : ""}>{m.sizeLabel}</strong>}
    </span>
    <span class="stream-check">{active && <Icon name="check_circle" />}</span>
  </button>;
}
