const escape = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function infographic(spec) {
  if (!["bars", "flow"].includes(spec.type)) throw new Error('animation.type must be "bars" or "flow", or supply animation.html');
  if (!Array.isArray(spec.items) || !spec.items.length || spec.items.length > 6) throw new Error("an infographic needs 1–6 items");
  if (spec.type === "bars" && spec.items.some((item) => !Number.isFinite(item.value) || item.value < 0)) throw new Error("bar values must be finite and nonnegative");
  const maximum = Math.max(1, ...spec.items.map((item) => item.value ?? 0));
  const rows = spec.items.map((item) => spec.type === "bars"
    ? `<div class="row"><div class="label">${escape(item.label)}</div><div class="rail"><div class="bar" style="width:${item.value / maximum * 100}%"></div></div><div class="value">${escape(item.value)} ${escape(spec.unit)}</div></div>`
    : `<div class="node">${escape(item.label)}${item.detail ? `<small>${escape(item.detail)}</small>` : ""}</div>`).join(spec.type === "flow" ? '<div class="arrow">→</div>' : "");
  return `<!doctype html><meta charset="utf-8"><style>
    *{box-sizing:border-box}body{margin:0;background:#111;color:#eee;font-family:system-ui,sans-serif}
    main{padding:100px 120px;width:1920px;height:1080px;display:flex;flex-direction:column;justify-content:center;gap:52px}
    h1{font-size:64px;margin:0}section{display:flex;flex-direction:column;gap:32px}.row{display:grid;grid-template-columns:320px 1fr 210px;gap:28px;align-items:center;font-size:38px}
    .rail{height:56px;background:#242424;border-radius:8px;overflow:hidden}.bar{height:100%;background:#64a4ff;transform-origin:left;transform:scaleX(0)}
    .value{opacity:0}.flow{flex-direction:row;gap:18px;align-items:center}.node{padding:28px;background:#252525;border:2px solid #64a4ff;border-radius:12px;font-size:34px;flex:1;opacity:0}
    small{display:block;font-size:28px;margin-top:16px}.arrow{font-size:44px;opacity:0}.label,.node{overflow-wrap:anywhere}
    footer{font-size:28px;color:#aaa}
    </style><main><h1>${escape(spec.title)}</h1><section class="${spec.type === "flow" ? "flow" : ""}">${rows}</section>${spec.source ? `<footer>${escape(spec.source)}</footer>` : ""}</main><script>
    window.renderAnimatic = (seconds) => {
      const ease = (x) => 1 - Math.pow(1 - Math.max(0, Math.min(1, x)), 3);
      const progress = seconds / ${Math.max(.1, (spec.seconds ?? 4) - .1)};
      const reveal = (selector, span, update) => {
        const elements = [...document.querySelectorAll(selector)];
        elements.forEach((el,i) => update(el, ease((progress - (elements.length > 1 ? i / (elements.length - 1) * span : 0)) / (1 - span))));
      };
      reveal('.bar', .6, (el,p) => el.style.transform = 'scaleX(' + p + ')');
      reveal('.value', .6, (el,p) => el.style.opacity = p);
      reveal('.node,.arrow', .7, (el,p) => el.style.opacity = p);
    }; window.renderAnimatic(0);
    </script>`;
}
