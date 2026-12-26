// Keep the panel's styles local to its own slot, including when multiple tabs are open.
export const boardStyle = `
.swh-panel {
  --ink:var(--dsw-alias-label-primary,#181921);
  --dim:var(--dsw-alias-label-secondary,#636572);
  --mute:color-mix(in srgb,var(--ink) 62%,var(--paper));
  --paper:var(--dsw-alias-bg-layer-1,#fff);
  --line:var(--dsw-alias-border-l2,#1517241c);
  --flat:color-mix(in srgb,var(--ink) 6%,var(--paper));
  --accent:#375bb8;
  --live:#269656;
  --warning:#bd3e2d;
  --gap:16px;
  container-type:inline-size;
  display:flex; flex:1 1 auto; flex-direction:column; min-height:0; height:100%; min-width:0;
  overflow:hidden; color:var(--ink); background:var(--paper);
  font:13px/1.5 var(--dsw-font-family,system-ui); text-align:left; color-scheme:light;
  &, & * {box-sizing:border-box}
  & svg {display:block; flex:none}
  & button, & input, & select, & textarea {
    outline:0; appearance:none; background:none; color:inherit; border:0;
    border-radius:5px; font:inherit; padding:0; margin:0; min-width:0; letter-spacing:normal;
  }
  & button, & select {cursor:pointer}
  & button {display:inline-flex; align-items:center; justify-content:center; gap:5px}
  & button:hover:not(:disabled), & select:hover {color:var(--ink); background:var(--flat)}
  & button:disabled {opacity:.38; cursor:default}
  & button:focus-visible, & select:focus-visible, & input[type=range]:focus-visible,
  & [role=button]:focus-visible {outline:2px solid var(--accent); outline-offset:1px}
  & input::placeholder, & textarea::placeholder {color:var(--mute)}
  & .cut {display:block; min-width:0; white-space:nowrap; text-overflow:ellipsis; overflow:hidden}
  & .row {display:flex; align-items:center; gap:6px; min-width:0}
  & .fill {flex:1 1 auto; min-width:0}
  & .column {flex-direction:column; min-height:0; position:relative}
  & .fine {font-size:12px; color:var(--mute)}
  & .scroll {min-height:0; overflow:auto; overscroll-behavior:contain; scrollbar-width:thin}
  & .title {flex:none; padding:13px var(--gap) 7px; font-size:14px; line-height:21px; font-weight:600}
  & .live {display:inline-flex; align-items:center; gap:6px; font-size:12px; color:var(--mute); font-weight:400; white-space:nowrap}
  & .dot {display:inline-block; flex:none; height:7px; width:7px; border-radius:50%; border:1.4px solid currentColor}
  & .on {color:var(--live); background:currentColor; box-shadow:0 0 0 3px color-mix(in srgb,var(--live) 10%,transparent)}
  & .tabs {display:flex; flex:none; padding-inline:var(--gap); border-bottom:1px solid var(--line); gap:20px; overflow-x:auto; scrollbar-width:thin}
  & .tabs button {position:relative; color:var(--mute); font-size:13.5px; font-weight:500; padding-block:8px; border-radius:0; flex:none; white-space:nowrap}
  & .tabs button[aria-selected=true], & .tabs button:hover:not(:disabled) {color:var(--ink); background:none}
  & .tabs button[aria-selected=true]::after {content:''; position:absolute; inset:auto 0 0; height:1.5px; background:currentColor; border-radius:2px}
  & .tabs button span {font-weight:400; font-variant-numeric:tabular-nums}
  & .tools {flex:none; padding:12px var(--gap) 9px}
  & .search {height:32px; gap:9px; border-radius:8px; padding-inline:11px; background:var(--flat); color:var(--mute)}
  & .search input {color:var(--ink); width:0}
  & .search:focus-within, & .compose:focus-within {box-shadow:0 0 0 1px var(--accent)}
  & .square {width:28px; height:28px; color:var(--mute); flex:none}
  & .square[aria-pressed=true] {background:var(--flat); color:var(--accent)}
  & .filters {flex-wrap:wrap; gap:9px; padding-top:10px; font-size:12px; color:var(--mute)}
  & select {padding:4px 6px; appearance:auto; max-width:100%; color:var(--dim)}
  & select option {color:var(--ink); background:var(--paper)}
  & .filters select {min-width:80px; background:var(--flat)}
  & .toggle {font-size:12px; white-space:nowrap; padding:3px 1px; color:var(--mute)}
  & .toggle i {display:block; position:relative; width:24px; height:14px; background:color-mix(in srgb,var(--ink) 23%,var(--paper)); border-radius:8px}
  & .toggle i::after {content:''; position:absolute; left:2px; top:2px; border-radius:50%; width:10px; height:10px; background:var(--paper)}
  & .toggle[aria-checked=true] i {background:var(--accent)}
  & .toggle[aria-checked=true] i::after {left:12px}
  & .feed {padding:2px var(--gap) 12px; overflow-anchor:none}
  & .post {align-items:flex-start; gap:12px; padding:11px 0; line-height:20px; user-select:text}
  & .post > .fill {overflow:hidden}
  & .posthead {align-items:center; line-height:18px; min-height:18px}
  & .posthead b {font-weight:600; flex-shrink:1}
  & .route {min-width:30px; flex:1 3 auto; color:var(--mute); font-size:12px}
  & .stamp {margin-left:auto; flex:none; white-space:nowrap; font:11px/18px var(--ds-font-family-code,monospace); color:var(--mute)}
  & .bee {width:32px; height:28px; flex:none; display:grid; place-items:center; position:relative;
    border-radius:8px; background-color:color-mix(in srgb,var(--bee) 18%,var(--paper));
    border:1px solid color-mix(in srgb,var(--bee) 12%,var(--line))}
  & .bee.lead {background:var(--flat); border-color:var(--line)}
  & .bee .hex {position:absolute; inset:0; margin:auto; color:var(--line)}
  & .bee .dot {position:absolute; right:-2px; bottom:-2px; box-shadow:0 0 0 2px var(--paper)}
  & .body {display:block; position:relative; margin-top:2px; white-space:pre-wrap; overflow-wrap:anywhere; color:var(--dim)}
  & .body[role=button] {cursor:pointer}
  & .folded {max-height:40px; overflow:hidden; mask-image:linear-gradient(black 52%,transparent)}
  & .body[role=button]:hover {color:var(--ink)}
  & .body:focus-visible {outline-offset:-2px}
  & .verdict {font-size:12px; font-weight:600; margin-right:3px; color:var(--live)}
  & .changes {color:var(--warning)}
  & code {display:inline; font:12px/1.4 var(--ds-font-family-code,monospace); padding:1px 4px; color:var(--accent); background:var(--flat); border-radius:4px}
  & mark {background:#f9c44655; color:inherit; border-radius:3px}
  & .new {gap:8px; color:var(--accent); font-size:11px; margin:5px auto}
  & .new::before, & .new::after {content:''; height:1px; flex:1; background:currentColor; opacity:.35}
  & .section {margin:11px 0 2px; color:var(--mute); font-size:11px; letter-spacing:.07em; font-weight:600}
  & .members {padding:1px var(--gap) 12px}
  & .member {align-items:flex-start; gap:11px; width:100%; text-align:left; justify-content:flex-start;
    padding:10px 8px; margin-inline:-8px; width:calc(100% + 16px); border-radius:8px}
  & .member .model {font-size:11px; text-align:right; color:var(--mute); margin-left:auto; max-width:47%}
  & .member .task {color:var(--dim); font-size:12px; margin-top:2px}
  & .member b {font-weight:600}
  & .empty {display:flex; flex-direction:column; align-items:center; text-align:center; margin:auto; gap:9px; padding:48px 24px; color:var(--mute)}
  & .empty strong {margin-top:5px; color:var(--ink); font-size:14px; font-weight:500}
  & .empty p {margin:0; max-width:25em; line-height:1.8}
  & .playback {padding:12px var(--gap) 0}
  & .playback input[type=range] {width:0; min-width:28px; appearance:auto; accent-color:var(--dim); height:14px; cursor:pointer}
  & .playback .play {color:var(--ink); background:var(--flat)}
  & .playback .live {padding:4px 6px}
  & .playback .options {margin-top:6px; flex-wrap:wrap; gap:4px 9px; color:var(--mute); font-size:12px}
  & .playback .elapsed {margin-right:auto; white-space:nowrap; font-variant-numeric:tabular-nums}
  & .elapsed b {color:var(--ink); font-weight:500}
  & .playback select {padding:2px 0; color:var(--mute)}
  & .diagram {width:100%; margin:8px auto 0; max-width:760px; overflow:hidden}
  & .diagram .link {color:color-mix(in srgb,var(--ink) 39%,var(--paper))}
  & .diagram .active {color:var(--accent)}
  & .diagram .node[role=button] {cursor:pointer}
  & .diagram .node[role=button]:is(:hover,:focus-visible) rect {fill:var(--flat); stroke:var(--accent)}
  & .legend {display:flex; flex-wrap:wrap; gap:5px 16px; font-size:11px; align-items:center; color:var(--mute); padding:6px var(--gap) 10px}
  & .legend .ring {display:inline-block; border:1px dashed currentColor; width:16px; height:10px; border-radius:9px}
  & .graph-post {margin:8px var(--gap); border-top:1px solid var(--line)}
  & .stats {padding:var(--gap); font-variant-numeric:tabular-nums; user-select:text; overflow-wrap:anywhere}
  & .stats strong {font-weight:600}
  & .stat-team {padding:12px; background:var(--flat); border-radius:12px}
  & .stat-team strong {font-size:14px}
  & .stat-entry {border-top:1px solid var(--line); padding:13px 1px}
  & .stat-entry .row {gap:9px}
  & .stat-clock {font-size:12px; flex:none; color:var(--dim); white-space:nowrap}
  & .stat-clock time {font:12px var(--ds-font-family-code,monospace)}
  & .stat-grid {display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; margin:9px 0 6px}
  & .stat-grid div:nth-child(2) {text-align:center}
  & .stat-grid div:last-child {text-align:right}
  & .stat-grid dt {font-size:11px; color:var(--dim)}
  & .stat-grid dd {font-size:14px; margin:0; font-weight:500; line-height:1.35}
  & .stat-team dd {font-size:17px; font-weight:600}
  & .stat-team .stat-grid div:last-child dd {color:var(--accent)}
  & .stat-cache {display:flex; justify-content:space-between; flex-wrap:wrap; gap:2px 8px; font-size:12px; color:var(--dim)}
  & .stat-cache b {font-weight:500; color:var(--ink)}
  & .stat-track {background:var(--line); margin-top:8px; height:4px; border-radius:6px}
  & .stat-track i {display:block; height:100%; background:var(--accent); border-radius:inherit}
  & .stat-help {margin:9px 0 12px; line-height:1.65}
  & .stat-note {color:var(--dim); margin:6px 0 0; font-size:12px}
  & .error {color:var(--warning); font-size:12px; overflow-wrap:anywhere}
  & .bottom {flex:none; border-top:1px solid var(--line); padding:10px var(--gap)}
  & .confirm {color:var(--dim); overflow-wrap:anywhere}
  & .confirm .row {margin-top:7px; justify-content:flex-end}
  & .confirm button {background:var(--flat); padding:5px 10px; font-size:12px}
  & .confirm .danger {color:var(--warning)}
  & .confirm .danger:hover:not(:disabled) {color:white; background:#bd3e2d}
  & .halt {width:20px; height:20px}
  & .halt:hover:not(:disabled) {color:var(--warning)}
  & .member:disabled {opacity:.78}
  & .compose {padding:6px 7px; border-radius:12px; background:var(--flat)}
  & .compose select {max-width:39%; text-overflow:ellipsis; padding:4px 0; color:var(--accent); font-size:12px}
  & .compose textarea {resize:none; line-height:20px; padding-left:4px}
  & .compose .publish {height:26px; width:26px; border-radius:50%; color:var(--paper); background:var(--ink); flex:none}
  & .compose .publish:hover:not(:disabled) {color:var(--paper); background:var(--accent)}
  & .bottom .error {max-height:80px; overflow:auto; margin-top:6px}
  & .follow {position:absolute; bottom:10px; align-self:center; border-radius:20px; padding:5px 12px;
    background:var(--paper); border:1px solid var(--line); color:var(--accent); box-shadow:0 2px 8px #0001; font-size:12px}
  & .clear {margin-top:8px; background:var(--flat); padding:2px 6px; overflow-wrap:anywhere}
}
body[data-ds-dark-theme] .swh-panel {
  color-scheme:dark; --paper:#0d0d10; --flat:#1b1b1e; --accent:#9ab9ed; --live:#88bd74;
  --warning:#ff9c90; --dim:#bebfc8; --ink:#f8f8fa; --mute:#92939c;
}
@container (max-width:380px) {
  .swh-panel > * {--gap:11px}
  .swh-panel .tabs {gap:16px}
  .swh-panel .post {gap:8px}
  .swh-panel .posthead {flex-wrap:wrap; gap:1px 5px}
  .swh-panel .posthead .route {order:3; flex-basis:100%}
  .swh-panel .playback .row {gap:3px}
  .swh-panel .playback .options {gap:2px 9px}
  .swh-panel .playback .square {width:24px}
}
@container (max-width:315px) {
  .swh-panel .tabs {gap:10px}
  .swh-panel .tabs button {font-size:12px; gap:3px}
  .swh-panel .stat-team {padding:10px}
  .swh-panel .stat-team dd {font-size:14px}
  .swh-panel .stat-entry .bee {display:none}
  .swh-panel .stat-grid dd {font-size:13px}
}
@container (max-width:280px) {
  .swh-panel .tabs button span {display:none}
  .swh-panel .stat-grid {grid-template-columns:minmax(0,1fr); gap:3px}
  .swh-panel .stat-grid div {display:flex; align-items:baseline; gap:4px; justify-content:space-between}
  .swh-panel .stat-cache {display:block}
  .swh-panel .stat-cache span {display:flex; justify-content:space-between}
  .swh-panel .stat-entry .row {flex-wrap:wrap}
  .swh-panel .stat-entry .fill {flex-basis:95px}
  .swh-panel .post .bee, .swh-panel .stamp time {display:none}
}
`
