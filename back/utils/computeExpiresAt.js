// Calcul de date d'expiration depuis un objet licenseDuration { years, months, days, hours }
// Garde contre les débordements de fin de mois (ex. 31 janv + 1 mois → 28/29 fév).
const computeExpiresAt = (base, dur) => {
  if (!base || !dur || (!dur.years && !dur.months && !dur.days && !dur.hours)) return null;
  const d = new Date(base);
  if (isNaN(d.getTime())) return null;
  if (dur.years)  d.setFullYear(d.getFullYear() + dur.years);
  if (dur.months) {
    const m = d.getMonth() + dur.months;
    d.setMonth(m);
    if (d.getMonth() !== m % 12) d.setDate(0);
  }
  if (dur.days)  d.setDate(d.getDate() + dur.days);
  if (dur.hours) d.setHours(d.getHours() + dur.hours);
  return d;
};

module.exports = computeExpiresAt;
