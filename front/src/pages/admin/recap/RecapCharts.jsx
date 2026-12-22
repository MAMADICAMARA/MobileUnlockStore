// Graphiques du Récapitulatif : bénéfice brut, charges et net par intervalle ; cumuls brut et net séparés.
// Les valeurs viennent du serveur, calculées avec les mêmes règles que les cartes.
import { ResponsiveContainer, ComposedChart, LineChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ReferenceLine } from 'recharts';
import { formatGnf } from './format';

const COLORS = { gross: '#34d399', charges: '#f87171', variable: '#fbbf24', net: '#22d3ee', cumulativeGross: '#34d399', cumulativeNet: '#a78bfa' };
const axisLabel = (granularity) => (key) => {
  const [y, m, d] = key.split('-');
  return granularity === 'month' ? `${m}/${y.slice(2)}` : `${d}/${m}`;
};
const compact = (n) => (Math.abs(n) >= 1_000_000 ? `${(n / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M` : Math.abs(n) >= 1_000 ? `${Math.round(n / 1_000)} k` : String(n));

const tooltipStyle = { backgroundColor: '#0f172a', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 12, fontSize: 12 };

export default function RecapCharts({ series, granularity }) {
  if (!series?.length) return null;
  const tick = axisLabel(granularity);
  const common = (
    <>
      <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
      <XAxis dataKey="key" tickFormatter={tick} tick={{ fill: '#94a3b8', fontSize: 11 }} minTickGap={12} />
      <YAxis tickFormatter={compact} tick={{ fill: '#94a3b8', fontSize: 11 }} width={48} />
      <Tooltip contentStyle={tooltipStyle} labelFormatter={(key) => `Du ${tick(key)}`} formatter={(value, name) => [formatGnf(value), name]} />
      <Legend wrapperStyle={{ fontSize: 12 }} />
      <ReferenceLine y={0} stroke="rgba(255,255,255,0.2)" />
    </>
  );
  return (
    <div className="grid lg:grid-cols-2 gap-5">
      <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
        <h2 className="text-sm font-semibold text-white mb-1">Bénéfices et charges</h2>
        <p className="text-xs text-slate-500 mb-3">Par {granularity === 'day' ? 'jour' : granularity === 'week' ? 'semaine' : 'mois'}</p>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={series}>
              {common}
              <Bar dataKey="grossGnf" name="Bénéfice brut" fill={COLORS.gross} radius={[4, 4, 0, 0]} />
              <Bar dataKey="chargesGnf" name="Charges fixes et ponctuelles" stackId="cost" fill={COLORS.charges} />
              <Bar dataKey="variableGnf" name="Frais variables" stackId="cost" fill={COLORS.variable} radius={[4, 4, 0, 0]} />
              <Line dataKey="netGnf" name="Bénéfice net estimé" stroke={COLORS.net} strokeWidth={2} dot={false} type="monotone" />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>
      <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
        <h2 className="text-sm font-semibold text-white mb-1">Bénéfices cumulés</h2>
        <p className="text-xs text-slate-500 mb-3">Cumul brut et cumul net, présentés séparément</p>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={series}>
              {common}
              <Line dataKey="cumulativeGrossGnf" name="Cumul brut" stroke={COLORS.cumulativeGross} strokeWidth={2} dot={false} type="monotone" />
              <Line dataKey="cumulativeNetGnf" name="Cumul net estimé" stroke={COLORS.cumulativeNet} strokeWidth={2} strokeDasharray="5 4" dot={false} type="monotone" />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
