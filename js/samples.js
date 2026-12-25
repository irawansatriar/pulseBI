// Built-in sample datasets so users can explore immediately.

export function getSampleDataset(key) {
  if (key === 'retail') return buildRetailSample();
  if (key === 'hr') return buildHrSample();
  if (key === 'web') return buildWebSample();
  return buildRetailSample();
}

function seededRandom(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function buildRetailSample() {
  const rand = seededRandom(42);
  const regions = ['North', 'South', 'East', 'West'];
  const categories = ['Software', 'Hardware', 'Services', 'Accessories'];
  const channels = ['Online', 'Direct Sales', 'Partner'];
  const reps = ['Aisha Rahman', 'Daniel Tan', 'Mei Ling', 'Arjun Rao', 'Hannah Lim', 'Marcus Lee'];
  const rows = [];

  for (let i = 1; i <= 120; i++) {
    const month = Math.floor(rand() * 12) + 1;
    const day = Math.floor(rand() * 28) + 1;
    const date = `2026-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const region = regions[Math.floor(rand() * regions.length)];
    const category = categories[Math.floor(rand() * categories.length)];
    const channel = channels[Math.floor(rand() * channels.length)];
    const rep = reps[Math.floor(rand() * reps.length)];
    const units = Math.floor(rand() * 24) + 1;
    const unitPrice = category === 'Software' ? 420 : category === 'Hardware' ? 680 : category === 'Services' ? 540 : 120;
    const revenue = Math.round(units * unitPrice * (0.85 + rand() * 0.35));
    const cost = Math.round(revenue * (0.42 + rand() * 0.25));
    const profit = revenue - cost;
    const discount = Math.round((rand() * 15) * 10) / 10;

    rows.push({
      OrderID: `ORD-${String(1000 + i)}`,
      OrderDate: date,
      Region: region,
      Category: category,
      Channel: channel,
      SalesRep: i % 29 === 0 ? '' : rep,
      Units: units,
      Revenue: `$${revenue.toLocaleString()}`,
      Cost: `$${cost.toLocaleString()}`,
      Profit: `$${profit.toLocaleString()}`,
      Discount: `${discount}%`,
    });
  }

  // Add 2 intentional duplicate rows so quality & dedup features show up
  rows.push({ ...rows[4] });
  rows.push({ ...rows[12] });

  const columns = Object.keys(rows[0]);
  const matrix = [columns, ...rows.map(r => columns.map(c => r[c]))];
  return {
    name: 'Retail Sales 2026',
    format: 'Sample CSV',
    detail: 'Built-in dataset (122 rows)',
    columns,
    rows,
    matrix,
    headerRowIdx: 0,
  };
}

function buildHrSample() {
  const rand = seededRandom(99);
  const depts = ['Engineering', 'Sales', 'Operations', 'Finance', 'People', 'Design'];
  const locations = ['Kuala Lumpur', 'Singapore', 'Penang', 'Remote'];
  const levels = ['Junior', 'Mid', 'Senior', 'Lead'];
  const rows = [];

  for (let i = 1; i <= 60; i++) {
    const dept = depts[Math.floor(rand() * depts.length)];
    const level = levels[Math.floor(rand() * levels.length)];
    const base = level === 'Junior' ? 4200 : level === 'Mid' ? 6800 : level === 'Senior' ? 10500 : 14200;
    const salary = Math.round((base + (dept === 'Engineering' ? 1400 : 0)) * (0.9 + rand() * 0.25));
    const tenure = Math.round((rand() * 8 + 0.3) * 10) / 10;
    const perf = Math.round((3.0 + rand() * 2.0) * 10) / 10;
    const year = 2018 + Math.floor(rand() * 8);
    const month = 1 + Math.floor(rand() * 12);
    const day = 1 + Math.floor(rand() * 28);

    rows.push({
      EmployeeID: `EMP-${String(200 + i)}`,
      Department: dept,
      Level: level,
      Location: locations[Math.floor(rand() * locations.length)],
      HireDate: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      MonthlySalary: `$${salary.toLocaleString()}`,
      TenureYears: tenure,
      PerformanceScore: perf,
      Active: rand() > 0.12 ? 'true' : 'false',
    });
  }

  const columns = Object.keys(rows[0]);
  const matrix = [columns, ...rows.map(r => columns.map(c => r[c]))];
  return {
    name: 'HR Workforce',
    format: 'Sample JSON',
    detail: 'Built-in dataset (60 rows)',
    columns,
    rows,
    matrix,
    headerRowIdx: 0,
  };
}

function buildWebSample() {
  const rand = seededRandom(7);
  const sources = ['Organic Search', 'Paid Social', 'Direct', 'Referral', 'Email'];
  const devices = ['Desktop', 'Mobile', 'Tablet'];
  const rows = [];

  for (let i = 0; i < 90; i++) {
    const d = new Date(2026, 0, 1 + i);
    const date = d.toISOString().slice(0, 10);
    const source = sources[Math.floor(rand() * sources.length)];
    const device = devices[Math.floor(rand() * devices.length)];
    const sessions = Math.floor(400 + rand() * 2400);
    const conversions = Math.floor(sessions * (0.015 + rand() * 0.055));
    const bounce = Math.round((28 + rand() * 44) * 10) / 10;

    rows.push({
      Date: date,
      Source: source,
      Device: device,
      Sessions: sessions,
      Conversions: conversions,
      BounceRate: `${bounce}%`,
      ConversionRate: `${((conversions / sessions) * 100).toFixed(2)}%`,
    });
  }

  const columns = Object.keys(rows[0]);
  const matrix = [columns, ...rows.map(r => columns.map(c => r[c]))];
  return {
    name: 'Web Traffic & Funnel',
    format: 'Sample CSV',
    detail: 'Built-in dataset (90 rows)',
    columns,
    rows,
    matrix,
    headerRowIdx: 0,
  };
}
