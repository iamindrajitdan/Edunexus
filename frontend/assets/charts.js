(() => {
  function escSvg(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function animateBars(svgEl, selector) {
    if (!svgEl || window.EdunexusMotion?.prefersReduced() || typeof Element.prototype.animate !== 'function') {
      return;
    }
    const bars = Array.from(svgEl.querySelectorAll(selector));
    bars.forEach((bar, i) => {
      bar.animate(
        [{ transform: 'scaleX(0)', opacity: 0.5 }, { transform: 'scaleX(1)', opacity: 1 }],
        {
          duration: 340,
          delay: Math.min(i * 14, 210),
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'both'
        }
      );
    });
  }

  function renderBenchmarkChart(container, models) {
    if (!container) return;
    if (!Array.isArray(models) || !models.length) {
      container.innerHTML = '';
      return;
    }

    const rowH = 38;
    const labelW = 240;
    const chartW = 460;
    const rightPad = 56;
    const topPad = 28;
    const totalW = labelW + chartW + rightPad;
    const totalH = topPad + models.length * rowH + 16;

    const rowsSvg = models.map((m, i) => {
      const y = topPad + i * rowH;
      const valAcc = Math.max(0, Math.min(1, Number(m.val_accuracy || 0)));
      const macroF1 = Math.max(0, Math.min(1, Number(m.val_macro_f1 || 0)));
      const auc = Math.max(0, Math.min(1, Number(m.val_roc_auc_ovr || 0)));
      const shortName = String(m.model || '').replace(/\s*\(.*?\)/g, '');
      const isPrimary = i === 0;

      return `
        <g transform="translate(0, ${y})">
          <text x="0" y="14" class="svg-label ${isPrimary ? 'is-primary' : ''}">${escSvg(shortName.slice(0, 32))}</text>
          <text x="0" y="27" class="svg-sub">${escSvg(m.family)} | ${m.uses_graph ? 'Graph' : 'Feature-only'}</text>
          <rect x="${labelW}" y="4" width="${chartW}" height="6" class="svg-track"/>
          <rect x="${labelW}" y="4" width="${(valAcc * chartW).toFixed(1)}" height="6" class="svg-bar-acc anim-bar" style="transform-origin:${labelW}px 7px"/>
          <rect x="${labelW}" y="13" width="${chartW}" height="6" class="svg-track"/>
          <rect x="${labelW}" y="13" width="${(macroF1 * chartW).toFixed(1)}" height="6" class="svg-bar-f1 anim-bar" style="transform-origin:${labelW}px 16px"/>
          <rect x="${labelW}" y="22" width="${chartW}" height="6" class="svg-track"/>
          <rect x="${labelW}" y="22" width="${(auc * chartW).toFixed(1)}" height="6" class="svg-bar-auc anim-bar" style="transform-origin:${labelW}px 25px"/>
          <text x="${labelW + chartW + 8}" y="16" class="svg-val">${(valAcc * 100).toFixed(1)}%</text>
        </g>
      `;
    }).join('');

    const gridLines = [0.25, 0.5, 0.75, 1.0].map((tick) => {
      const gx = labelW + tick * chartW;
      return `
        <line x1="${gx}" y1="${topPad - 6}" x2="${gx}" y2="${totalH - 12}" class="svg-grid"/>
        <text x="${gx}" y="14" text-anchor="middle" class="svg-axis">${Math.round(tick * 100)}%</text>
      `;
    }).join('');

    container.innerHTML = `
      <div class="chart-head">
        <span class="chart-title">Validation Metric Comparison</span>
        <div class="chart-legend">
          <span><i class="swatch swatch-acc" aria-hidden="true"></i> Val Acc</span>
          <span><i class="swatch swatch-f1" aria-hidden="true"></i> Macro F1</span>
          <span><i class="swatch swatch-auc" aria-hidden="true"></i> ROC-AUC</span>
        </div>
      </div>
      <svg class="edn-svg-chart" viewBox="0 0 ${totalW} ${totalH}" role="img" aria-label="Validation accuracy, macro F1, and ROC-AUC across benchmark models">
        ${gridLines}
        ${rowsSvg}
      </svg>
    `;
    animateBars(container.querySelector('svg'), '.anim-bar');
  }

  function renderMaskingSensitivityChart(container, groups, predictedClass) {
    if (!container) return;
    if (!Array.isArray(groups) || !groups.length) {
      container.innerHTML = '';
      return;
    }

    const maxAbs = Math.max(1, ...groups.map((g) => Math.abs(Number(g.mask_sensitivity_pp || 0))));
    const rowH = 30;
    const labelW = 210;
    const halfW = 130;
    const centerX = labelW + halfW;
    const totalW = labelW + halfW * 2 + 78;
    const totalH = groups.length * rowH + 24;

    const rows = groups.map((g, i) => {
      const y = 18 + i * rowH;
      const val = Number(g.mask_sensitivity_pp || 0);
      const barW = Math.min(halfW, (Math.abs(val) / maxAbs) * (halfW - 6));
      const barX = val >= 0 ? centerX : centerX - barW;
      const cls = val >= 0 ? 'svg-bar-pos' : 'svg-bar-neg';
      return `
        <g transform="translate(0, ${y})">
          <text x="0" y="14" class="svg-label">${escSvg(g.feature)}</text>
          <rect x="${barX.toFixed(1)}" y="4" width="${Math.max(2, barW).toFixed(1)}" height="12" class="${cls} anim-bar" style="transform-origin:${centerX}px 10px"/>
          <text x="${labelW + halfW * 2 + 10}" y="14" class="svg-val">${val >= 0 ? '+' : ''}${val.toFixed(2)} pp</text>
        </g>
      `;
    }).join('');

    container.innerHTML = `
      <div class="chart-head">
        <span class="chart-title">Feature Masking Sensitivity (${escSvg(predictedClass)})</span>
        <span class="muted chart-sub">Probability drop when attribute is masked</span>
      </div>
      <svg class="edn-svg-chart" viewBox="0 0 ${totalW} ${totalH}" role="img" aria-label="Single-feature masking sensitivity chart">
        <line x1="${centerX}" y1="12" x2="${centerX}" y2="${totalH - 6}" class="svg-axis-line"/>
        ${rows}
      </svg>
    `;
    animateBars(container.querySelector('svg'), '.anim-bar');
  }

  function renderDistributionBar(container, distribution, classes) {
    if (!container || !distribution) return;
    const total = classes.reduce((s, c) => s + Number(distribution[c] || 0), 0);
    if (!total) {
      container.innerHTML = '';
      return;
    }
    const segs = classes.map((c) => {
      const n = Number(distribution[c] || 0);
      const pct = (n / total) * 100;
      const key = String(c).toLowerCase();
      return `<div class="dist-seg dist-${escSvg(key)}" style="width:${pct.toFixed(2)}%" title="${escSvg(c)}: ${n} (${pct.toFixed(1)}%)"></div>`;
    }).join('');
    const labels = classes.map((c) => {
      const n = Number(distribution[c] || 0);
      const pct = ((n / total) * 100).toFixed(1);
      const key = String(c).toLowerCase();
      return `<span class="dist-item"><i class="sq sq-${escSvg(key)}" aria-hidden="true"></i>${escSvg(c)}: <b>${n}</b> (${pct}%)</span>`;
    }).join('');
    container.innerHTML = `
      <div class="dist-track" role="img" aria-label="Category distribution across ${total} nodes">${segs}</div>
      <div class="dist-labels">${labels}</div>
    `;
  }

  window.EdunexusCharts = {
    renderBenchmarkChart,
    renderMaskingSensitivityChart,
    renderDistributionBar
  };
})();
