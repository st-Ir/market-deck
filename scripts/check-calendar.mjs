import calendar from '../src/data/economic-calendar.json' with { type: 'json' };

for (const source of calendar.sources) {
  if (!(Date.parse(source.coverageThrough) > Date.now() + 30 * 86400000)) {
    console.error('Perbarui jadwal', source.name, source.coverageThrough);
    process.exitCode = 1;
  }
}
