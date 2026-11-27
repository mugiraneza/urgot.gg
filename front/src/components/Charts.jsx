import { useEffect, useRef } from "preact/hooks";
import { Chart } from "chart.js";
// ChartCard enregistre les controleurs Chart.js et les valeurs par defaut du theme.
import "./ChartCard";

/**
 * Graphique Chart.js leger, sans carte autour : `labels` + `datasets`.
 * Reconstruit seulement quand `signature` change (eviter les rebuilds a chaque rendu).
 */
export function MiniChart({ type = "line", labels, datasets, height = 220, signature, yMin, yMax, legend = true, stacked = false, ySuffix = "" }) {
  const canvasRef = useRef(null);
  const chartRef = useRef(null);
  const key = signature ?? JSON.stringify([labels, datasets.map((dataset) => dataset.data)]);

  useEffect(() => {
    if (!canvasRef.current || !labels?.length) return undefined;
    chartRef.current?.destroy();
    chartRef.current = new Chart(canvasRef.current, {
      type,
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { intersect: false, mode: "index" },
        plugins: {
          legend: {
            display: legend,
            position: "bottom",
            labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, color: "#b9bdc6", padding: 14 },
          },
          tooltip: {
            backgroundColor: "#0d0f10",
            borderColor: "rgba(255,255,255,0.1)",
            borderWidth: 1,
            padding: 10,
            callbacks: ySuffix
              ? {
                  label: (context) =>
                    `${context.dataset.label}: ${context.formattedValue}${context.dataset.yAxisID === "y1" ? "" : ySuffix}`,
                }
              : undefined,
          },
        },
        scales: {
          x: {
            stacked,
            grid: { display: false },
            ticks: { color: "#8b8f98", maxRotation: 0, autoSkip: true, maxTicksLimit: 12 },
            border: { display: false },
          },
          y: {
            stacked,
            min: yMin,
            max: yMax,
            grid: { color: "rgba(255,255,255,0.05)" },
            ticks: { color: "#8b8f98", callback: (value) => `${value}${ySuffix}` },
            border: { display: false },
          },
          ...(datasets.some((dataset) => dataset.yAxisID === "y1")
            ? {
                y1: {
                  position: "right",
                  grid: { display: false },
                  ticks: { color: "#8b8f98" },
                  border: { display: false },
                },
              }
            : {}),
        },
        elements: { line: { tension: 0.35 }, point: { radius: 0, hoverRadius: 4, hitRadius: 12 } },
      },
    });
    return () => {
      chartRef.current?.destroy();
      chartRef.current = null;
    };
  }, [key, type]);

  if (!labels?.length) return <p className="empty-inline">Pas encore de données.</p>;
  return (
    <div className="mini-chart" style={{ height }}>
      <canvas ref={canvasRef} />
    </div>
  );
}

/** Moyenne glissante pour lisser une serie. */
export function rollingAverage(values, window = 5) {
  return values.map((_, index) => {
    const slice = values.slice(Math.max(0, index - window + 1), index + 1).filter((value) => value !== null && value !== undefined);
    return slice.length ? Math.round((slice.reduce((sum, value) => sum + value, 0) / slice.length) * 100) / 100 : null;
  });
}
